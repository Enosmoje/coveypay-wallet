import type { Metadata } from "next";

export const metadata: Metadata = { title: "Statements · CoveyPay" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
