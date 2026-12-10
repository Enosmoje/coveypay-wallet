import { redirect } from "next/navigation";

// Old link from the security-module preview.
export default function OldSecurity() {
  redirect("/dashboard/security");
}
