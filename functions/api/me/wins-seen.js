import { jsonResponse } from "../../lib/response.js";
import { studentRpc } from "../../lib/wins-v3.js";
import { hasExactKeys, readJsonBody } from "../../lib/validation.js";

export async function onRequestPost({ request, env }) {
  const body = await readJsonBody(request.clone(), 256);
  const time = hasExactKeys(body, ["seenAt"]) && typeof body.seenAt === "string" ? new Date(body.seenAt) : null;
  if (!time || Number.isNaN(time.getTime())) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, { mutation: true, rpc: "set_wins_seen", args: { p_seen_at: time.toISOString() }, map: () => ({ ok: true }) });
}
