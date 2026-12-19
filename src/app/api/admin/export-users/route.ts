import { decoyRoute } from "@/lib/security/decoyRoute";

// Decoy: never used by CoveyPay. Calling it trips a wire (see src/lib/security/traps.ts).
export const dynamic = "force-dynamic";
export const { GET, POST, PUT, DELETE } = decoyRoute("/api/admin/export-users");
