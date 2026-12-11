import { sameOriginRequest } from "../../lib/csrf.js";
import { userAuthClient } from "../../lib/provider.js";
import { resolveSession } from "../../lib/session.js";
import { readJsonBody, hasExactKeys } from "../../lib/validation.js";

const EVENTS = new Set(["wins_view", "home_preview_view", "home_to_feed", "notification_open", "prompt_view"]);
const empty = () => new Response(null, { status: 204 });

// First-party, fire-and-forget, always 204. Only a signed-in student's daily unique is recorded (hashed in
// the database with a per-day salt); the database ignores it unless the owner has approved engagement metrics.
export async function onRequestPost({ request, env }) {
  try {
    if (!sameOriginRequest(request)) return empty();
    const body = await readJsonBody(request, 256);
    const keys = body && typeof body === "object" ? Object.keys(body) : [];
    const shape = hasExactKeys(body, ["event"]) || hasExactKeys(body, ["event", "source"]);
    if (!shape || !EVENTS.has(body.event) || (keys.includes("source") && !["student", "system", "staff"].includes(body.source))) return empty();
    const { session } = await resolveSession(request, env);
    if (!session?.roleNames?.includes("student")) return empty();
    await userAuthClient(env, session.providerAccessToken).rpc("record_engagement", { p_event: body.event, p_source: body.source || "all" });
  } catch { /* never surfaces */ }
  return empty();
}
