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

`GET /api/public/campus-wins?category=all|academic|consistency|community&source=all|students|celebrations&period=<period id>&cursor=<opaque>`
```
{ "items": [ {"kind":"post","post":Post} | {"kind":"digest", ...Digest} ], "next": "<opaque>" | null }
```
`Post` = `{ id, author, v2? | avatar?,style?,tone?,badge? (neutral figure = none of these), type, source: "student"|"system",
tier?: "champion"|"podium"|"elite" (system only), period?: "Week 5", periodId?: uuid (system only), created: "5 Dec 2026", createdAt: ISO, counts: [heart, clap, fire] }`.
The character fields follow the **same consent contract for student wins and celebrations** (`public_character`, Campus Wins surface): the student's
*current* look when they allow it on Campus Wins and the account is active, otherwise none (neutral figure). Nothing is snapshotted, so a changed
look or a withdrawn character consent shows at once. Recognition consent (`autoCelebrate`) and character visibility are independent switches.
`type` is a template key: `top3|workshop|project|helped` (student) or `rank_champion|rank_podium|rank_elite` (system).
`Digest` = `{ period, periodId, count, champions, faces: [ {v2?|avatar..} ≤3 ], createdAt }` — one per earning period (identified by its stable id, so two periods with
the same label stay separate) in the All feed when the period has more visible celebrations than the configured threshold. It links to
`source=celebrations&period=<periodId>`, which lists every celebration of that period individually.
**Ordering and pagination.** Two lanes with independent keyset cursors — student wins and celebration units, each newest first — merged 2 : 1
(two student wins, then one celebration unit, repeating; an exhausted lane lets the other continue), so automatic celebrations can never bury a
manual post across a page boundary. The opaque `cursor` carries the last item delivered from each lane. No reaction counts are used.
Cost is bounded by the page: candidates are read from recorded state in index order and each is validated against the authoritative read
contract, stopping when the page is full.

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
`count` for `reactions.received` is computed at read time: the number of *currently eligible* unique classmates who reacted since the group started
(removed reactions, suspended accounts, the student's own reactions and hidden/withdrawn posts are not counted; switching or re-adding a reaction never
adds one; a classmate who already counted in an earlier group cannot start a new one). A notification is `available` only while its subject is still
supported by current evidence (revoked, downgraded-to-unsupported or suspended = unavailable on the very next read, with no tier claimed).

`POST /api/me/notifications/read` `{ ids: [uuid ≤100] }` or `{ all: true }` → `{ unread }`.
`POST /api/me/notifications/<uuid>/claim` → `{ claimed: boolean }`: the one session that may show a pop-up. A 2-minute lease; a second device or tab
gets `claimed: false`; if the claiming tab dies the lease expires and the pop-up is offered again. Claim **before** drawing.
`POST /api/me/notifications/<uuid>/celebrated` → `{ ok: true }` (called once it is on screen; final across devices — a shown pop-up is never offered again).
`POST /api/me/wins-seen` `{ seenAt: ISO }` → `{ ok: true }`.
`GET|PUT /api/me/notification-settings` `{ achievements, moderation, reactions, popups }` (all boolean, exact keys).
`GET /api/me/recognition` → `{ autoCelebrate: boolean, canRestore: number, items: [ { tier, period, state: "public"|"private"|"withdrawn"|"awaiting_consent"|"earlier", postId?: uuid, earnedAt: ISO } ] }`
(`private` = consent off or not published; `withdrawn` = quietly updated after a results correction; `earlier` = earned before consent, restorable).
`PUT /api/me/recognition` `{ autoCelebrate: boolean }` → `{ autoCelebrate, canRestore }`.
`POST /api/me/recognition/restore` → `{ restored: number }`.
`POST /api/me/celebrations/<notificationUuid>/accept` → `{ autoCelebrate: true, posted: boolean }`; `.../decline` → `{ ok: true }`.
Accept refuses (`404`, same as unknown) an invitation that is expired, withdrawn, declined, not the caller's, or whose achievement is no longer
supported/eligible; it is idempotent and takes the same per-student lock as consent and restore. Accepting turns automatic celebrations on with a *new*
consent period and publishes that one achievement. Declining is idempotent; an accepted invitation cannot be declined.
**Consent lifecycle (decision D2).** Turning automatic celebrations *off* withdraws every public celebration at once. Turning them *on again*, or
accepting an old invitation, never brings earlier withdrawn celebrations back; only the explicit `restore` does, and only for achievements that are
still valid, eligible and unmoderated. Achievements earned after the new consent are celebrated automatically.
**Disabled features** answer inertly (empty lists, `unread: 0`, no writes, `404` for actions) — except that *withdrawing* recognition consent keeps working
while the feature is off, so a student can never be stuck public.

## Staff (AAL2, existing Staff Desk session)

`POST /api/staff/rewards/process` response gains `recognition: "synced" | "deferred" | "off"` (`synced` only when the pass completed with no failed or stalled unit).
`GET /api/staff/recognition/health` (admin) →
`{ flags: {recognitionIntake, autoCelebrations, notifications}, cutoff: ISO|null, lastSuccessAt: ISO|null, stale: boolean,
  pending, retrying, stalled, reconcileSuggested, failures: [ { ref, period, step, sqlstate, attempts, state } ] }` (counts and opaque refs; no names).
`GET /api/staff/recognition/preview?periodKey=` (admin) → `{ period, label, entitled: {champion, podium, elite}, historical: boolean, wouldPublish: number }` (counts only).
`POST /api/staff/recognition/sync` (admin) → `{ result: { busy, examined, recorded, failed, stalled } }`.
`POST /api/staff/recognition/retry` `{ ref }` and `POST /api/staff/recognition/reconcile` `{ periodKey }` (admin) → `{ ok: true }`.
`GET /api/staff/engagement?weeks=<1..12>` (admin; `404` while `engagement_metrics` is off, also for direct database access) →
```
{ weeks: [ { week: "2026-12-07" (Monday, institution timezone),
  visitors: { weekly, studentDays, homePreview, homeToFeed, notificationOpen },
  authors: { distinct, studentPosts, repeatWithin4Weeks },
  celebrations: { published },
  reactions: { historicalReactors, currentReactors, postsPublished, postsWithReaction, medianFirstReactionHours|null },
  moderation: { medianTurnaroundHours|null }, optOuts } ] }
```
Counts of 1–4 are `"<5"`; medians need at least five observations. `weekly` = distinct students that week (never summed from days); `studentDays` = distinct
(student, day); `repeatWithin4Weeks` = this week's authors who also submitted in one of the three preceding weeks; `historicalReactors` = students whose
first-ever reaction on some post fell in the week (never shrinks); `currentReactors` = students holding a reaction made that week (current state).
Not measured (not claimed): sessions, time on page, per-student paths, notification delivery.
Moderation lists (`/api/staff/campus-wins/pending|history`) items gain `source` and, for celebrations, `tier` and `period`.
Moderators can hide or remove a celebration (`hidden`/`removed`) but never approve one.
