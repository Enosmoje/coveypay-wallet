import { Suspense } from "react";
import { ApproveRequest } from "./ApproveRequest";

export default function ApprovePage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-white/60" />}>
      <ApproveRequest />
    </Suspense>
  );
}
