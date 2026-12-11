import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Safety alerts · CoveyPay",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function GuardianLayout({ children }: { children: React.ReactNode }) {
  return children;
}
