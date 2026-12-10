import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorker } from "@/components/app/ServiceWorker";

export const metadata: Metadata = {
  title: "CoveyPay · ZAR Virtual Card Wallet + Scam Shield",
  description: "Hold ZAR, shop globally with virtual cards, and scan stores for scams before you pay.",
  applicationName: "CoveyPay",
  appleWebApp: { capable: true, title: "CoveyPay", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#374d94", viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-ZA" suppressHydrationWarning>
      <head>
        {/* Apply the "Larger text" setting before the first paint (no flash). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("cp_large_text")==="1")document.documentElement.classList.add("cp-large-text")}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-dvh bg-mist text-slate-900 antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
