import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Once coveypay.co.za works, set CANONICAL_HOST=coveypay.co.za on Vercel and redeploy:
    // the old vercel.app address then forwards every link (guardian links, pay links, API) there.
    const canonical = process.env.CANONICAL_HOST?.trim();
    const toCanonical = canonical
      ? [
          {
            source: "/:path*",
            has: [{ type: "host" as const, value: "coveypay-wallet.vercel.app" }],
            destination: `https://${canonical}/:path*`,
            permanent: true,
          },
        ]
      : [];
    return [
      ...toCanonical,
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
