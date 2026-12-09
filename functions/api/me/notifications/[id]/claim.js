import { jsonResponse } from "../../../../lib/response.js";
import { UUID_PATTERN } from "../../../../lib/route-auth.js";
import { studentRpc } from "../../../../lib/wins-v3.js";

// One session at a time may show a celebration (2-minute lease); a second device or tab gets claimed:false.
export async function onRequestPost({ request, env, params }) {
  const id = String(params.id || "");
  if (!UUID_PATTERN.test(id)) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, { mutation: true, rpc: "claim_celebration", args: { p_notification_id: id }, map: (data) => ({ claimed: data === true }) });
}
