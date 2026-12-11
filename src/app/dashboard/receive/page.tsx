import type { Metadata } from "next";
import { ReceiveMoney } from "./ReceiveMoney";

export const metadata: Metadata = { title: "Receive money · CoveyPay" };

export default function ReceivePage() {
  return <ReceiveMoney />;
}
