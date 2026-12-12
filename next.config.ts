import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        // Phones that installed the app before the start page changed still open
        // /dashboard?source=app: send them to the landing page like everyone else.
        source: "/dashboard",
        has: [{ type: "query", key: "source", value: "app" }],
        destination: "/?source=app",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
