"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { ApiError } from "@/lib/api/api-error";
import { queryKeys } from "@/lib/query-keys";
import { invalidateProfileStatistics } from "@/features/profile/services/profile-cache";
import {
  createSubmission,
  getSubmission,
  submissionKeys,
} from "../services/submission-service";
import {
  SubmissionSession,
  emptySubmissionState,
  submissionErrorMessage,
  submissionPollInterval,
  SUBMISSION_POLL_WINDOW_MS,
  type SubmissionAction,
} from "../lib/submission-session";

export async function refreshAfterSubmission(
  client: QueryClient,
  userId: string,
  slug: string,
  verdict?: string | null,
) {
  await Promise.all([
    client.invalidateQueries({ queryKey: submissionKeys.historyRoot(userId) }),
    client.invalidateQueries({ queryKey: ["problems"] }),
    client.invalidateQueries({ queryKey: ["workspace-problem", slug] }),
    ...(verdict === undefined ||
    (verdict !== null &&
      [
        "ACCEPTED",
        "WRONG_ANSWER",
        "COMPILE_ERROR",
        "RUNTIME_ERROR",
        "TIME_LIMIT_EXCEEDED",
        "MEMORY_LIMIT_EXCEEDED",
        "OUTPUT_LIMIT_EXCEEDED",
      ].includes(verdict))
      ? [invalidateProfileStatistics(client, userId)]
      : []),
  ]);
}
const subscribeEmpty = () => () => {};
const serverSnapshot = () => emptySubmissionState;
export function useSubmitCode(problemId: string | undefined, slug: string) {
  const { user } = useAuth(),
    client = useQueryClient();
  const session = useMemo(() => {
    if (!user?.id || !problemId) return null;
    const key = `codecadence:submission:${user.id}:${problemId}`;
    return new SubmissionSession(user.id, problemId, {
      read: () => sessionStorage.getItem(key),
      write: (value) => sessionStorage.setItem(key, value),
    });
  }, [user?.id, problemId]);
  const state = useSyncExternalStore(
    session?.subscribe ?? subscribeEmpty,
    session?.snapshot ?? serverSnapshot,
    serverSnapshot,
  );
  const [retryClock, setRetryClock] = useState(() => Date.now());
  useEffect(() => {
    const deadline = state.retryAt;
    if (deadline === null || deadline <= Date.now()) return;
    setRetryClock(Date.now());
    const timer = setInterval(() => {
      const now = Date.now();
      setRetryClock(now);
      if (now >= deadline) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [session, state.retryAt]);
  const controller = useRef<AbortController | null>(null);
  const [selection, setSelection] = useState<{
    session: SubmissionSession;
    id: string;
    since: number;
    paused: boolean;
  } | null>(null);
  const selectedId = selection?.session === session ? selection?.id : null;
  useEffect(() => {
    controller.current = new AbortController();
    session?.activate();
    return () => {
      controller.current?.abort();
    };
  }, [session]);
  const mutation = useMutation({
    mutationFn: async (work: {
      owner: SubmissionSession;
      action: SubmissionAction;
      signal?: AbortSignal;
      slug: string;
    }) => {
      try {
        const result = await createSubmission(
          work.action.payload,
          work.action.key,
          work.signal,
        );
        work.owner.accepted(work.action.key, result);
        void client.invalidateQueries({
          queryKey: submissionKeys.historyRoot(work.owner.userId),
        });
        if (result.status === "COMPLETED")
          void refreshAfterSubmission(client, work.owner.userId, work.slug);
        return result;
      } catch (error) {
        work.owner.failed(work.action.key, error);
        if (error instanceof ApiError && error.status === 401)
          void client.invalidateQueries({ queryKey: queryKeys.auth.me });
        throw error;
      }
    },
    retry: false,
  });
  const id = state.action?.submissionId ?? "";
  const status = useQuery({
    queryKey: submissionKeys.detail(user?.id ?? "", id),
    queryFn: async ({ signal }) => {
      const data = await getSubmission(id, signal);
      if (data.problem.id !== problemId)
        throw new ApiError("Submission scope changed.", "invalid-response");
      return data;
    },
    enabled: !!session && !!id && !state.paused,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (query) =>
      submissionPollInterval(
        query.state.data,
        state.paused,
        state.monitorSince,
      ),
  });
  const inspected = useQuery({
    queryKey: submissionKeys.detail(user?.id ?? "", selectedId ?? ""),
    queryFn: async ({ signal }) => {
      const data = await getSubmission(selectedId!, signal);
      if (data.problem.id !== problemId)
        throw new ApiError("Submission scope changed.", "invalid-response");
      return data;
    },
    enabled:
      !!session && !!selectedId && selectedId !== id && !selection?.paused,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (query) =>
      submissionPollInterval(
        query.state.data,
        !!selection?.paused ||
          (query.state.error instanceof ApiError &&
            [401, 403, 404].includes(query.state.error.status ?? 0)),
        selection?.since ?? 0,
      ),
  });
  useEffect(() => {
    if (session && status.data && session.observed(status.data))
      void refreshAfterSubmission(
        client,
        session.userId,
        slug,
        status.data.verdict,
      );
  }, [session, status.data, status.dataUpdatedAt, client, slug]);
  useEffect(() => {
    if (!session || !status.error) return;
    if (
      status.error instanceof ApiError &&
      [401, 403, 404].includes(status.error.status ?? 0)
    ) {
      session.pause(submissionErrorMessage(status.error));
      if (status.error.status === 401)
        void client.invalidateQueries({ queryKey: queryKeys.auth.me });
    } else
      session.notice(
        "Status is temporarily unavailable. We are checking again; no new submission will be created.",
      );
  }, [session, status.error, status.errorUpdatedAt, client]);
  useEffect(() => {
    if (!session || !id || state.phase !== "tracking" || state.paused) return;
    const timer = setTimeout(
      () => {
        if (session.snapshot().action?.status === "COMPLETED") return;
        session.pause();
        void client.cancelQueries({
          queryKey: submissionKeys.detail(session.userId, id),
        });
      },
      Math.max(
        0,
        SUBMISSION_POLL_WINDOW_MS - (Date.now() - state.monitorSince),
      ),
    );
    return () => clearTimeout(timer);
  }, [session, id, state.phase, state.paused, state.monitorSince, client]);
  const refreshed = useRef(new Set<string>());
  useEffect(() => {
    if (inspected.error instanceof ApiError && inspected.error.status === 401)
      void client.invalidateQueries({ queryKey: queryKeys.auth.me });
  }, [inspected.error, client]);
  useEffect(() => {
    if (session && inspected.data?.status === "COMPLETED") {
      const key = session.userId + ":" + inspected.data.id;
      if (!refreshed.current.has(key)) {
        refreshed.current.add(key);
        void refreshAfterSubmission(
          client,
          session.userId,
          slug,
          inspected.data.verdict,
        );
      }
    }
  }, [session, inspected.data, client, slug]);
  useEffect(() => {
    if (
      !selection ||
      selection.session !== session ||
      selection.paused ||
      selectedId === id ||
      inspected.data?.status === "COMPLETED"
    )
      return;
    const timer = setTimeout(
      () =>
        setSelection((current) =>
          current === selection ? { ...current, paused: true } : current,
        ),
      Math.max(0, SUBMISSION_POLL_WINDOW_MS - (Date.now() - selection.since)),
    );
    return () => clearTimeout(timer);
  }, [selection, session, selectedId, id, inspected.data?.status]);
  const displayed = selectedId && selectedId !== id ? inspected : status;
  function send(action: SubmissionAction | null) {
    if (!session || !action) return false;
    setSelection(null);
    mutation.mutate({
      owner: session,
      action,
      signal: controller.current?.signal,
      slug,
    });
    return true;
  }
  return {
    detail: displayed.data ?? null,
    loading: !!(selectedId || id) && displayed.isPending,
    state,
    feedback:
      selectedId && selectedId !== id
        ? inspected.error
          ? submissionErrorMessage(inspected.error)
          : selection?.paused
            ? "Status checks are paused. Check again to resume; the result has not been changed."
            : null
        : state.feedback,
    disabled: !session || session.busy,
    retryRemainingSeconds:
      state.retryAt === null
        ? 0
        : Math.max(
            0,
            Math.ceil(
              (state.retryAt - Math.max(retryClock, Date.now())) / 1000,
            ),
          ),
    activityKey: selectedId ?? state.activityKey,
    currentId: id || null,
    selectedId: (selectedId ?? id) || null,
    userId: user?.id ?? null,
    start: (languageId: number, sourceCode: string) =>
      session
        ? send(
            session.begin({
              problemId: session.problemId,
              languageId,
              sourceCode,
            }),
          )
        : false,
    retry: () => (session ? send(session.retry()) : false),
    resume: () => {
      session?.resume();
      if (selection?.session === session)
        setSelection({ ...selection, since: Date.now(), paused: false });
      void displayed.refetch();
    },
    inspect: (submissionId: string) => {
      if (session)
        setSelection({
          session,
          id: submissionId,
          since: Date.now(),
          paused: false,
        });
    },
    showCurrent: () => setSelection(null),
  };
}
export type WorkspaceSubmission = ReturnType<typeof useSubmitCode>;
