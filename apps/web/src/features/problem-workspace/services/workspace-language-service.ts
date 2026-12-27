import { apiRequest } from "@/lib/api/client";
import type {
  WorkspaceCodeTemplate,
  WorkspaceLanguage,
} from "../types/language.types";

export function getWorkspaceLanguages(
  signal?: AbortSignal,
): Promise<WorkspaceLanguage[]> {
  return apiRequest<WorkspaceLanguage[]>("/languages", { signal });
}

export function getProblemCodeTemplates(
  slug: string,
  signal?: AbortSignal,
): Promise<WorkspaceCodeTemplate[]> {
  return apiRequest<WorkspaceCodeTemplate[]>(
    `/problems/${encodeURIComponent(slug)}/code-templates`,
    { signal },
  );
}
