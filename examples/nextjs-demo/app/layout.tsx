import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "Cante demo: let AI agents sign up for your app", description: "A Next.js app running Cante. Agents read /auth.md, make their own limited account and call the API, with no API keys or passwords to copy." };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
