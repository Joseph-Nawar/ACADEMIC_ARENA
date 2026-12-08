# Achievement reward policy (V1)

**Status: APPROVED by the owner on 2026-12-08, as implemented below:**

- Champion for 1st, Podium for the Top 3 and Elite for the Top 10;
- cumulative tier ownership;
- rewards are permanent, subject to audited corrections.

Approval is not activation. `cosmetic_rewards` stays **off** in production,
and no production reward has been granted. Turning it on is a separate,
explicit production step (`character-studio-v1-release.md` §4).

This document describes the policy exactly as implemented. Sources:

- migration `202611270001`: `rank_reward_rules`,
  `rank_reward_eligibility`, `cosmetic_entitlements`, `reward_events`;
- `assets/avatar-v2/catalog.js`;
- `docs/operations/rewards-runbook.md`.

This approval changes nothing technical.

## 1. Qualification

- **Results that count:** only the **live, published, level-only**
  leaderboard (Level 4, 5 and 6, top 10 each, 30 rows). Drafts, withdrawn
  versions and module boards never count.
- **Who counts:** only rows with a **staff-verified account link** to a
  **student** account. The following never qualify anyone:
  - an unlinked row;
  - a matching name;
  - a staff or admin account.
- **Position:** the published position within the student's level. There
  is no separate tie rule.
- **Earning period:** each publication week is one earning period, with
  the key `<academic year>:<label>` (for example `2026-27:week-5`).
- **Granting:** a staff action, not automatic. An AAL2 admin previews and
  then grants. Granting needs `cosmetic_rewards` on.

## 2. Tiers (per level, per period)

| Verified finish | Collections granted | Items in the collection |
|---|---|---|
| 1st | Elite + Podium + Champion | Champion: laurel, cape (with coat), gold shoes, Hall scene, trophy sticker |
| 2nd–3rd | Elite + Podium | Podium: Podium jacket, medal, Podium cap, Podium scene, sticker |
| 4th–10th | Elite | Elite: Elite cap, varsity jacket, Elite pin, Elite shoes, Spotlight scene, sticker |

Notes for V1:

- **Wearing:** an earned collection unlocks all of its items. A student can
  wear only what is drawn for their character. Every V1 character has a
  wearable Elite, Podium and Champion appearance (as complete looks, or the
  authored medal and pin).
- **Not drawn for any character:** some granted items are never drawn,
  for example the Podium cap and the shoes. The studio says "not drawn for
  this character yet".
- **Collections that cannot be earned:** Scholar and Seasonal (Arena Pass).
  Arena Pass stays frozen.

## 3. Ownership permanence

- **Earned rewards are permanent.** A lower rank in a later week never
  removes them.
- **Removal:** only by an explicit, audited revocation for that **same
  period** (see 5). Every grant and revocation is written to
  `app_private.reward_events`, which is append-only.
- **Suspended students** keep their rewards and still earn. Suspension only
  hides them from public pages.

## 4. Repeat achievements

- **One entitlement per student, collection and period.** Retrying,
  re-publishing or rolling back the same period never grants twice.
- **Earning the same tier in another week** records a second entitlement
  for that period, but unlocks nothing new: the collection is already
  owned.
- **Revocation:** ownership ends only when **no** unrevoked entitlement
  remains for that collection. Revoking one week therefore leaves a
  collection earned in another week in place.

## 5. Corrections to published standings

- **Corrected publication of the same week:**
  1. Publish it and approve **all** of its links.
  2. Preview with the **same** period key.
  3. Run **Reconcile**. It grants what the correction adds and revokes what
     it no longer supports (`result_corrected`).
  4. The admin types the exact revocation count to confirm.
- **Incomplete linking is refused.** Reconcile is refused if the correction
  has fewer verified links than an earlier version of the period.
- **A single wrong grant** (for example a mislinked account) is revoked by
  owner SQL. The reason is `link_corrected` or `granted_in_error`.
- **Effect on the student:** a revoked item that is being worn falls back to
  a free item, and an open studio cannot save the stale look.

## 6. Eligibility and display consent (separate)

- **Earning ignores consent.** A student who keeps their character private
  still earns.
- **Public display needs consent.**
  - **Leaderboard:** a reward look appears on the public leaderboard only
    if the student is linked, active and opted in to public display, and
    `character_studio_v2` is on. Otherwise the board shows their classic
    look or the reviewed default.
  - **Campus Wins:** these have a **separate** consent (default off).
    Leaderboard consent never implies Campus Wins consent.
- **What the student and staff see:**
  - the student sees only their own collections, with grant labels such as
    "Week 5";
  - staff previews show counts only, with no names.
- **What public APIs never carry:** accounts, links, inventories or grades.

## 7. Expected first grant (Week 5, read-only, 2026-11-27)

These are expected counts, not an authorization to grant:

- **Students:** 30 eligible.
- **Grants:** Elite 30, Podium 9, Champion 3, which is 42 entitlements.

## 8. Decisions for the owner

1. **Policy:** approve sections 1–6 as written, or ask for changes before
   anything is granted.
2. **Real identities:** confirm the university has approved them before any
   real student's reward look is shown publicly (CLAUDE.md).
3. **First grant:** which period comes first, and whether `cosmetic_rewards`
   is switched back off after each grant (the runbook recommends off).
