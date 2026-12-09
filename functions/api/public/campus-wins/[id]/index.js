import { anonymousAuthClient } from "../../../../lib/provider.js";
import { jsonResponse } from "../../../../lib/response.js";
import { UUID_PATTERN } from "../../../../lib/route-auth.js";
import { mapPost } from "../../../../lib/wins-v3.js";

// One response for every reason a post is not visible (missing, hidden, withdrawn, revoked, consent off).
export async function onRequestGet({ env, params }) {
  const id = String(params.id || "");
  const notFound = () => jsonResponse({ error: "not_found" }, 404);
  if (!UUID_PATTERN.test(id)) return notFound();
  const { data, error } = await anonymousAuthClient(env).rpc("public_campus_win", { p_post_id: id });
  if (error) return jsonResponse({ error: "unavailable" }, 503);
  const row = Array.isArray(data) ? data[0] : null;
  return row ? jsonResponse({ post: mapPost(row) }) : notFound();
}
