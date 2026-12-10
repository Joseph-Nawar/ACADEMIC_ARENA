import { jsonResponse } from "../../../lib/response.js";
import { requireStudent, rpcFailure } from "../../../lib/route-auth.js";
import { userAuthClient } from "../../../lib/provider.js";
import { count, first, iso, studentRpc } from "../../../lib/wins-v3.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

const STATES = new Set(["public", "private", "withdrawn", "awaiting_consent", "earlier"]);

export async function onRequestGet({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: false });
  if (auth.response) return auth.response;
  const client = userAuthClient(env, auth.session.providerAccessToken);
  const [settings, history] = await Promise.all([client.rpc("my_recognition_settings"), client.rpc("my_recognition")]);
  if (settings.error) return rpcFailure(settings.error);
  if (history.error || !Array.isArray(history.data)) return rpcFailure(history.error);
  const row = first(settings.data) || {};
  return jsonResponse({
    autoCelebrate: row.auto_celebrate === true, canRestore: count(row.can_restore),
    items: history.data.filter((item) => STATES.has(item.state)).map((item) => ({
      tier: item.tier, period: item.period, state: item.state, ...(item.post_id ? { postId: item.post_id } : {}), earnedAt: iso(item.earned_at) })),
  });
}

export async function onRequestPut({ request, env }) {
  const body = await readJsonBody(request.clone(), 256);
  if (!hasExactKeys(body, ["autoCelebrate"]) || typeof body.autoCelebrate !== "boolean") return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, {
    mutation: true, rpc: "save_my_recognition_settings", args: { p_auto_celebrate: body.autoCelebrate },
    map: (data) => { const row = first(data) || {}; return { autoCelebrate: row.auto_celebrate === true, canRestore: count(row.can_restore) }; },
  });
}
