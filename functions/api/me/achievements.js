import { userAuthClient } from "../../lib/provider.js";
import { jsonResponse } from "../../lib/response.js";
import { requireStudent, rpcFailure } from "../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../lib/validation.js";
import { TEMPLATE_CATEGORIES, displayDate } from "../../lib/campus-wins.js";
import { STUDENT_TEMPLATES } from "../../lib/win-catalog.js";
import { checkText } from "../../lib/win-text.js";

const FEEDBACK = new Set(["not_a_fit", "unclear", "duplicate", "other", "private_info", "link_or_contact", "inappropriate"]);
const PROMPT_KEY = /^[a-z][a-z0-9_]{2,47}$/u;

export async function onRequestGet({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: false });
  if (auth.response) return auth.response;
  const client = userAuthClient(env, auth.session.providerAccessToken);
  let { data, error } = await client.rpc("my_campus_wins_v2");
  if (error?.code === "PGRST202") ({ data, error } = await client.rpc("my_campus_wins"));
  if (error || !Array.isArray(data)) return rpcFailure(error);
  return jsonResponse({
    submissions: data.map((item) => ({
      id: item.id, type: item.template_key, status: item.status, created: displayDate(item.created_at),
      ...(typeof item.description === "string" && item.description ? { description: item.description.slice(0, 140) } : {}),
      ...(FEEDBACK.has(item.reason_code) ? { feedback: item.reason_code } : {}),
    })),
  });
}

// Legacy body {type} keeps the Phase 1 contract exactly. The Release 2 body may add an optional description and the
// weekly prompt it answers; text is validated here with the same rule as the browser and the database.
export async function onRequestPost({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 1024);
  const legacy = hasExactKeys(body, ["type"]);
  const extended = body !== null && typeof body === "object" && !Array.isArray(body) && Object.hasOwn(body, "type") &&
    Object.keys(body).every((key) => ["type", "description", "promptKey"].includes(key));
  if (!legacy && !extended) return jsonResponse({ error: "invalid_achievement" }, 400);
  const client = userAuthClient(env, auth.session.providerAccessToken);
  if (legacy) {
    if (!Object.hasOwn(TEMPLATE_CATEGORIES, body.type)) return jsonResponse({ error: "invalid_achievement" }, 400);
    const { data, error } = await client.rpc("submit_campus_win", { p_template_key: body.type });
    if (error) return rpcFailure(error);
    return jsonResponse({ state: "pending", id: data }, 201);
  }
  if (!STUDENT_TEMPLATES.includes(body.type)) return jsonResponse({ error: "invalid_achievement" }, 400);
  if (body.description !== undefined && body.description !== null && typeof body.description !== "string") return jsonResponse({ error: "invalid_description" }, 400);
  const checked = checkText(body.description ?? null);
  if (!checked.ok) return jsonResponse({ error: "invalid_description", reason: checked.reason }, 400);
  if (body.promptKey !== undefined && body.promptKey !== null && (typeof body.promptKey !== "string" || !PROMPT_KEY.test(body.promptKey))) {
    return jsonResponse({ error: "invalid_achievement" }, 400);
  }
  const { data, error } = await client.rpc("submit_campus_win_v2", {
    p_template_key: body.type, p_description: checked.text, p_prompt_key: body.promptKey ?? null,
  });
  if (error) return rpcFailure(error);
  return jsonResponse({ state: "pending", id: data }, 201);
}
