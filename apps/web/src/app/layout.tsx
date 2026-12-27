import type { Metadata } from "next";
import { Toaster } from "sonner";
import "@fontsource-variable/inter";
import { GoogleAuthProvider } from "@/providers/google-auth-provider";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeCadence",
  description: "Build your cadence. Small steps, every day.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>
          <GoogleAuthProvider>{children}</GoogleAuthProvider>
          <Toaster position="top-right" />
        </Providers>
      </body>
    </html>
  );
}
