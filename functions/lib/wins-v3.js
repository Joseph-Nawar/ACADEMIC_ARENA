import { displayDate } from "./campus-wins.js";
import { CATEGORY_OF } from "./win-catalog.js";
import { publicConfig } from "./character-v2.js";
import { userAuthClient } from "./provider.js";
import { jsonResponse } from "./response.js";
import { requireStudent, requireStaff, rpcFailure } from "./route-auth.js";
import { CHARACTER_BADGES, CHARACTER_FAMILIES, CHARACTER_IDS, CHARACTER_TONES } from "./validation.js";

export const TIERS = new Set(["champion", "podium", "elite"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

// Earning periods are identified by their stable id, never by the display label (two periods may share a label).
export function validPeriodId(value) { return typeof value === "string" && UUID.test(value); }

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

// Feed cursor: the last student item, the last celebration unit and the last staff recognition already delivered.
// The third lane is optional so a cursor issued before staff recognition existed is still valid.
export function encodeFeedCursor(student, celebration, staff = null) {
  const lane = (item) => (item ? { t: new Date(item.time).toISOString(), i: item.id } : null);
  const raw = JSON.stringify({ s: lane(student), c: lane(celebration), ...(staff ? { r: lane(staff) } : {}) });
  return btoa(raw).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}
export function decodeFeedCursor(value) {
  const empty = { student: { time: null, id: null }, celebration: { time: null, id: null }, staff: { time: null, id: null } };
  if (value === null || value === undefined || value === "") return empty;
  if (typeof value !== "string" || value.length > 600 || !/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  try {
    const parsed = JSON.parse(atob(value.replaceAll("-", "+").replaceAll("_", "/")));
    const lane = (entry) => {
      if (entry === null || entry === undefined) return { time: null, id: null };
      const time = new Date(entry?.t);
      if (Number.isNaN(time.getTime()) || !UUID.test(String(entry.i))) return undefined;
      return { time: time.toISOString(), id: entry.i };
    };
    if (parsed.s === undefined || parsed.c === undefined) return null;
    const student = lane(parsed.s);
    const celebration = lane(parsed.c);
    const staff = lane(parsed.r);
    return student && celebration && staff ? { student, celebration, staff } : null;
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
  const kind = row.source_kind === "system" ? "system" : row.source_kind === "staff" ? "staff" : "student";
  const system = kind === "system";
  const text = (value, max) => (typeof value === "string" && value.length > 0 ? value.slice(0, max) : null);
  const description = kind === "system" ? null : text(row.description, 140);
  const prompt = kind === "student" ? text(row.prompt_text, 110) : null;
  return {
    id: row.post_id,
    author: row.public_author_name,
    ...postCharacter(row),
    type: row.template_key,
    source: kind,
    ...(kind === "staff" ? { category: "recognition" } : kind === "student" && CATEGORY_OF[row.template_key] ? { category: CATEGORY_OF[row.template_key] } : {}),
    ...(description ? { description } : {}),
    ...(prompt ? { prompt } : {}),
    ...(system && TIERS.has(row.tier) ? { tier: row.tier } : {}),
    ...(system && row.period_label ? { period: String(row.period_label).slice(0, 40) } : {}),
    ...(system && row.period_id ? { periodId: row.period_id } : {}),
    created: displayDate(row.published_at),
    createdAt: new Date(row.published_at).toISOString(),
    counts: [row.heart_count, row.clap_count, row.fire_count],
  };
}

export function mapItem(row) {
  if (row.kind === "digest") {
    const faces = Array.isArray(row.digest_faces) ? row.digest_faces.slice(0, 3).map(postCharacter) : [];
    return { kind: "digest", period: String(row.period_label).slice(0, 40), periodId: row.period_id, count: row.digest_count, champions: row.digest_champions,
      faces, createdAt: new Date(row.published_at).toISOString() };
  }
  return { kind: "post", post: mapPost(row) };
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
