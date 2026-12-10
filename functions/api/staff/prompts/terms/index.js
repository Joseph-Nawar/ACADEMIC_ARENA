import { jsonResponse } from "../../../../lib/response.js";
import { hasExactKeys, readJsonBody } from "../../../../lib/validation.js";
import { staffRpc } from "../../../../lib/wins-v3.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/u;

// Teaching terms bound when prompts run (administrator). With none configured every week counts.
export const onRequestGet = ({ request, env }) => staffRpc(request, env, {
  mutation: false, rpc: "list_teaching_terms",
  map: (data) => ({ terms: (Array.isArray(data) ? data : []).map((row) => ({ id: row.id, label: String(row.label).slice(0, 60), start: String(row.start_date).slice(0, 10), end: String(row.end_date).slice(0, 10) })) }),
});

export async function onRequestPost({ request, env }) {
  const body = await readJsonBody(request, 256);
  if (!hasExactKeys(body, ["label", "start", "end"]) || typeof body.label !== "string" || body.label.trim().length < 1 || body.label.length > 60 ||
      !DATE.test(String(body.start)) || !DATE.test(String(body.end))) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  return staffRpc(request, env, {
    mutation: true, rpc: "save_teaching_term", args: { p_label: body.label.trim(), p_start: body.start, p_end: body.end },
    map: (id) => ({ id }),
  });
}
