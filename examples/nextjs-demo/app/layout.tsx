import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "Cante: sign in with your AI agent", description: "Agent-native onboarding for your existing app." };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
