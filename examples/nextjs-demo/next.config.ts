import type { NextConfig } from "next";

// No page here may be framed, so nobody can lay a fake page over the Approve button.
const headers = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
];

const config: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers }];
  },
};

export default config;
