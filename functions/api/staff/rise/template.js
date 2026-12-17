import { jsonResponse } from "../../../lib/response.js";
import { templateCsv } from "../../../lib/rise.js";
import { requireStaff } from "../../../lib/route-auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireStaff(request, env, "rise.import", { mutation: false });
  if (auth.response) return auth.response;
  const kind = new URL(request.url).searchParams.get("kind") || "";
  const csv = templateCsv(kind);
  return csv ? jsonResponse({ filename: `rise-${kind}-v1.csv`, csv }) : jsonResponse({ error: "invalid_request" }, 400);
}
