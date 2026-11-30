// PNR verification through an authorised airline or supplier API. Pure and unit-tested.
//
// No API is connected today: the agency tickets through an external supplier, so PNRs are checked with that
// supplier directly and recorded by an admin or ticketing agent ("Manual supplier verification required").
// When an authorised connection exists, it implements PnrVerifier and is listed in CONNECTED_PNR_VERIFIERS.
//
// A PNR is NEVER verified because its format looks right: only an explicit "found" answer from the connection,
// for the same record locator, gives Verified. Anything else is Not found or Failed, with the reason.
import type { PnrProvider } from "@/types/ticketing";

export type PnrVerificationSource = "Manual supplier check" | "Supplier API" | "Airline API";
export const PNR_VERIFICATION_SOURCES: PnrVerificationSource[] = ["Manual supplier check", "Supplier API", "Airline API"];
export const MANUAL_REQUIRED = "Manual supplier verification required";

/** What a connection is asked: the PNR as recorded. */
export type PnrQuery = { recordLocator: string; airlineLocator?: string; airline?: string; provider: PnrProvider };
/** What a connection answers. `locator` is the record locator the supplier itself returned. */
export type PnrLookup = { found: true; locator: string; summary?: string } | { found: false; summary?: string };

export interface PnrVerifier {
  readonly name: string; // shown to staff, e.g. "Amadeus"
  readonly source: Exclude<PnrVerificationSource, "Manual supplier check">;
  /** Which recorded PNRs this connection can check. */
  handles(provider: PnrProvider): boolean;
  lookup(pnr: PnrQuery): Promise<PnrLookup>;
}

/** Authorised PNR verification connections. EMPTY: none is connected. Never add a demo or mock one here. */
const CONNECTED_PNR_VERIFIERS: readonly PnrVerifier[] = [];

/** The connection that can check this PNR, or null (then: manual supplier verification). */
export function pnrVerifierFor(provider: PnrProvider, connected: readonly PnrVerifier[] = CONNECTED_PNR_VERIFIERS): PnrVerifier | null {
  return connected.find((v) => v.handles(provider)) ?? null;
}

const clean = (s: string | undefined, max = 200) => (s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const norm = (s: string) => s.trim().toUpperCase();

/**
 * Turns an API answer (or an error) into the result to record. Verified only when the supplier explicitly
 * found a reservation with the same record locator; otherwise Not found / Failed, always with a reason.
 */
export function apiVerificationResult(
  pnr: PnrQuery,
  answer: { ok: true; lookup: PnrLookup } | { ok: false; error: string },
  verifierName: string,
): { status: "Verified" | "Not found" | "Failed"; notes: string } {
  if (!answer.ok) return { status: "Failed", notes: `${verifierName} check failed: ${clean(answer.error, 160) || "no answer"}` };
  const l = answer.lookup;
  if (!l || typeof l !== "object" || typeof l.found !== "boolean") return { status: "Failed", notes: `${verifierName} gave no usable answer.` };
  if (!l.found) return { status: "Not found", notes: `${verifierName}: no reservation with record locator ${norm(pnr.recordLocator)}.${l.summary ? ` ${clean(l.summary)}` : ""}` };
  if (typeof l.locator !== "string" || norm(l.locator) !== norm(pnr.recordLocator)) {
    return { status: "Failed", notes: `${verifierName} returned a different reservation (${clean(l.locator, 20) || "none"}), so it wasn't accepted.` };
  }
  return { status: "Verified", notes: `${verifierName}: reservation ${norm(pnr.recordLocator)} found.${l.summary ? ` ${clean(l.summary)}` : ""}` };
}
