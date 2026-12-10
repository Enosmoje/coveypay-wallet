import { Suspense } from "react";
import { PayInStore } from "./PayInStore";

export default function PayPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-white/60" />}>
      <PayInStore />
    </Suspense>
  );
}
