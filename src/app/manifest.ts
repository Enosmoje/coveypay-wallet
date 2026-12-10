import type { MetadataRoute } from "next";

/** Makes CoveyPay installable ("Add to Home Screen" / "Install app"). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "CoveyPay: ZAR Wallet + Scam Shield",
    short_name: "CoveyPay",
    description: "Hold ZAR, shop globally with virtual cards, and scan stores for scams before you pay.",
    start_url: "/dashboard?source=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#eaf2fa",
    theme_color: "#374d94",
    categories: ["finance", "shopping", "security"],
    lang: "en-ZA",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Pay in store", short_name: "Pay", url: "/dashboard/pay", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Scam Shield", short_name: "Scan", url: "/dashboard/scanner", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Cards", url: "/dashboard/cards", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
