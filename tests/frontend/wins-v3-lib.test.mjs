import assert from "node:assert/strict";
import test from "node:test";
import { decodeCursor, encodeCursor, interleave, mapItem, mapPost, validPeriodLabel } from "../../functions/lib/wins-v3.js";

const post = (id, source) => ({ kind: "post", post: { id, source } });

test("cursors round-trip and reject anything malformed", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const cursor = encodeCursor("2026-12-09T10:00:00Z", id);
  assert.deepEqual(decodeCursor(cursor), { time: "2026-12-09T10:00:00.000Z", id });
  assert.deepEqual(decodeCursor(null), { time: null, id: null });
  for (const bad of ["!!", "a".repeat(300), btoa("{}"), btoa(JSON.stringify({ t: "nope", i: id })), btoa(JSON.stringify({ t: "2026-12-09T10:00:00Z", i: "x" }))]) {
    assert.equal(decodeCursor(bad), null);
  }
});

test("interleave never puts two celebrations in a row while student posts remain, and keeps everything", () => {
  const input = [post(1, "system"), post(2, "system"), post(3, "system"), post(4, "student"), post(5, "student"), post(6, "student")];
  const out = interleave(input);
  assert.equal(out.length, input.length);
  assert.deepEqual(out.map((item) => item.post.id).sort(), [1, 2, 3, 4, 5, 6]);
  for (let i = 1; i < 5; i += 1) assert.ok(!(out[i].post.source === "system" && out[i - 1].post.source === "system"), `position ${i}`);
  assert.deepEqual(interleave(input).map((i) => i.post.id), out.map((i) => i.post.id), "deterministic");
  assert.deepEqual(interleave([post(1, "student")]).map((i) => i.post.id), [1]);
});

test("a celebration carries no look and only an allowlisted tier and a bounded period", () => {
  const row = { post_id: "p", source_kind: "system", template_key: "rank_champion", tier: "champion", period_label: "Week 7", public_author_name: "Fictional A",
    published_at: "2026-12-09T10:00:00Z", heart_count: 1, clap_count: 2, fire_count: 3, avatar_key: "omar", avatar_family: "cartoon3d", avatar_tone: "a", avatar_badge: "b" };
  const mapped = mapPost(row);
  assert.equal(mapped.source, "system");
  assert.equal(mapped.tier, "champion");
  assert.equal(mapped.avatar, undefined);
  assert.equal(mapPost({ ...row, tier: "<script>" }).tier, undefined);
  assert.equal(mapItem({ kind: "digest", period_label: "Week 7", digest_count: 3, digest_champions: 1, digest_faces: [], published_at: row.published_at }).kind, "digest");
  assert.equal(validPeriodLabel("Week 7"), true);
  assert.equal(validPeriodLabel("<b>x</b>"), false);
});
