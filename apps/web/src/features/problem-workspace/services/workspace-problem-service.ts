import { apiRequest } from "@/lib/api/client";
import { ApiError } from "@/lib/api/api-error";
import type { Difficulty } from "@/features/problems/types/problem.types";
import type { ProblemWorkspaceData } from "../types/workspace.types";

interface ApiWorkspaceProblem {
  problem: {
    id: string;
    problemNumber: number;
    slug: string;
    title: string;
    difficulty: Difficulty;
    topics: string[];
    acceptanceRate: number | null;
    description: string;
    inputFormat: string | null;
    outputFormat: string | null;
    constraints: string | null;
    examples: {
      input: string;
      output: string;
      explanation: string | null;
    }[];
  };
  previousSlug: string | null;
  nextSlug: string | null;
}

export class ProblemNotFoundError extends Error {
  constructor(slug: string) {
    super(`Problem not found: ${slug}`);
    this.name = "ProblemNotFoundError";
  }
}

function splitContent(content: string | null): string[] {
  return (
    content
      ?.split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean) ?? []
  );
}

export async function getProblemWorkspace(
  slug: string,
): Promise<ProblemWorkspaceData> {
  let response: ApiWorkspaceProblem;
  try {
    response = await apiRequest<ApiWorkspaceProblem>(
      `/problems/${encodeURIComponent(slug)}`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new ProblemNotFoundError(slug);
    }
    throw error;
  }

  return {
    problem: {
      databaseId: response.problem.id,
      id: response.problem.problemNumber,
      slug: response.problem.slug,
      title: response.problem.title,
      difficulty: response.problem.difficulty,
      topics: response.problem.topics,
      acceptanceRate: response.problem.acceptanceRate,
      statement: response.problem.description
        .split(/\n\s*\n/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean),
      inputFormat: response.problem.inputFormat,
      outputFormat: response.problem.outputFormat,
      examples: response.problem.examples.map((example) => ({
        input: example.input,
        output: example.output,
        ...(example.explanation ? { explanation: example.explanation } : {}),
      })),
      constraints: splitContent(response.problem.constraints),
    },
    previousSlug: response.previousSlug,
    nextSlug: response.nextSlug,
  };
}
