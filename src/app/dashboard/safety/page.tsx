import type { Metadata } from "next";
import { SafetyCenter } from "./SafetyCenter";

export const metadata: Metadata = { title: "Safety PIN & contacts · CoveyPay" };

export default function SafetyPage() {
  return <SafetyCenter />;
}
