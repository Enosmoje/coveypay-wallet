import type { Metadata } from "next";
import { SecurityCenter } from "./SecurityCenter";

export const metadata: Metadata = { title: "Security Center · CoveyPay" };

export default function SecurityPage() {
  return <SecurityCenter />;
}
