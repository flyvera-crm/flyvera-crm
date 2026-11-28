// Duffel connection (API v2), TEST MODE ONLY. SERVER ONLY: the token is read from DUFFEL_ACCESS_TOKEN (no
// NEXT_PUBLIC_ prefix, so Next.js never puts it in the browser bundle). It lives only in .env.local / the
// hosting provider's environment variables, is never committed, logged or returned to the browser.
//
// Test mode is enforced three times: DUFFEL_ENVIRONMENT must be "test", the token must be a Duffel test
// token, and any response Duffel marks as live (live_mode true) is refused. The database also refuses a
// live Duffel offer (migration 26).
import type { FlightSupplier } from "@/lib/flight-suppliers";
import { DUFFEL_NAME, type DuffelErrorInfo, type OfferRequestBody } from "@/lib/suppliers/duffel-map";

const BASE_URL = "https://api.duffel.com";
const API_VERSION = "v2";
export const SEARCH_TIMEOUT_MS = 20_000; // Duffel's own supplier timeout for a search
const REQUEST_TIMEOUT_MS = 40_000;

/** Whether Duffel test mode is configured, and why not. The token itself is never part of the answer. */
export function duffelStatus(env: Record<string, string | undefined> = process.env): { ok: true } | { ok: false; problem: string } {
  const token = env.DUFFEL_ACCESS_TOKEN?.trim() ?? "";
  if (!token) return { ok: false, problem: "Duffel isn't configured (no DUFFEL_ACCESS_TOKEN)." };
  if (env.DUFFEL_ENVIRONMENT !== "test") return { ok: false, problem: 'Duffel is test-mode only: set DUFFEL_ENVIRONMENT to "test".' };
  if (!token.startsWith("duffel_test_")) return { ok: false, problem: "DUFFEL_ACCESS_TOKEN isn't a Duffel test token: only test mode is allowed." };
  return { ok: true };
}

export class DuffelError extends Error {
  readonly info: DuffelErrorInfo;
  constructor(info: DuffelErrorInfo) {
    super(`Duffel request failed (${info.status ?? "no response"})`);
    this.info = info;
  }
}

/** One call to Duffel. `fetchImpl` is replaceable for tests; nothing here logs the request or the token. */
export async function duffelRequest(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  opts: { fetchImpl?: typeof fetch; env?: Record<string, string | undefined>; timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  if (typeof window !== "undefined") throw new Error("The Duffel connection can only be used on the server.");
  const env = opts.env ?? process.env;
  const status = duffelStatus(env);
  if (!status.ok) throw new DuffelError({ code: "not_configured", message: status.problem });
  if (!/^\/air\/[a-z_]+(\/[A-Za-z0-9_]+)?(\?[A-Za-z0-9_=&]*)?$/.test(path)) throw new Error("Unexpected Duffel path.");

  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.DUFFEL_ACCESS_TOKEN!.trim()}`,
        "Duffel-Version": API_VERSION,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new DuffelError({}); // timeout or lost connection
  }
  const requestId = res.headers.get("x-request-id");
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const err = (Array.isArray(json.errors) ? json.errors[0] : null) as Record<string, unknown> | null;
    const meta = (json.meta ?? {}) as Record<string, unknown>;
    throw new DuffelError({
      status: res.status,
      code: typeof err?.code === "string" ? err.code : null,
      title: typeof err?.title === "string" ? err.title : null,
      message: typeof err?.message === "string" ? err.message : null,
      requestId: requestId ?? (typeof meta.request_id === "string" ? meta.request_id : null),
    });
  }
  const data = (json.data ?? {}) as Record<string, unknown>;
  if (data.live_mode !== false) {
    // Never use live data in this phase, whatever the token says.
    throw new DuffelError({ status: res.status, code: "live_mode_refused", message: "Duffel returned live data; only test mode is allowed.", requestId });
  }
  return data;
}

/** Creates a Duffel offer request and returns it with its offers (test mode). */
export function createOfferRequest(body: OfferRequestBody, opts?: Parameters<typeof duffelRequest>[3]) {
  return duffelRequest("POST", `/air/offer_requests?return_offers=true&supplier_timeout=${SEARCH_TIMEOUT_MS}`, body, opts);
}

/** The latest version of one offer: price, availability and conditions now (test mode). */
export function getOffer(offerId: string, opts?: Parameters<typeof duffelRequest>[3]) {
  if (!/^off_[A-Za-z0-9]+$/.test(offerId)) throw new Error("Unexpected Duffel offer ID.");
  return duffelRequest("GET", `/air/offers/${offerId}`, undefined, opts);
}

/** Duffel in the supplier registry (only when test mode is configured: see flight-suppliers.ts). */
export const duffelSupplier: Pick<FlightSupplier, "name" | "kind" | "testMode"> = { name: DUFFEL_NAME, kind: "NDC", testMode: true };

/** Creates an order in Duffel's TEST environment (hold, or instant from the test balance). */
export function createOrder(body: unknown, opts?: Parameters<typeof duffelRequest>[3]) {
  return duffelRequest("POST", "/air/orders", body, opts);
}
