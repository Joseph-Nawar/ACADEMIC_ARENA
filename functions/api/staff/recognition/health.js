import { count, iso, staffRpc } from "../../../lib/wins-v3.js";

const STEPS = new Set(["record", "effects"]);
const STATES = new Set(["retrying", "stalled"]);

export const onRequestGet = ({ request, env }) => staffRpc(request, env, {
  mutation: false, rpc: "recognition_health",
  map: (data) => ({
    flags: { recognitionIntake: data?.flags?.recognitionIntake === true, autoCelebrations: data?.flags?.autoCelebrations === true, notifications: data?.flags?.notifications === true },
    cutoff: iso(data?.cutoff), lastSuccessAt: iso(data?.lastSuccessAt), stale: data?.stale === true,
    pending: count(data?.pending), retrying: count(data?.retrying), stalled: count(data?.stalled), reconcileSuggested: count(data?.reconcileSuggested),
    failures: (Array.isArray(data?.failures) ? data.failures : []).slice(0, 50).map((f) => ({
      ref: String(f.ref).slice(0, 32), period: String(f.period).slice(0, 40), step: STEPS.has(f.step) ? f.step : "record",
      sqlstate: String(f.sqlstate || "").slice(0, 5), attempts: count(f.attempts), state: STATES.has(f.state) ? f.state : "retrying" })),
  }),
});
