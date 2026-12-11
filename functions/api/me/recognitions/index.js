import { jsonResponse } from "../../../lib/response.js";
import { requireStudent, rpcFailure } from "../../../lib/route-auth.js";
import { userAuthClient } from "../../../lib/provider.js";
import { iso } from "../../../lib/wins-v3.js";
import { isStaffTemplate } from "../../../lib/win-catalog.js";

// The student's own staff recognitions: open invitations (feature on) and accepted ones (always, so they can be removed).
export async function onRequestGet({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: false });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("my_staff_recognitions");
  if (error || !Array.isArray(data)) return rpcFailure(error);
  return jsonResponse({
    items: data.filter((row) => isStaffTemplate(row.template_key) && (row.state === "invited" || row.state === "accepted")).map((row) => ({
      id: row.id, type: row.template_key, state: row.state, createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
      ...(typeof row.context === "string" && row.context ? { context: row.context.slice(0, 140) } : {}),
      ...(row.state === "accepted" && row.post_id ? { postId: row.post_id } : {}),
    })),
  });
}
