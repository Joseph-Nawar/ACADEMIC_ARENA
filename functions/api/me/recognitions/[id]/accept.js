import { jsonResponse } from "../../../../lib/response.js";
import { UUID_PATTERN } from "../../../../lib/route-auth.js";
import { studentRpc } from "../../../../lib/wins-v3.js";

export async function onRequestPost({ request, env, params }) {
  const id = String(params.id || "");
  if (!UUID_PATTERN.test(id)) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, { mutation: true, rpc: "accept_staff_recognition", args: { p_id: id }, map: (data) => ({ ok: true, postId: typeof data === "string" ? data : null }) });
}
