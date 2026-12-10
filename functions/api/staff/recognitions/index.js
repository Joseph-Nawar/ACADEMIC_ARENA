import { userAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { requireStaff, rpcFailure, UUID_PATTERN } from "../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";
import { isStaffTemplate } from "../../../lib/win-catalog.js";
import { checkText } from "../../../lib/win-text.js";
import { first, iso } from "../../../lib/wins-v3.js";

const PERM = "campus_wins.recognize";

// History of recognitions issued by staff. "closed" covers declined, expired and revoked alike: a student's decline is private.
export async function onRequestGet({ request, env }) {
  const auth = await requireStaff(request, env, PERM, { mutation: false });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("list_staff_recognitions");
  if (error || !Array.isArray(data)) return rpcFailure(error);
  return jsonResponse({
    items: data.map((row) => ({
      id: row.id, recipient: String(row.recipient_name || "").slice(0, 60), type: row.template_key,
      status: ["invited", "published", "withdrawn", "closed"].includes(row.status) ? row.status : "closed",
      createdAt: iso(row.created_at), expiresAt: iso(row.expires_at), mine: row.mine === true,
      ...(typeof row.context === "string" && row.context ? { context: row.context.slice(0, 140) } : {}),
    })),
  });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireStaff(request, env, PERM, { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, 1024);
  const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
  if (!keys.includes("studentId") || !keys.includes("type") || !keys.includes("requestKey") ||
      !keys.every((key) => ["studentId", "type", "context", "requestKey"].includes(key)) ||
      !UUID_PATTERN.test(String(body.studentId)) || !UUID_PATTERN.test(String(body.requestKey)) || !isStaffTemplate(body.type) ||
      (body.context !== undefined && body.context !== null && typeof body.context !== "string")) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const checked = checkText(body.context ?? null);
  if (!checked.ok) return jsonResponse({ error: "invalid_description", reason: checked.reason }, 400);
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("create_staff_recognition", {
    p_recipient: body.studentId, p_template_key: body.type, p_context: checked.text, p_request_key: body.requestKey,
  });
  if (error) return rpcFailure(error);
  const row = first(data) || {};
  return jsonResponse({ id: row.id, existing: row.existing === true }, row.existing === true ? 200 : 201);
}
