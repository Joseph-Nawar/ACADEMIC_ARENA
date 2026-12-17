import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { SEASON_KEY, TITLE_PATTERN, validWeeks } from "../../../lib/rise.js";
import { requireStaff, rpcFailure } from "../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

// Create a draft season.
export async function onRequestPost({ request, env }) {
  const auth = await requireStaff(request, env, "rise.configure", { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 16384);
  if (!hasExactKeys(body, ["key", "title", "contract", "synthetic", "weeks"]) || !SEASON_KEY.test(body.key) ||
      !TITLE_PATTERN.test(body.title) || !["sessions", "weekly"].includes(body.contract) || typeof body.synthetic !== "boolean" ||
      !validWeeks(body.weeks)) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_create_season", {
    p_key: body.key, p_title: body.title, p_contract: body.contract, p_synthetic: body.synthetic, p_weeks: body.weeks,
  });
  if (error) return rpcFailure(error);
  return jsonResponse({ seasonId: data }, 201);
}
