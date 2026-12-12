"use client";

import { useRouter } from "next/navigation";
import { LockScreen } from "@/components/security/LockScreen";

/** Fingerprint / Face ID / face scan before the inbox opens. */
export function AdminGate() {
  const router = useRouter();
  return <LockScreen onUnlocked={() => router.refresh()} />;
}
