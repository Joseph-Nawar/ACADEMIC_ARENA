# Campus Wins Release 2 — browser/BFF contract

Single source for the UI work. Student text is plain text everywhere (never `innerHTML`, never links, Markdown or HTML);
all rendering of descriptions/context/prompt uses `textContent`. No new floating UI or pop-ups. Character Studio and the
shared character renderer are untouched. All features are behind flags; with every flag off the app is exactly Phase 1.

## Flags (browser: `api.public.getCampusWinsFeatures()`)

`composerV2`, `staffRecognition` join the Phase 1 flags. Composer V2 off ⇒ the existing template-only composer.
Staff recognition off ⇒ no invitations UI (accepted ones can still be removed from Mine).

## Assets

- `assets/win-text.js` → `AcademicArenaWinText.{MAX_LENGTH, normalizeText, checkText}`; `checkText(v)` → `{ok, text}` or `{ok:false, reason}`; reasons: `too_long|characters|markup|formula|private|link`.
- `assets/win-catalog.js` → `AcademicArenaWinCatalog`: `categories[]` (key,label,icon,tone,hint), `templates{key→{title,label,icon,category,tone,source?,legacy?}}`, `studentKeys/staffKeys/systemKeys`, `guided(category)`, `categoryOf`, `category(key)`, `isStudentTemplate/isStaffTemplate/isSystemTemplate`.
- `assets/composer-v2.js` (student UI owner) and `assets/staff-wins.js` (Staff Desk owner): script tags and build allowlist already exist; replace the placeholders.

## `api.public`

- `getFeed({category, source, period, cursor})` — `source`: `all|students|celebrations|staff`; `category`: `all` or one of the nine categories (`academic, projects, certifications, progress, competitions, career, helping, campus, other`) or legacy `consistency|community`. Items: `{kind:"post", post}` / digest. A post (the BFF sends only `id, author, type, source, description?, prompt?, created, createdAt, counts` plus the character fields; the browser sanitizer derives `category`/`topic` from `type` using the catalogue) has `{id, author, type, category, topic?, created, createdAt?, counts, source:"student"|"system"|"staff", description?, prompt?, avatar/style|v2, myReaction?}`. For the four Phase 1 templates `category` keeps the Phase 1 value and `topic` carries the Release 2 category; use `post.topic || post.category` for artwork/tone/labels.
- `getWeeklyPrompt()` → `{prompt: {key,text,templateKey,category,weekStart,weekEnd} | null}`.
- `trackEngagement(event, source)` — events add `prompt_view`; sources add `staff`.

## `api.student`

- `submitAchievement({type, description?, promptKey?})` → `{state:"pending", id}`. Errors (`ArenaDataError.code`): `daily_limit`, `weekly_cap`, `submission_pending`, `public_name_required`, `invalid_description` (`details[0].message` is the reason code), `invalid_achievement`, `not_found` (composer off), `unauthorized`, `unavailable`, `request_failed`.
- `getContributionStatus()` → `{enabled:false}` or `{enabled:true, daily:{limit,used}, weekly:{limit,used}, pending, nextAvailableAt|null}`.
- `getMySubmissions()` → `[{id,type,status,created,description?,feedback?}]`; `feedback` ∈ `not_a_fit, unclear, duplicate, other, private_info, link_or_contact, inappropriate, description_removed`.
- `listMyRecognitions()` → `[{id,type,state:"invited"|"accepted",createdAt,expiresAt,context?,postId?}]`; `acceptRecognition(id)`, `declineRecognition(id)`, `revokeRecognition(id)`.
- Notifications gain kind `recognition.invited` with `recognitionId`; link is `/?page=wins&mine=1`.

## `api.staff` (moderator/admin, AAL2; production only — demo throws `unauthorized` or returns empty)

- Moderation: `listPendingCampusWins()`, `listCampusWinHistory(status)` → `{posts:[…]}` with `status, description?, prompt?, reason?, createdAt, category/topic, source (student|system|staff)`. `moderateCampusWin(id, decision, {reason?, clearDescription?})` — `reason` only with `rejected` (`not_a_fit, unclear, duplicate, other, private_info, link_or_contact, inappropriate`); `clearDescription:true` only with `approved` ("approve without the description"). `moderationSummary()` → `{pending, oldestPendingAt, decided7d, medianTurnaroundHours|null}`. Admin: `getContributionLimits()`, `setContributionLimits({daily,weekly})` (daily 1–10, weekly ≥ daily and ≤ 30).
- Recognition (`campus_wins.recognize`): `searchRecognitionStudents(q)` (≥3 chars, by approved public name only) → `[{id,name}]`; `createRecognition({studentId,type,context?,requestKey})` (fresh `crypto.randomUUID()` per confirmation; reuse it on retry); `listRecognitions()` → `[{id,recipient,type,status:"invited"|"published"|"withdrawn"|"closed",createdAt,expiresAt,mine,context?}]` ("closed" hides declines on purpose); `withdrawRecognition(id)`. Errors: `duplicate_recognition`, `too_many_open`, `not_found`, `invalid_description`.
- Prompts: `promptSchedule()` → `{schedule:[{week,key|null,text|null,origin}], bank:[{key,text,type,active}]}`, `schedulePrompt(week,key)`, `clearPrompt(week)`; admin: `teachingTerms()`, `saveTeachingTerm({label,start,end})`, `removeTeachingTerm(id)`. Weeks are Mondays in the institution timezone.
- `engagement(weeks)` rows keep `students/posts/reacted/medians` and add `release2:{repeatAuthors8w, categories, promptViewers, promptAuthors, promptConverted, promptConversionPct, recognitionsIssued, recognitionsAccepted, reactionCoveragePct}`; cells are numbers or `"<5"`.

## Defaults selected

One manual win per local day, five per week, one pending at a time (all student submissions count in any status; staff and
automatic posts never count). Descriptions ≤ 140 characters. 30-day invitation expiry, ≤ 3 open invitations per student.

## Demo mode

`assets/demo/campus-wins-v2.json` → `r2` holds a fictional prompt, six student wins with descriptions, two staff posts and two
invitations; demo state persists in localStorage (`arena-v1-demo-pending`, `arena-v1-demo-recognitions`). Demo limits mirror production.
