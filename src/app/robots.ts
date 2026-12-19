import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // /api/admin/export-users and /api/internal/ are decoys: listing them here is the lure.
        disallow: ["/admin", "/dashboard", "/api/", "/api/admin/export-users", "/api/internal/", "/guardian/"],
      },
    ],
  };
}
