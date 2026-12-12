import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { validId } from "../../../lib/rise.js";
import { requireStudent, rpcFailure } from "../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

// Mark reveals as seen. Ownership never depends on this.
export async function onRequestPost({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 4096);
  if (!hasExactKeys(body, ["ids"]) || !Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 50 || !body.ids.every(validId)) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_acknowledge_receipts", { p_ids: body.ids });
  if (error) return rpcFailure(error);
  return jsonResponse({ acknowledged: data });
}
