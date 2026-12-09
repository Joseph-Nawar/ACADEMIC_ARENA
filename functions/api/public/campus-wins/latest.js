import { anonymousAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { iso } from "../../../lib/wins-v3.js";

export async function onRequestGet({ env }) {
  const { data, error } = await anonymousAuthClient(env).rpc("public_campus_wins_latest");
  if (error) return jsonResponse({ latestAt: null });
  return jsonResponse({ latestAt: iso(data) });
}
