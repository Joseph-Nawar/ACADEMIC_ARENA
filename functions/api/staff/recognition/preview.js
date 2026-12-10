import { jsonResponse } from "../../../lib/response.js";
import { count, first, staffRpc } from "../../../lib/wins-v3.js";

// Counts only: never names, never identifiers.
export async function onRequestGet({ request, env }) {
  const periodKey = new URL(request.url).searchParams.get("periodKey");
  if (periodKey !== null && !/^[a-z0-9:_-]{1,64}$/u.test(periodKey)) return jsonResponse({ error: "invalid_request" }, 400);
  return staffRpc(request, env, {
    mutation: false, rpc: "preview_recognition",
    map: (data) => { const row = first(data) || {}; return {
      activeAchievements: count(row.active_achievements), wouldPublish: count(row.publishable), awaitingConsent: count(row.awaiting_consent),
      wouldNotify: count(row.would_notify), publicCelebrations: count(row.public_celebrations) }; },
  });
}
