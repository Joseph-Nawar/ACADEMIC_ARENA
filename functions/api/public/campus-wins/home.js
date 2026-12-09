import { anonymousAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { interleave, mapItem } from "../../../lib/wins-v3.js";

export async function onRequestGet({ env }) {
  const { data, error } = await anonymousAuthClient(env).rpc("public_campus_wins_home");
  if (error || !Array.isArray(data)) return jsonResponse({ items: [] });
  return jsonResponse({ items: interleave(data.slice(0, 3).map((row) => mapItem({ ...row, kind: "post" }))) });
}
