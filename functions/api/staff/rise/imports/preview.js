import { userAuthClient } from "../../../../lib/provider.js";
import { jsonResponse } from "../../../../lib/response.js";
import { MAX_FILE_BYTES, parseRiseCsv, RISE_COLUMNS, sha256Hex, validId, validWeek } from "../../../../lib/rise.js";
import { requireStaff, rpcFailure } from "../../../../lib/route-auth.js";
import { hasExactKeys, readJsonBody } from "../../../../lib/validation.js";

// Validate a file and show what it would change. Nothing is stored but the
// normalised rows that would change, for thirty minutes. The file is not kept.
export async function onRequestPost({ request, env }) {
  const auth = await requireStaff(request, env, "rise.import", { mutation: true });
  if (auth.response) return auth.response;
  const body = await readJsonBody(request, MAX_FILE_BYTES + 64 * 1024);
  if (!hasExactKeys(body, ["seasonId", "kind", "mode", "weeks", "csv"]) || !validId(body.seasonId) ||
      !Object.hasOwn(RISE_COLUMNS, body.kind) || !["patch", "replace"].includes(body.mode) ||
      !Array.isArray(body.weeks) || body.weeks.length > 60 || !body.weeks.every(validWeek) || typeof body.csv !== "string") {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const parsed = parseRiseCsv(body.csv, body.kind);
  if (parsed.errors) return jsonResponse({ error: "invalid_file", errors: parsed.errors }, 400);
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc("rise_preview_import", {
    p_season_id: body.seasonId, p_kind: body.kind, p_mode: body.mode,
    p_weeks: body.mode === "replace" ? body.weeks : null, p_file_sha256: await sha256Hex(body.csv), p_rows: parsed.rows,
  });
  if (error) return rpcFailure(error);
  return jsonResponse({ preview: data });
}
