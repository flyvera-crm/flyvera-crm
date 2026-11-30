// Records a PNR verification result that came from an authorised API. SERVER ONLY: the supplier connection
// (service role) calls record_pnr_api_verification() (migration 27), which app users can't call. It checks
// that the staff member who asked may verify PNRs, stamps them and the time, writes the booking timeline line,
// and is audited. Manual results never come here: staff record those with verify_pnr().
import { createAdminClient } from "@/lib/supabase/admin";
import type { PnrVerificationSource } from "@/lib/pnr-verifiers";

export async function recordApiVerification(args: {
  pnrId: string;
  status: "Verified" | "Not found" | "Failed";
  source: Exclude<PnrVerificationSource, "Manual supplier check">;
  notes: string;
  requestedBy: string;
}): Promise<boolean> {
  if (typeof window !== "undefined") throw new Error("API verification results can only be recorded on the server.");
  const admin = createAdminClient();
  if (!admin) return false;
  const { error } = await admin.rpc("record_pnr_api_verification", {
    p_pnr_id: args.pnrId,
    p_status: args.status,
    p_source: args.source,
    p_notes: args.notes,
    p_requested_by: args.requestedBy,
  });
  return !error;
}
