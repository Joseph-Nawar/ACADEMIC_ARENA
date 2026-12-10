import assert from "node:assert/strict";
import test from "node:test";
import { decodeCursor, decodeFeedCursor, encodeCursor, encodeFeedCursor, mapItem, mapPost, validPeriodId } from "../../functions/lib/wins-v3.js";

const id = "00000000-0000-4000-8000-000000000001";
const id2 = "00000000-0000-4000-8000-000000000002";

test("cursors round-trip and reject anything malformed", () => {
  const cursor = encodeCursor("2026-12-09T10:00:00Z", id);
  assert.deepEqual(decodeCursor(cursor), { time: "2026-12-09T10:00:00.000Z", id });
  assert.deepEqual(decodeCursor(null), { time: null, id: null });
  for (const bad of ["!!", "a".repeat(300), btoa("{}"), btoa(JSON.stringify({ t: "nope", i: id })), btoa(JSON.stringify({ t: "2026-12-09T10:00:00Z", i: "x" }))]) {
    assert.equal(decodeCursor(bad), null);
  }
});

test("the three-lane feed cursor round-trips, allows an untouched lane and rejects tampering", () => {
  const both = encodeFeedCursor({ time: "2026-12-09T10:00:00Z", id }, { time: "2026-12-08T10:00:00Z", id: id2 });
  assert.deepEqual(decodeFeedCursor(both), {
    student: { time: "2026-12-09T10:00:00.000Z", id }, celebration: { time: "2026-12-08T10:00:00.000Z", id: id2 }, staff: { time: null, id: null } });
  const three = encodeFeedCursor(null, null, { time: "2026-12-07T10:00:00Z", id: id2 });
  assert.deepEqual(decodeFeedCursor(three).staff, { time: "2026-12-07T10:00:00.000Z", id: id2 });
  assert.equal(decodeFeedCursor(btoa(JSON.stringify({ s: null, c: null, r: { t: "x", i: id } }))), null);
  const one = encodeFeedCursor(null, { time: "2026-12-08T10:00:00Z", id: id2 });
  assert.deepEqual(decodeFeedCursor(one).student, { time: null, id: null });
  assert.deepEqual(decodeFeedCursor(undefined).celebration, { time: null, id: null });
  for (const bad of ["!!", "a".repeat(500), btoa("{}"), btoa(JSON.stringify({ s: { t: "x", i: id }, c: null })), btoa(JSON.stringify({ s: null, c: { t: "2026-12-09T10:00:00Z", i: "no" } }))]) {
    assert.equal(decodeFeedCursor(bad), null);
  }
});

const row = { post_id: "p", source_kind: "system", template_key: "rank_champion", tier: "champion", period_label: "Week 7", period_id: id, public_author_name: "Fictional A",
  published_at: "2026-12-09T10:00:00Z", heart_count: 1, clap_count: 2, fire_count: 3, avatar_key: "omar", avatar_family: "cartoon3d", avatar_tone: "mint", avatar_badge: "★" };

test("a celebration carries the consented look the database returned, a bounded period and an allowlisted tier", () => {
  const mapped = mapPost(row);
  assert.equal(mapped.source, "system");
  assert.equal(mapped.tier, "champion");
  assert.equal(mapped.avatar, "omar");
  assert.equal(mapped.periodId, id);
  assert.equal(mapPost({ ...row, tier: "<script>" }).tier, undefined);
});

test("a celebration with no consented look is neutral and an invalid look is dropped", () => {
  const neutral = mapPost({ ...row, avatar_key: null, avatar_family: null, avatar_tone: null, avatar_badge: null });
  assert.equal(neutral.avatar, undefined);
  assert.equal(neutral.v2, undefined);
  assert.equal(mapPost({ ...row, avatar_key: "<img>" }).avatar, undefined);
});

test("digests identify their period by id and keep at most three faces", () => {
  const faces = Array.from({ length: 5 }, () => ({ avatar_key: "omar", avatar_family: "cartoon3d", avatar_tone: "mint", avatar_badge: "★" }));
  const item = mapItem({ kind: "digest", period_label: "Week 7", period_id: id, digest_count: 9, digest_champions: 2, digest_faces: faces, published_at: row.published_at });
  assert.equal(item.kind, "digest");
  assert.equal(item.periodId, id);
  assert.equal(item.faces.length, 3);
});

test("period filters are stable ids, not display labels", () => {
  assert.equal(validPeriodId(id), true);
  assert.equal(validPeriodId("Week 7"), false);
  assert.equal(validPeriodId("<b>x</b>"), false);
});
