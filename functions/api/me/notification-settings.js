import { jsonResponse } from "../../lib/response.js";
import { first, studentRpc } from "../../lib/wins-v3.js";
import { hasExactKeys, readJsonBody } from "../../lib/validation.js";

const view = (data) => {
  const row = first(data) || {};
  return { achievements: row.achievements !== false, moderation: row.moderation !== false, reactions: row.reactions !== false, popups: row.popups !== false };
};

export const onRequestGet = ({ request, env }) => studentRpc(request, env, { mutation: false, rpc: "my_notification_settings", map: view });

export async function onRequestPut({ request, env }) {
  const body = await readJsonBody(request.clone(), 256);
  const keys = ["achievements", "moderation", "reactions", "popups"];
  if (!hasExactKeys(body, keys) || !keys.every((key) => typeof body[key] === "boolean")) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, {
    mutation: true, rpc: "save_my_notification_settings",
    args: { p_achievements: body.achievements, p_moderation: body.moderation, p_reactions: body.reactions, p_popups: body.popups },
    map: () => ({ achievements: body.achievements, moderation: body.moderation, reactions: body.reactions, popups: body.popups }),
  });
}
