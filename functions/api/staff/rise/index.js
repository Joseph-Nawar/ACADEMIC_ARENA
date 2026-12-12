import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { requireStaff, rpcFailure } from "../../../lib/route-auth.js";

// Seasons, switches, aggregate progress and audit history. No student data.
export async function onRequestGet({ request, env }) {
  const auth = await requireStaff(request, env, "rise.import", { mutation: false });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_staff_overview");
  if (error) return rpcFailure(error);
  return jsonResponse({ overview: data });
}
