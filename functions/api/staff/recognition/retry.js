import { jsonResponse } from "../../../lib/response.js";
import { staffRpc } from "../../../lib/wins-v3.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

export async function onRequestPost({ request, env }) {
  const body = await readJsonBody(request.clone(), 256);
  if (!hasExactKeys(body, ["ref"]) || typeof body.ref !== "string" || !/^[0-9a-f]{32}$/u.test(body.ref)) return jsonResponse({ error: "invalid_request" }, 400);
  return staffRpc(request, env, { mutation: true, rpc: "retry_recognition_work", args: { p_ref: body.ref }, map: () => ({ ok: true }) });
}
