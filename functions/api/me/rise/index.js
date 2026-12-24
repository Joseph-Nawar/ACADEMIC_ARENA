import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { studentProjection } from "../../../lib/rise.js";
import { requireStudent, rpcFailure } from "../../../lib/route-auth.js";

// The signed-in student's own Rise progress and rewards. No attendance detail.
export async function onRequestGet({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: false });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("my_rise");
  if (error?.code === "AAI12") return jsonResponse({ state: "unavailable" });
  if (error) return rpcFailure(error);
  return jsonResponse(studentProjection(data));
}
