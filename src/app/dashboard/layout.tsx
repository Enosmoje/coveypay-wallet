import type { Metadata } from "next";
import { WalletProvider } from "@/components/wallet/WalletProvider";
import { DashboardShell } from "./DashboardShell";

export const metadata: Metadata = { title: "Wallet · CoveyPay" };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <WalletProvider>
      <DashboardShell>{children}</DashboardShell>
    </WalletProvider>
  );
}
