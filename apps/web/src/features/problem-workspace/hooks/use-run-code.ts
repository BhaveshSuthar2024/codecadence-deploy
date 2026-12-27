"use client";

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useAuth } from "@/features/auth/hooks/use-auth";
import { RunCodeSession } from "../lib/run-code-session";
import { getExecution, startExecution } from "../services/execution-service";
import type { RunExecutionRequest } from "../types/workspace.types";

const RunCodeContext = createContext<RunCodeSession | null>(null);

function RunCodeAccount({
  userId,
  children,
}: {
  userId: string;
  children?: ReactNode;
}) {
  const storageKey = `codecadence:run-wait:${userId}`;
  const [session] = useState(
    () =>
      new RunCodeSession(
        { start: startExecution, status: getExecution },
        process.env.NEXT_PUBLIC_RUN_CODE_IDEMPOTENCY_ENABLED === "true",
        (until) => {
          try {
            sessionStorage.setItem(storageKey, String(until));
          } catch {
            // Pacing still applies in memory when browser storage is unavailable.
          }
        },
      ),
  );

  useEffect(() => {
    let storedDeadline = 0;
    try {
      storedDeadline = Number(sessionStorage.getItem(storageKey));
    } catch {
      // Browsers can disable session storage.
    }
    session.activate(storedDeadline);
    document.addEventListener("visibilitychange", session.refreshTime);
    window.addEventListener("focus", session.refreshTime);
    return () => {
      document.removeEventListener("visibilitychange", session.refreshTime);
      window.removeEventListener("focus", session.refreshTime);
      session.deactivate();
    };
  }, [session, storageKey]);

  return createElement(RunCodeContext.Provider, { value: session }, children);
}

export function RunCodeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user
    ? createElement(RunCodeAccount, { key: user.id, userId: user.id }, children)
    : null;
}

const serverSnapshot = () => 0;

export function useRunCode(scope: string) {
  const session = useContext(RunCodeContext);
  if (!session)
    throw new Error("Run Code requires an authenticated workspace.");
  useSyncExternalStore(session.subscribe, session.snapshot, serverSnapshot);
  useEffect(() => {
    session.open(scope);
    return () => session.leave(scope);
  }, [scope, session]);

  return {
    view: session.view(scope),
    control: session.control(scope),
    start: (request: RunExecutionRequest) => session.run(scope, request),
    retry: () => session.retry(scope),
    recheck: () => session.recheck(scope),
    dismiss: () => session.dismiss(scope),
  };
}

export type WorkspaceRun = ReturnType<typeof useRunCode>;
