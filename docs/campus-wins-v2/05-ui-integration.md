# 5. UI integration plan

Keep the existing look: ink outlines, paper backgrounds, gold/coral/mint tones,
stacked uppercase hero titles, sticker tiles (`.win-sticker[data-theme]`), the
illustrated podium and 3D characters drawn by the shared renderer. There will
be no new design system, no dashboard cards and no social-media chrome.

## 1. Integration points

| Feature | Where (current anchor) | Approach |
|---|---|---|
| **Home Campus Wins preview** | `index.html` `.wins-sneak` at the end of `#page-leaderboard` | Replace the static promo (same box, same kicker "✦ CAMPUS WINS") with a strip of the 3 newest eligible posts (`renderWinCard(post, {compact:true})`) plus the existing `#see-wins` button. With `home_wins_preview` off or an empty feed, the current promo stays exactly as it is |
| **New-content indicator** | `.nav-link[data-page="wins"]` in the rail; kicker of the preview | A small gold dot plus visually hidden "new" text when `latestWinAt > winsSeenAt` (server cursor for students, `localStorage` `arena-wins-seen` for anonymous). Cleared when `#page-wins` is shown (`POST /api/me/feed-seen`). Never a number |
| **Direct reactions from home** | compact card | Reuse the reaction button block from `renderWinCard`; extract it to `renderReactions(post)`; after a reaction update only that card (no full `loadWins()` reload) |
| **Share-win shortcut** | preview footer | "+ SHARE A WIN" (existing `#open-composer` logic `openComposer()`), shown only with `data-requires-student` |
| **Full feed** | `#page-wins`, `loadWins()` | Add a "Load more" button (keyset `next`), a source filter (All / Student wins / Celebrations) in `.wins-toolbar` next to the category filters, and a single-post view for `/?win=<id>` (scroll + highlight, or a "no longer available" notice) |
| **Celebration cards** | `renderWinCard` | `source:"system"` uses a larger sticker variant: tier artwork (crown for Champion, medal for Podium, pin for Elite; reuse the existing podium SVG crown and reward item thumbnails via `renderer.render(..., {context:"portrait"})`), copy like "PODIUM FINISH · WEEK 5". The author's look shows only with consent (unchanged rule); otherwise the neutral figure. A "Celebration" chip distinguishes it from student-written wins |
| **Notification bell + unread count** | `.topbar-actions`, before `#account-entry` | `<button id="notif-entry" aria-haspopup="dialog" aria-label="Notifications, 2 unread">` with a bell glyph in the brand ink style; badge shows 1–9, then "9+". Students only (`data-requires-student`) and `notifications` flag |
| **Notification inbox** | new non-modal panel anchored to the bell (desktop), full-height sheet (mobile ≤ 900 px) | List grouped items ("3 classmates cheered your win"), each with a single safe destination; "Mark all read". Pagination by "Show older". Empty state uses the neutral trophy illustration |
| **Small status toasts** | new `assets/notifications.js` `toast(message, {tone})` | One shared `role="status"` region (`#arena-toast`) replacing ad-hoc ones over time (`#v2-toast` stays until migrated). Auto-hide 5 s, paused on hover/focus, never for errors that need action |
| **Personal achievement celebration** | reuse the B3 `#v2-celebrate` card pattern (bottom-right, non-blocking, no backdrop) | Generalized into `showCelebration({tier, period})`. Shown once per achievement (`celebrated_at` server-side), only on load/refocus, never during studio editing (`#v2-dirty` visible), an open dialog (`.dialog-backdrop:not([hidden])`) or focus in a form field. Deferred, not dropped. Confetti only without reduced motion. Buttons: "See my celebration" / "Close" |
| **Redesigned composer (R2)** | `#composer-backdrop` | Step 1: category chips; 2: template cards (with weekly prompt highlighted); 3: optional short description with live counter and live preview card; 4: review & submit. Same dialog shell and focus handling |
| **Staff recognition (R2)** | Staff Desk, new panel next to moderation in `assets/staff.js` | Pick student by approved public name (server search, min 3 chars), choose template, preview, publish (staff posts skip the queue but are audited) |
| **Weekly prompts (R2)** | top of `#page-wins` and composer step 2 | A single sticker banner "THIS WEEK: Helped a classmate debug?" curated by staff from a list; no countdowns |
| **Feed filters (R2)** | `.wins-filters` | Extend existing buttons; add source filter; filters encoded in `?page=wins&filter=` |
| **Peer invitations (R3)** | notification inbox + My Wins | Accept/decline in the notification item (two equal buttons); nominator never sees a decline |
| **Mine view (1B) → My Wins timeline (R3)** | a "Mine" toggle on `#page-wins` (`?page=wins&mine=1`); not in `#page-avatar` (studio frozen; D8) | 1B: own celebrations with visibility state, the automatic-celebration switch, notification preferences. R3 grows it into the full timeline: vertical timeline of own achievements, celebrations (with visibility state: Public / Private / Withdrawn), submissions and recognitions |
| **Staff engagement analytics (R3/4)** | Staff Desk panel (admin) | Aggregates only, weekly table + small bar chart in brand colours; minimum cell size 5 (smaller counts show "<5") |

URL routing: add a minimal query router in `assets/app.js` (`?page=wins`,
`?win=<uuid>`), read on start and on `popstate`, written with
`history.replaceState`. Values are validated against allowlists; unknown
values fall back to home. There are no hash fragments and no path routes, so the
Pages SPA fallback and the `/api` 404 middleware are unchanged.

## 2. Ordinary vs major activity
| Activity | Surface |
|---|---|
| New posts by others | dot on nav + home preview only |
| Reactions to my post | grouped notification (bell count), no toast |
| Submission approved/rejected | notification; small toast if the student is on the page when it is detected |
| Achievement earned / upgraded | notification + one-time celebration card |
| Celebration published | merged into the achievement notification (no second item) |

## 3. Accessibility
- All new controls are `<button>`s with visible focus (existing focus style),
  touch targets ≥ 44 px on mobile.
- Bell `aria-label` includes the unread count; count changes announced
  politely at most once per poll, and only when it increases.
- The inbox panel is a labelled region: `Escape` closes it, focus returns to
  the bell, and arrow keys are not required (it is a plain list of buttons/links).
- The celebration card is non-modal, `role="status"` announcement plus
  focusable buttons; it does not steal focus when the user is typing
  (focus moves only if the page was idle).
- Reactions keep `aria-pressed`; labels name the post ("Cheer for Sara's
  podium finish") instead of the current generic label.
- Reduced motion: no confetti, no slide-in; instant show/hide.
- Colour is never the only signal (dot + hidden text, chip text).
- Mobile: preview becomes a horizontal scroll-snap row with visible
  next/previous buttons; inbox is a full-height sheet; celebration card spans
  the bottom (existing `@media (max-width:900px)` rule).

## 4. Frontend constraints
- Vanilla JS modules loaded like `staff.js`/`studio-v2.js`; add new files to
  the build's asset list and content-hash versioning (V1.6 build).
- `textContent` only for every server string; SVG only from the shared renderer.
- Feature flags read from `/api/public/features`; hidden features have no DOM
  side effects.
- Demo mode: fictional posts/notifications only, labelled as demo, as today.
