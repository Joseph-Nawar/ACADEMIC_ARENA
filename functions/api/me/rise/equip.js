import { userAuthClient } from "../../../lib/provider.js";
import { emptyResponse, jsonResponse } from "../../../lib/response.js";
import { ITEM_PATTERN, SLOTS } from "../../../lib/rise.js";
import { requireStudent, rpcFailure } from "../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

// { slot, item }: item null clears the slot. Ownership is checked in the database.
export async function onRequestPut({ request, env }) {
  const auth = await requireStudent(request, env, { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 256);
  if (!hasExactKeys(body, ["slot", "item"]) || !SLOTS.has(body.slot) || !(body.item === null || (typeof body.item === "string" && ITEM_PATTERN.test(body.item)))) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const { error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_equip", { p_slot: body.slot, p_item_key: body.item });
  if (error) return rpcFailure(error);
  return emptyResponse();
}
