// The PNR verification badge, shared by the booking's Ticketing section and the bookings list.
// Verification is separate from the PNR's reservation status and from tickets.
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import type { PnrVerificationStatus } from "@/types/ticketing";

export const VERIFICATION_TONE: Record<PnrVerificationStatus, BadgeTone> = { Pending: "warning", Verified: "success", "Not found": "danger", Failed: "neutral" };
export const VERIFICATION_LABEL: Record<PnrVerificationStatus, string> = { Pending: "Verification pending", Verified: "Verified", "Not found": "Not found", Failed: "Check failed" };

export function PnrVerificationBadge({ status, title }: { status: PnrVerificationStatus; title?: string }) {
  return (
    <span title={title}>
      <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
    </span>
  );
}
