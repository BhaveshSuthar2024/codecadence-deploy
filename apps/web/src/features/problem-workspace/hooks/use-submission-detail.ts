"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/api-error";
import {
  getSubmission,
  submissionKeys,
  submissionUuid,
} from "../services/submission-service";
import { submissionPollInterval } from "../lib/submission-session";

export function useSubmissionDetail(
  userId: string,
  id: string,
  enabled = true,
  problemId?: string,
) {
  const [started, setStarted] = useState(() => Date.now());
  const query = useQuery({
    queryKey: submissionKeys.detail(userId, id, true),
    queryFn: async ({ signal }) => {
      const detail = await getSubmission(id, signal, true);
      if (problemId && detail.problem.id !== problemId)
        throw new ApiError("Submission scope changed.", "invalid-response");
      return detail;
    },
    enabled: enabled && !!userId && submissionUuid(id),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (query) =>
      submissionPollInterval(query.state.data, !!query.state.error, started),
  });
  return {
    ...query,
    checkAgain: () => {
      setStarted(Date.now());
      return query.refetch();
    },
  };
}
