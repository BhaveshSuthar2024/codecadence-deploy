import type { Metadata } from "next";

import { AuthResult } from "@/features/auth/components/auth-result";
import { STATUS_SCREENS, type StatusScreenKey } from "@/features/auth/lib/status-screens";

export const metadata: Metadata = {
  title: "CodeCadence",
  robots: { index: false },
};

// Only the known states exist; anything else is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(STATUS_SCREENS).map((state) => ({ state }));
}

export default async function StatusPage({ params }: { params: Promise<{ state: string }> }) {
  const { state } = await params;
  return <AuthResult {...STATUS_SCREENS[state as StatusScreenKey]} />;
}
