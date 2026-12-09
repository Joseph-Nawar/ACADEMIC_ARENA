# 12. Phase 1 browser API contract (BFF JSON)

Authoritative for the Phase 1 frontend and the Pages Functions. All responses are `no-store` JSON.
Errors are `{ "error": "<code>" }` with the codes of `functions/lib/route-auth.js`
(`unauthorized` 401, `forbidden` 403, `not_found` 404, `request_rejected` 403 for CSRF, `invalid_request` 400,
`unavailable` 503). Students use the same-origin session cookie; mutations need the CSRF header exactly as today.
Hidden or disabled features answer as if absent (empty lists, `404`), never with an explanation.

## Public (no sign-in)

`GET /api/public/features` adds
`campusWins: { notifications, achievementNotifications, autoCelebrations, celebrationPopups, homeWinsPreview, engagementMetrics }`
(effective booleans; all `false` on any failure).

`GET /api/public/campus-wins?category=all|academic|consistency|community&source=all|students|celebrations&period=<label>&cursor=<opaque>`
```
{ "items": [ {"kind":"post","post":Post} | {"kind":"digest", ...Digest} ], "next": "<opaque>" | null }
```
`Post` = `{ id, author, v2? | avatar?,style?,tone?,badge? (neutral figure = none of these), type, source: "student"|"system",
tier?: "champion"|"podium"|"elite" (system only), period?: "Week 5" (system only), created: "5 Dec 2026", createdAt: ISO, counts: [heart, clap, fire] }`.
`type` is a template key: `top3|workshop|project|helped` (student) or `rank_champion|rank_podium|rank_elite` (system).
`Digest` = `{ period, count, champions, faces: [ {v2?|avatar..} ≤3 ], createdAt }` — shown in the All feed when a period has more than two visible celebrations.
It links to `source=celebrations&period=<label>`. Ordering is chronological with the deterministic interleave of 02 §8; never by reactions.

`GET /api/public/campus-wins/<uuid>` → `{ "post": Post }` or `404 {error:"not_found"}` (identical for every hidden reason).
`GET /api/public/campus-wins/latest` → `{ "latestAt": ISO | null }`.
`GET /api/public/campus-wins/home` → `{ "items": [≤3 of the same item shape] }` (empty when `homeWinsPreview` is off).
`POST /api/public/engagement` `{ event: "wins_view"|"home_preview_view"|"home_to_feed"|"notification_open", source?: "student"|"system" }` → `204` always. Fire and forget.

## Student (signed in, role student)

Existing and unchanged: `GET|POST /api/me/achievements` (own submissions / submit), `GET /api/me/campus-win-reactions`,
`POST /api/public/campus-wins/<uuid>/reaction` (a reaction on a hidden/withdrawn post is `404`).

`GET /api/me/notifications/summary` →
`{ enabled: boolean, unread: number, latestWinAt: ISO|null, winsSeenAt: ISO|null, celebration: { id, tier, period } | null, popups: boolean }`
(`celebration` = the oldest personal achievement not yet shown as a pop-up; `popups` = both the server flag and the student's own switch).

`GET /api/me/notifications?limit=<1..30>&cursor=<opaque>` →
```
{ "items": [ { id, kind: "achievement.earned"|"submission.approved"|"submission.rejected"|"reactions.received",
  category, count, createdAt: ISO, read: boolean, available: boolean,
  tier?, period?, invitation?: "open"|"accepted"|"declined", feedback?: "not_a_fit"|"unclear"|"duplicate"|"other",
  link?: "/?win=<uuid>" | "/?page=wins&mine=1" } ], "next": "<opaque>" | null }
```
`available: false` (post removed, withdrawn, revoked or no longer visible): show "no longer available", no `link`.
`count` is the number of unique classmates for `reactions.received`.

`POST /api/me/notifications/read` `{ ids: [uuid ≤100] }` or `{ all: true }` → `{ unread }`.
`POST /api/me/notifications/<uuid>/celebrated` → `{ ok: true }` (once; persists across devices).
`POST /api/me/wins-seen` `{ seenAt: ISO }` → `{ ok: true }`.
`GET|PUT /api/me/notification-settings` `{ achievements, moderation, reactions, popups }` (all boolean, exact keys).
`GET /api/me/recognition` → `{ autoCelebrate: boolean, canRestore: number, items: [ { tier, period, state: "public"|"private"|"withdrawn"|"awaiting_consent"|"earlier", postId?: uuid, earnedAt: ISO } ] }`
(`private` = consent off or not published; `withdrawn` = quietly updated after a results correction; `earlier` = earned before consent, restorable).
`PUT /api/me/recognition` `{ autoCelebrate: boolean }` → `{ autoCelebrate, canRestore }`.
`POST /api/me/recognition/restore` → `{ restored: number }`.
`POST /api/me/celebrations/<notificationUuid>/accept` → `{ autoCelebrate: true, posted: boolean }`; `.../decline` → `{ ok: true }`.

## Staff (AAL2, existing Staff Desk session)

`POST /api/staff/rewards/process` response gains `recognition: "synced" | "deferred"`.
`GET /api/staff/recognition/health` (admin) →
`{ flags: {recognitionIntake, autoCelebrations, notifications}, cutoff: ISO|null, lastSuccessAt: ISO|null, stale: boolean,
  pending, retrying, stalled, reconcileSuggested, failures: [ { ref, period, step, sqlstate, attempts, state } ] }` (counts and opaque refs; no names).
`GET /api/staff/recognition/preview?periodKey=` (admin) → `{ period, label, entitled: {champion, podium, elite}, historical: boolean, wouldPublish: number }` (counts only).
`POST /api/staff/recognition/sync` (admin) → `{ result: { busy, examined, recorded, failed, stalled } }`.
`POST /api/staff/recognition/retry` `{ ref }` and `POST /api/staff/recognition/reconcile` `{ periodKey }` (admin) → `{ ok: true }`.
`GET /api/staff/engagement?weeks=<1..12>` (admin) → `{ weeks: [ { week, students: {visitors, reactors, authors, repeatAuthors}, posts: {student, system}, reacted, medianFirstReactionHours|null, moderationMedianHours|null } ] }` (any cell under 5 is `"<5"`).
Moderation lists (`/api/staff/campus-wins/pending|history`) items gain `source` and, for celebrations, `tier` and `period`.
Moderators can hide or remove a celebration (`hidden`/`removed`) but never approve one.
