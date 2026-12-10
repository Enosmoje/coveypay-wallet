import { Suspense } from "react";
import { CardsManager } from "./CardsManager";

export default function CardsPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-slate-200" />}>
      <CardsManager />
    </Suspense>
  );
}
