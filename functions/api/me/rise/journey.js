import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { journeyProjection } from "../../../lib/rise.js";
import { requireStudent, rpcFailure } from "../../../lib/route-auth.js";

// Tier thresholds and what changed since the student last looked. A POST: it
// remembers the XP and tier just shown (never a visit), so it needs CSRF.
export async function onRequestPost({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: true });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_journey");
  if (error) return rpcFailure(error);
  return jsonResponse(journeyProjection(data));
}
