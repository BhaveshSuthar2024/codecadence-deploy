"use client";

import { useQuery } from "@tanstack/react-query";

import {
  getProblemWorkspace,
  ProblemNotFoundError,
} from "../services/workspace-problem-service";

export function useWorkspaceProblem(slug: string) {
  const query = useQuery({
    queryKey: ["workspace-problem", slug],
    queryFn: () => getProblemWorkspace(slug),
    staleTime: 60_000,
  });
  return { ...query, notFound: query.error instanceof ProblemNotFoundError };
}
