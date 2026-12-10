import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";
import { requireStaff, rpcFailure } from "../../../lib/route-auth.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const KEY = /^[a-z][a-z0-9_]{2,47}$/u;
const day = (value) => String(value).slice(0, 10);

// Moderators see the schedule (with what would run if nothing is chosen) and the bank to choose from.
export async function onRequestGet({ request, env }) {
  const auth = await requireStaff(request, env, "campus_wins.moderate", { mutation: false });
  if (auth.response) return auth.response;
  const client = userAuthClient(env, auth.session.providerAccessToken);
  const [schedule, bank] = await Promise.all([client.rpc("list_prompt_schedule", { p_weeks: 12 }), client.rpc("list_prompt_bank")]);
  if (schedule.error || bank.error || !Array.isArray(schedule.data) || !Array.isArray(bank.data)) return rpcFailure(schedule.error || bank.error);
  return jsonResponse({
    schedule: schedule.data.map((row) => ({ week: day(row.week_start), key: row.prompt_key ? String(row.prompt_key).slice(0, 48) : null,
      text: row.body ? String(row.body).slice(0, 110) : null, origin: ["scheduled", "rotation", "none"].includes(row.origin) ? row.origin : "none" })),
    bank: bank.data.map((row) => ({ key: String(row.prompt_key).slice(0, 48), text: String(row.body).slice(0, 110), type: String(row.template_key).slice(0, 32), active: row.active === true })),
  });
}

// Schedule {week, key}; with no key the week returns to the automatic rotation.
export async function onRequestPost({ request, env }) {
  const auth = await requireStaff(request, env, "campus_wins.moderate", { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 256);
  const client = userAuthClient(env, auth.session.providerAccessToken);
  if (hasExactKeys(body, ["week", "key"]) && DATE.test(String(body.week)) && KEY.test(String(body.key))) {
    const { error } = await client.rpc("schedule_weekly_prompt", { p_week_start: body.week, p_prompt_key: body.key });
    return error ? rpcFailure(error) : jsonResponse({ ok: true });
  }
  if (hasExactKeys(body, ["week"]) && DATE.test(String(body.week))) {
    const { error } = await client.rpc("unschedule_weekly_prompt", { p_week_start: body.week });
    return error ? rpcFailure(error) : jsonResponse({ ok: true });
  }
  return jsonResponse({ error: "invalid_request" }, 400);
}
