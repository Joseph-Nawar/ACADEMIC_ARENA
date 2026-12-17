import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { validId, validRevision, validWeek, validWeeks } from "../../../lib/rise.js";
import { requireStaff, rpcFailure } from "../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

// One season action per request. Changes carry the revision the staff member
// was looking at, so an out-of-date screen cannot change anything.
const ACTIONS = {
  weeks: {
    permission: "rise.configure", keys: ["revision", "weeks"], valid: (b) => validRevision(b.revision) && validWeeks(b.weeks),
    rpc: "rise_save_weeks", args: (b) => ({ p_expected_revision: b.revision, p_weeks: b.weeks }),
  },
  status: {
    permission: "rise.configure", keys: ["revision", "status"],
    valid: (b) => validRevision(b.revision) && ["open", "closed", "archived"].includes(b.status),
    rpc: "rise_set_season_status", args: (b) => ({ p_expected_revision: b.revision, p_status: b.status }),
  },
  readiness: {
    permission: "rise.configure", keys: ["week"], valid: (b) => validWeek(b.week),
    rpc: "rise_week_readiness", args: (b) => ({ p_week: b.week }),
  },
  finalize: {
    permission: "rise.configure", keys: ["revision", "week", "expectedIncomplete"],
    valid: (b) => validRevision(b.revision) && validWeek(b.week) && Number.isSafeInteger(b.expectedIncomplete) && b.expectedIncomplete >= 0,
    rpc: "rise_finalize_week", args: (b) => ({ p_expected_revision: b.revision, p_week: b.week, p_expected_incomplete: b.expectedIncomplete }),
  },
  recalculate: { permission: "rise.configure", keys: [], valid: () => true, rpc: "rise_recalculate_season", args: () => ({}) },
  process: { permission: "rise.import", keys: [], valid: () => true, rpc: "rise_process_season", args: () => ({}) },
};

export async function onRequestPost({ request, env }) {
  const body = await readJsonBody(request.clone(), 16384);
  const action = body && typeof body.action === "string" && Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  // Authorization first: an invalid request from an unauthorised caller is still refused as such.
  const auth = await requireStaff(request, env, action?.permission ?? "rise.configure", { mutation: true });
  if (auth.response) return auth.response;
  if (!action || !hasExactKeys(body, ["action", "seasonId", ...action.keys]) || !validId(body.seasonId) || !action.valid(body)) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken)
    .rpc(action.rpc, { p_season_id: body.seasonId, ...action.args(body) });
  if (error) return rpcFailure(error);
  return body.action === "readiness"
    ? jsonResponse({ participants: data?.participants, incomplete: data?.incomplete, revision: data?.revision })
    : jsonResponse({ remaining: data });
}
