"use client";

import { useQuery } from "@tanstack/react-query";

import {
  getProblemCodeTemplates,
  getWorkspaceLanguages,
} from "../services/workspace-language-service";

export function useWorkspaceLanguages(enabled: boolean) {
  return useQuery({
    queryKey: ["workspace-languages"],
    queryFn: ({ signal }) => getWorkspaceLanguages(signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useProblemCodeTemplates(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ["workspace-code-templates", slug],
    queryFn: ({ signal }) => getProblemCodeTemplates(slug, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}
