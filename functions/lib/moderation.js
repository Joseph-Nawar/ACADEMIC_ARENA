import { displayDate } from "./campus-wins.js";
import { userAuthClient } from "./provider.js";
import { jsonResponse } from "./response.js";
import { requireStaff, rpcFailure } from "./route-auth.js";

export async function listModeration(request, env, status) {
  const auth = await requireStaff(request, env, "campus_wins.moderate", { mutation: false });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken)
    .rpc("list_campus_win_moderation", { p_status: status });
  if (error || !Array.isArray(data)) return rpcFailure(error);
  return jsonResponse({
    posts: data.map((item) => ({
      id: item.id,
      author: item.author_name,
      avatar: item.avatar_key,
      style: item.avatar_family,
      type: item.template_key,
      status: item.status,
      created: displayDate(item.created_at),
      moderated: item.moderated_at ? displayDate(item.moderated_at) : null,
      source: item.source_kind === "system" ? "system" : item.source_kind === "staff" ? "staff" : "student",
      ...(item.category_key ? { category: String(item.category_key).slice(0, 24) } : {}),
      ...(typeof item.description === "string" && item.description ? { description: item.description.slice(0, 140) } : {}),
      ...(typeof item.prompt_text === "string" && item.prompt_text ? { prompt: item.prompt_text.slice(0, 110) } : {}),
      ...(typeof item.reason_code === "string" && item.reason_code ? { reason: item.reason_code.slice(0, 24) } : {}),
      createdAt: item.created_at ? new Date(item.created_at).toISOString() : null,
      ...(item.source_kind === "system" && item.tier ? { tier: item.tier, period: String(item.period || "").slice(0, 40) } : {}),
      counts: [0, 0, 0],
    })),
  });
}
