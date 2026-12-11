import { anonymousAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { first } from "../../../lib/wins-v3.js";

// The weekly prompt in force right now, or null (feature off, no prompt scheduled, or outside the teaching terms).
export async function onRequestGet({ env }) {
  const { data, error } = await anonymousAuthClient(env).rpc("current_weekly_prompt");
  const row = error ? null : first(data);
  if (!row || typeof row.body !== "string") return jsonResponse({ prompt: null });
  return jsonResponse({
    prompt: {
      key: String(row.prompt_key).slice(0, 48), text: row.body.slice(0, 110), templateKey: String(row.template_key).slice(0, 32),
      category: String(row.category_key).slice(0, 24), weekStart: String(row.week_start).slice(0, 10), weekEnd: String(row.week_end).slice(0, 10),
    },
  });
}
