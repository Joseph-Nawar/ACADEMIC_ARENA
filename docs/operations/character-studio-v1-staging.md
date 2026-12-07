# Character Studio V1: hosted staging readiness (prepared 2026-12-07, NOT executed)

**Nothing in this document has been run against a hosted environment.**
Every hosted step needs the owner's explicit approval at the time it is run.

Related documents:

- the checkpoint: `character-studio-v1-checkpoint.md`;
- the earlier runbooks this builds on: `release-b-deploy.md` and
  `release-character-studio-rc.md`.

- **Staging:** `academic-arena-staging` (Pages) and `cynfnxlbmthjxgivllkg`
  (Supabase). Fictional data only.
- **Production:** `academic-arena` and `jhukafyrdredfkzyzggw`. Out of scope
  here, apart from the prerequisites below.

## 1. Outstanding prerequisites

| # | Prerequisite | Owner | Status |
|---|---|---|---|
| P1 | Approve the artwork: the cast sheet (`docs/design/evidence/rc-2026-11-29/08-cast-approval.jpg`), the Ari v02 replacement identity, the four 2026-12-06 reward deliveries and the review ZIP (`~/Downloads/AA_Final_Quality_Review.zip`) | Owner | **Visual acceptance recorded 2026-12-07** (`artwork-provenance.md` §7); this is not a licence approval |
| P2 | Complete the licence and review record: section 4 of `docs/design/artwork-provenance.md`. The Comic/V6 provenance is **unknown**, so decide whether those styles are in scope | Owner | Open. Remaining issues are R1–R6 in `artwork-provenance.md` §8; the Comic treatment options are in §9 |
| P3 | Approve the reward policy (who earns what, and which wearable rewards each character has) before `cosmetic_rewards` is ever turned on | Owner | Open. Presented for approval in `reward-policy-v1.md` |
| P4 | Read-only hosted check of the migration ledger on staging (and production): confirm `202611200002`/`03` (PR #22) and `202611230001`; confirm `202611270001` and `202611280001` are absent | Owner (or Claude, with approval; read-only) | Not done |
| P5 | Back up `art-intake/` (git-ignored; the only copy of the original sources the quality gate reads) to owner-controlled storage | Owner | **Done locally 2026-12-07:** `~/AcademicArena-Backups/art-intake-2026-12-07/` (verified SHA-256, plus a git bundle of the checkpoint). Still to do: copy it off this disk |
| P6 | Branch strategy: `art/hybrid-pilot` carries Release B and 107 commits. Decide whether it is one PR into `main`, or Release B first and then V1 | Owner | Recommended: **one PR, reviewed in two parts** (`integration-strategy-v1.md`). Awaiting the owner's decision |
| P7 | Bring `scripts/b3-staging-acceptance.mjs` up to date. It was last changed 2026-11-27, before the illustrated and hybrid characters, and does not cover section 3, part B below. This is test tooling only and needs approval as work | Owner decides | **Updated 2026-12-07 (not run against hosted):** V1 studio flow, fixture looks built from the manifest; `--plan` checks them locally, and a unit test runs it |
| P8 | Re-run the full local gates on the final PR head: `npm test`, `npm run check:security`, Chromium and WebKit (under `caffeinate -d`), pgTAP, live M2/M3, `verify.mjs` | Claude | Done at `f15f8e8` (pgTAP and M2 earlier the same day); repeat on the PR head |
| P9 | The university's approval of real identities and public disclosure (CLAUDE.md). Without it, production stays on fictional or default art, with no real student shown with a V2 character | Owner and university | Open |

## 2. Security review points

- **No new server surface since Release B.**
  - The artwork is static, same-origin files plus a generated manifest. The
    server never reads them.
  - Hybrid resolution, colour patches, overlays and labels all run in the
    browser.
- **Authority stays on the server.**
  - Saves go through `PUT /api/me/character`: catalogue validation, the
    BFF, then RLS and the save function.
  - A reward item the student does not own is refused with
    `item_not_owned`, whatever the studio shows.
  - Ownership comes only from staff-run grants, behind `cosmetic_rewards`.
- **Privacy:**
  - The manifest and the art carry no student data.
  - Public board projections expose only the approved look of an opted-in,
    linked student.
  - Grades, scores, IDs and emails never reach the browser:
    `check:security` scans the build.
- **CSP:**
  - The art is served from `/assets/avatar-v2/`, same origin, with no
    inline data URLs added.
  - Check the response headers on staging: `image/webp`, the same CSP as
    the rest of the site.
- **Switches:**
  - `character_studio_v2` and `cosmetic_rewards` are created **off**.
  - Arena Pass stays frozen: no XP source, the Seasonal collection is
    inactive, and the tab and panel are hidden.
  - Procedural artwork is not offered to new students.
- **Limits ($0 plan):**
  - The build is 2,135 files and 69 MB. Cloudflare Pages Free allows
    20,000 files and 25 MiB per file, so this is within it.
  - A student loads only one character's looks, so the per-view payload is
    small.
  - The art uses no Supabase storage.
- **Never weaken a security test.** The RLS/pgTAP and BFF suites carry over
  unchanged.

## 3. Staging acceptance checklist

### A. Preparation

Each step needs owner approval.

- [ ] A1. P1–P8 resolved; reviewed PR head and tree id recorded.
- [ ] A2. Staging backup taken (`scripts/db-backup.sh export linked …`) and
  its counts recorded.
- [ ] A3. Apply to staging: `202611270001`, then `202611280001` (the
  staging equivalents of `release-b-deploy.md` §3).
- [ ] A4. Read-only check:
  - both switches are off;
  - the catalogue count is as expected;
  - 0 converted looks;
  - anon cannot read `campus_wins_public`.
- [ ] A5. Deploy the reviewed build to `academic-arena-staging`.

### B. Functional checks

Use fictional fixtures only, desktop 1440 and mobile 390, Chromium and
WebKit.

- [ ] B1. Switch off:
  - My Character shows only the Classic studio;
  - the boards are unchanged;
  - `/api/me/*` returns 401 when signed out.
- [ ] B2. `character_studio_v2` on (staging): a fictional student opens the
  studio and sees 24 characters.
  - New students start on an illustrated character.
  - "Build your own" (procedural) is not offered.
- [ ] B3. Hybrid character, for example Leo:
  - choose a hairstyle and an outfit that are drawn: the picture matches;
  - combinations that are not drawn are disabled, never approximated.
- [ ] B4. Independent colours: change the garment colour, then the headscarf
  colour (on a headscarf character). Each changes only its material.
  - Save, reload: the same look draws.
  - A signed-out window shows it on the board after the next load.
- [ ] B5. Labels: Ari shows "Close-cropped hair" (never "Bald"); Ines shows
  "Braided ponytail" and "Loose box braids".
- [ ] B6. Afro: choosing an Afro is never dropped by any later offered change
  (spot-check Ari, Zahra, Tobi).
- [ ] B7. Omar (modular): locs, T-shirt, round glasses and headphones save
  and redraw. A beanie sits over the hair.
- [ ] B8. Rewards without ownership:
  - reward items are tagged with their tier, and try-on works;
  - Save is blocked;
  - a direct `PUT` with a reward item returns `item_not_owned`.
- [ ] B9. Fictional Top-1 grant (staging only, `cosmetic_rewards` on for the
  fixture run, then **off**):
  - the Podium medal and Elite pin overlays draw sharp, with correct
    occlusion and no medal over a held prop;
  - the reward survives a character switch.
- [ ] B10. A legacy fixture save (one that matches no look) still draws the
  nearest look. Its hairstyle is kept, and no error appears.
- [ ] B11. Arena Pass:
  - `#v2-tab-pass` and `#v2-pass` are hidden;
  - no Seasonal chip or item;
  - arrow keys cycle only Create and Wardrobe.
- [ ] B12. Network:
  - no 4xx on `/assets/avatar-v2/`;
  - the art is `image/webp`, same origin;
  - the board loads only the looks on screen;
  - no console errors.
- [ ] B13. Privacy: page source, the API responses and the manifest contain
  no grades, scores, student IDs or emails.

### C. Clean-up and sign-off

- [ ] C1. Fixtures suspended or banned, MFA factors deleted, app sessions
  revoked. Staging left withdrawn (0 live publications).
- [ ] C2. `cosmetic_rewards` off. `character_studio_v2` stays at the
  owner's choice for staging.
- [ ] C3. Results (one line per check), with screenshots, recorded in
  `deployment-status.md` and `progress.md`.
- [ ] C4. Owner sign-off before any production step. Production follows
  `release-b-deploy.md` §0–5: backup first, switches on one at a time.

## 4. Rollback (staging)

See the checkpoint, §8:

1. Turn both switches off.
2. Redeploy the previous Pages build.
3. Leave the additive schema in place, or restore the A2 backup.
