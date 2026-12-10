import { jsonResponse } from "../../../lib/response.js";
import { staffRpc } from "../../../lib/wins-v3.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

export async function onRequestPost({ request, env }) {
  const body = await readJsonBody(request.clone(), 256);
  if (!hasExactKeys(body, ["periodKey"]) || typeof body.periodKey !== "string" || !/^[a-z0-9:_-]{1,64}$/u.test(body.periodKey)) return jsonResponse({ error: "invalid_request" }, 400);
  return staffRpc(request, env, { mutation: true, rpc: "reconcile_recognition", args: { p_period_key: body.periodKey }, map: () => ({ ok: true }) });
}
