import type { Metadata } from "next";

import { WorkspaceShell } from "@/features/problem-workspace/components/workspace/workspace-shell";

export const metadata: Metadata = {
  title: "Problem | CodeCadence",
  robots: { index: false },
};

export default async function ProblemWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <WorkspaceShell slug={slug} />;
}
