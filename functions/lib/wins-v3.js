import { displayDate } from "./campus-wins.js";
import { publicConfig } from "./character-v2.js";
import { userAuthClient } from "./provider.js";
import { jsonResponse } from "./response.js";
import { requireStudent, requireStaff, rpcFailure } from "./route-auth.js";
import { CHARACTER_BADGES, CHARACTER_FAMILIES, CHARACTER_IDS, CHARACTER_TONES } from "./validation.js";

export const TIERS = new Set(["champion", "podium", "elite"]);
const PERIOD_PATTERN = /^[A-Za-z0-9 .,:()\/&-]{1,40}$/u;

export function validPeriodLabel(value) { return typeof value === "string" && PERIOD_PATTERN.test(value); }

// Opaque keyset cursor: base64url of {t: ISO, i: uuid}. Anything malformed is rejected, never trusted.
export function encodeCursor(time, id) {
  const raw = JSON.stringify({ t: new Date(time).toISOString(), i: id });
  return btoa(raw).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}
export function decodeCursor(value) {
  if (value === null || value === undefined || value === "") return { time: null, id: null };
  if (typeof value !== "string" || value.length > 200 || !/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  try {
    const parsed = JSON.parse(atob(value.replaceAll("-", "+").replaceAll("_", "/")));
    const time = new Date(parsed.t);
    if (Number.isNaN(time.getTime()) || !/^[0-9a-f-]{36}$/u.test(String(parsed.i))) return null;
    return { time: time.toISOString(), id: parsed.i };
  } catch { return null; }
}

// Neutral figure unless the database returned a consented look (Issue #25 contract).
export function postCharacter(post) {
  const v2 = post.character_v2 ? publicConfig(post.character_v2) : null;
  if (v2) return { v2 };
  if (CHARACTER_IDS.has(post.avatar_key) && CHARACTER_FAMILIES.has(post.avatar_family) &&
      CHARACTER_TONES.has(post.avatar_tone) && CHARACTER_BADGES.has(post.avatar_badge)) {
    return { avatar: post.avatar_key, style: post.avatar_family, tone: post.avatar_tone, badge: post.avatar_badge };
  }
  return {};
}

export function mapPost(row) {
  const system = row.source_kind === "system";
  return {
    id: row.post_id,
    author: row.public_author_name,
    ...(system ? {} : postCharacter(row)),
    type: row.template_key,
    source: system ? "system" : "student",
    ...(system && TIERS.has(row.tier) ? { tier: row.tier } : {}),
    ...(system && row.period_label ? { period: String(row.period_label).slice(0, 40) } : {}),
    created: displayDate(row.published_at),
    createdAt: new Date(row.published_at).toISOString(),
    counts: [row.heart_count, row.clap_count, row.fire_count],
  };
}

export function mapItem(row) {
  if (row.kind === "digest") {
    const faces = Array.isArray(row.digest_faces) ? row.digest_faces.slice(0, 3).map(postCharacter) : [];
    return { kind: "digest", period: String(row.period_label).slice(0, 40), count: row.digest_count, champions: row.digest_champions,
      faces, createdAt: new Date(row.published_at).toISOString() };
  }
  return { kind: "post", post: mapPost(row) };
}

// Deterministic balance inside one page: never more than `max` celebrations in a row while other items remain.
export function interleave(items, max = 1) {
  const isSystem = (item) => item.kind === "digest" || item.post?.source === "system";
  const out = [];
  const held = [];
  let run = 0;
  for (const item of items) {
    if (isSystem(item) && run >= max) { held.push(item); continue; }
    out.push(item);
    run = isSystem(item) ? run + 1 : 0;
    if (!isSystem(item) && held.length) { out.push(held.shift()); run = 1; }
  }
  return [...out, ...held];
}

// A student-session RPC with a typed mapper. Used by all the small /api/me routes.
export async function studentRpc(request, env, { mutation, rpc, args = {}, map }) {
  const auth = await requireStudent(request, env, { mutation });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc(rpc, args);
  if (error) return rpcFailure(error);
  return jsonResponse(map(data));
}

export async function staffRpc(request, env, { permission = "rewards.process", mutation, rpc, args = {}, map }) {
  const auth = await requireStaff(request, env, permission, { mutation });
  if (auth.response) return auth.response;
  const { data, error } = await userAuthClient(env, auth.session.providerAccessToken).rpc(rpc, args);
  if (error) return rpcFailure(error);
  return jsonResponse(map(data));
}

export const first = (data) => (Array.isArray(data) ? data[0] : data);
export const iso = (value) => (value ? new Date(value).toISOString() : null);
export const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
