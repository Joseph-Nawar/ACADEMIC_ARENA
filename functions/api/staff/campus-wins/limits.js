import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { requireStaff, rpcFailure } from "../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";
import { count, first } from "../../../lib/wins-v3.js";

// Administrator-only: how often one student may share a win. Changes are audited by the database.
export async function onRequestGet({ request, env }) {
  const auth = await requireStaff(request, env, "rewards.process", { mutation: false });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("get_contribution_limits");
  if (error) return rpcFailure(error);
  const row = first(data) || {};
  return jsonResponse({ daily: count(row.daily_limit), weekly: count(row.weekly_limit), promptRotation: row.prompt_rotation === true });
}

export async function onRequestPut({ request, env }) {
  const auth = await requireStaff(request, env, "rewards.process", { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 128);
  if (!hasExactKeys(body, ["daily", "weekly"]) || !Number.isInteger(body.daily) || !Number.isInteger(body.weekly) ||
      body.daily < 1 || body.daily > 10 || body.weekly < body.daily || body.weekly > 30) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const { error } = await userAuthClient(env, auth.session.providerAccessToken)
    .rpc("set_contribution_limits", { p_daily: body.daily, p_weekly: body.weekly });
  if (error) return rpcFailure(error);
  return jsonResponse({ daily: body.daily, weekly: body.weekly });
}
