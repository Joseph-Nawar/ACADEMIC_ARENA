import { userAuthClient } from "../../../../lib/provider.js";
import { jsonResponse } from "../../../../lib/response.js";
import { UUID_PATTERN, requireStaff, rpcFailure } from "../../../../lib/route-auth.js";
import { readJsonBody } from "../../../../lib/validation.js";

const DECISIONS = ["approved", "rejected", "hidden", "removed"];
const REJECT_REASONS = ["not_a_fit", "unclear", "duplicate", "other", "private_info", "link_or_contact", "inappropriate"];

// Body: {decision} (Phase 1) or {decision, reason?, clearDescription?}. A reason only goes with a rejection; the only
// approval variant is "approve without the description", which carries its own fixed reason code.
export async function onRequestPost({ request, env, params }) {
  const auth = await requireStaff(request, env, "campus_wins.moderate", { mutation: true });
  if (auth.response) return auth.response;
  const id = String(params.id || "");
  const body = await readJsonBody(request, 256);
  const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
  const shapeOk = keys.includes("decision") && keys.every((key) => ["decision", "reason", "clearDescription"].includes(key));
  const clear = body?.clearDescription === true;
  const reason = body?.reason;
  const valid = UUID_PATTERN.test(id) && shapeOk && DECISIONS.includes(body.decision) &&
    (body.clearDescription === undefined || typeof body.clearDescription === "boolean") &&
    (reason === undefined || (body.decision === "rejected" && REJECT_REASONS.includes(reason))) &&
    (!clear || body.decision === "approved");
  if (!valid) return jsonResponse({ error: "invalid_moderation" }, 400);
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("moderate_campus_win", {
    p_submission_id: id, p_decision: body.decision,
    p_reason_code: clear ? "description_removed" : reason ?? null, p_clear_description: clear,
  });
  if (error) return rpcFailure(error);
  return jsonResponse({ status: data });
}
