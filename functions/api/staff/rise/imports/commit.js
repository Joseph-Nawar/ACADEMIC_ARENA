import { userAuthClient } from "../../../../lib/provider.js";
import { jsonResponse } from "../../../../lib/response.js";
import { REASONS, validId } from "../../../../lib/rise.js";
import { requireStaff, rpcFailure } from "../../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../../lib/validation.js";

export async function onRequestPost({ request, env }) {
  const auth = await requireStaff(request, env, "rise.import", { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 512);
  if (!hasExactKeys(body, ["previewId", "acknowledgedUnmatched", "reason"]) || !validId(body.previewId) ||
      !Number.isSafeInteger(body.acknowledgedUnmatched) || body.acknowledgedUnmatched < 0 ||
      !(body.reason === null || REASONS.has(body.reason))) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_commit_import", {
    p_preview_id: body.previewId, p_acknowledged_unmatched: body.acknowledgedUnmatched, p_reason: body.reason,
  });
  if (error) return rpcFailure(error);
  return jsonResponse({ result: { status: data?.status, remaining: data?.remaining, counts: data?.counts } });
}
