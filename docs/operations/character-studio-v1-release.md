# Release B + Character Studio V1: staging handover and production gate

**Status (2026-12-10): DEPLOYED to production and ACTIVATED: `character_studio_v2` is ON** (owner, after university approval of the public use of the AI artwork and of chosen custom characters on boards, subject to verified links and each student's consent). `cosmetic_rewards` and all 11 Campus Wins flags remain OFF. `main` `3383d4f`
(PR #26 merge `d93eb2d` plus the Campus Wins foundation, PR #28, owner-approved). Pages deployment
`7d68e6f0-716f-42c8-a1cd-33d8c8bfa01e`; migrations `202611270001`, `202611280001`, `202612090001`
applied (19 in total); backup `academic-arena-prod-2026-12-10-pre-v1-main3383d4f.aabk` (passphrase in the
macOS keychain "AcademicArena production backup"); no independent offsite copy yet (the JOSEPH drive).
After activation (read-only check): 33 saved looks unchanged (same hash), 0 custom looks yet, 0 entitlements. Rewards
(§4 step 5.3) still need their own approval (§6 items 2 and 3).
Nothing below §3 has been run. Every production step needs the owner's
explicit approval at the time it is run.

## 1. What is being released

| Item | Value |
|---|---|
| PR | [#26](https://github.com/Joseph-Nawar/ACADEMIC_ARENA/pull/26), **merged** as `d93eb2d` (merge commit; tree `2ac1b287…`, identical to the reviewed head `b70ee7b`) |
| Release branch | `release/character-studio-v1` |
| Deployed and tested commit | `ca25abd` (tree `dcbe35c143da799a2ec0235a3266bd4fba270543`). Later branch commits change acceptance tooling and documents only |
| Checkpoint tag (unchanged) | `checkpoint/character-studio-v1` → `c526f1e` |
| Base | `origin/main` `04bd5b7` (Release A), contained, 0 behind |
| Migrations | `202611270001_release_b_character_v2_and_rewards.sql` (sha256 `88b5ba1c…023189d`), then `202611280001_character_library_3d.sql` (sha256 `3231aa5a…9628a69`) |
| New switches | `character_studio_v2`, `cosmetic_rewards`: both created **off** |
| Owner-approved correction | Comic Original retired: stored `ink` kept and drawn as 3D, never offered, never shipped (`artwork-provenance.md` §12) |

## 2. Staging result (2026-12-08)

Staging deployment `2cccde1c-8274-47c5-88ab-552765ae8290` (commit `ca25abd`;
previous `4d01ab14…`). Migrations `202611270001` and `202611280001` applied after an
encrypted backup (18 migrations). Switches `character_studio_v2` and `cosmetic_rewards`
are **off** after testing.

**Acceptance (`b3-staging-acceptance.mjs`, 22 checks): not a complete pass.** The
21:05 UTC run (script `b1b555d`, all against `ca25abd`) passed 20 of 22: checks
0 (×2) and 1–16, `mobile` and `assets`. It stopped at check 17 on a network connect
timeout to pages.dev, and its cleanup then failed on a Management API timeout.
Cleanup was completed separately with the same statements: 4 fixtures suspended
and banned, 0 MFA factors, 0 sessions, 0 live publications, 0 public wins.

| Check | Status | Evidence |
|---|---|---|
| 17 (every look, patch and classic file served as an image) | **Passed**, targeted rerun | 1,122 look and patch files plus 48 classic files: HTTP 200 image, 0 bad. The Comic file is not an image |
| 18 (data minimisation, staff routes) | **Partly verified** | Signed out: staff routes and `/api/me/character` return 401. The public boards, feed and features have no forbidden fields, but the boards were withdrawn when scanned. **Unverified on hosted:** a student gets 403 on staff routes (covered by the local live test), and the field scan on populated boards |

Smallest remaining verification: one student sign-in on staging (it does not use
the staff limiter). Check `/api/staff/rewards` and the links route return 403,
then suspend the fixture again. Fixing the network failure did not change the
runtime or any security control.

**Failure classes seen across runs (none is an application defect):**
- test-script defects: timing, podium DOM order, manifest path prefix,
  backpack assumption;
- fixture contamination from earlier runs: earlier looks, entitlements,
  same-year replacement, the 7-day Campus Wins limit;
- the staff limiter working as designed (429);
- network timeouts.

**Known application limitation:** after a global provider logout, the student's
existing BFF session returns 503 instead of 401 until they sign in again.

## 3. Production state before release (read-only, 2026-12-08)

| Item | Value |
|---|---|
| Pages project | `academic-arena`, direct upload: **no Git integration**, so a push or merge deploys nothing |
| Live deployment | `90bc8e06-be79-42f3-a55b-d1b773b34461`, commit `04bd5b7` (Release A) |
| Rollback deployment | `1ed7a480-8c45-4c23-9971-09aa57efd81b`, commit `9175405` (V1.6 hotfix) |
| Database | `academic-arena-prod` (`jhukafyrdredfkzyzggw`, eu-west-1). 16 migrations, latest `202611230001`; `202611270001` and `202611280001` absent; no Release B objects |
| Switches | `student_sign_in` on, `student_provisioning` on, `avatar_personalization` on, `welcome_dialog` off |
| Saved characters | 33 Classic looks, 26 of them Comic (`ink`). After release they draw as the same character in 3D, and the stored values are unchanged |
| Platform backups | None: Supabase Free has 0 managed backups and no PITR. The only recovery is our own encrypted export (`db-backup.sh`). The newest local export is `~/.academic-arena-backups/academic-arena-2026-11-26-134949.aabk` (checksum OK, source project not recorded) |

## 4. Production rollout (owner, in order; stop at the first mismatch)

Run on the internal disk, from a fresh clone of the merged `main`
(`release-b-deploy.md` §1).

0. **Approvals in hand:**
   - the PR is reviewed in both parts and merged with a **merge commit**;
   - CI is green on the merge commit;
   - the university approvals in §6 are in writing **before step 5**.
1. **Verify the checkout** is exactly the reviewed tree:
   `node scripts/release-production.mjs verify --tree <TREE>`, then
   `npm test && npm run check:security`.
2. **Backup** (required). Record the counts from `backup-restore.md`
   §Restore step 4:

   ```bash
   npx supabase link --project-ref jhukafyrdredfkzyzggw
   node scripts/backup-preflight.mjs jhukafyrdredfkzyzggw
   scripts/db-backup.sh export linked /secure/offsite/academic-arena-$(date +%F)-pre-v1.aabk
   ```

   Then copy the `.aabk` and `.sha256` files offsite (the JOSEPH drive).
3. **Migrate**, both files in one guarded step. The guard refuses unless
   exactly these two are pending:

   ```bash
   node scripts/release-production.mjs migrate --tree <TREE> \
     --expect 202611270001_release_b_character_v2_and_rewards.sql \
     --expect 202611280001_character_library_3d.sql
   ```

   Then run the read-only check in `release-b-deploy.md` §3. Expect:
   `new_switches_on` false, `catalogue` 367 (measured on staging; `release-b-deploy.md`'s 339 predates V1's 28 added values), `converted` 0,
   `anon_reads_wins` false, `anon_projection` true.
4. **Deploy and smoke:**

   ```bash
   node scripts/release-production.mjs deploy --tree <TREE>
   node scripts/release-production.mjs smoke
   ```

   Every line must read `ok`. In a private window:
   - the Week 5 boards are unchanged, except that former Comic looks now
     draw in 3D;
   - My Character offers only the Classic studio, with 3D Cartoon as its
     only style.
5. **Switch on, one at a time** (each needs explicit approval, and §6 first):
   1. `character_studio_v2=on` (`release-b-deploy.md` §5.1). Check that a
      pilot student keeps their Classic look until they save a custom one.
   2. A rewards **preview** for the live period (grants nothing).
   3. `cosmetic_rewards=on` → grant → `cosmetic_rewards=off`
      (`release-b-deploy.md` §5.3).

**Post-deployment smoke checks** (after step 4, and again after each switch):

- `release-production.mjs smoke` is all `ok`;
- boards for levels 4–6 load signed out on desktop and mobile;
- no 4xx in the browser console, and nothing under
  `/assets/characters/*-ink.png` is requested;
- `/api/me/*` and `/api/staff/*` answer 401 when signed out;
- a staff sign-in still needs TOTP.

## 5. Rollback

**Triggers** (any one is enough):

- a smoke line fails;
- boards fail to load or show the wrong person or rank;
- a sign-in or MFA regression;
- a consent leak (a look shown without opt-in or without a verified link);
- an error spike in the Functions logs;
- a reward granted outside the approved policy.

**Procedures, fastest first:**

1. **Switches off** (seconds; data kept):

   ```bash
   node scripts/student-accounts.mjs features --target jhukafyrdredfkzyzggw --set character_studio_v2=off --confirm-production
   node scripts/student-accounts.mjs features --target jhukafyrdredfkzyzggw --set cosmetic_rewards=off --confirm-production
   ```

2. **Frontend:** Cloudflare → Pages → `academic-arena` → Deployments →
   `90bc8e06…` (Release A) → *Rollback*.
   - Rolling the frontend back does **not** roll the database back.
   - Release A runs on the Release B schema (46 of 48 of its live tests
     pass; the other 2 are the intended Campus Wins fail-closed boundary).
   - A rolled-back site shows the Comic art again for the 26 `ink` looks,
     because Release A still ships those files. If that is not acceptable,
     roll forward instead.
3. **Database:** leave the additive schema in place. It is inert with the
   switches off.
   - **Never** re-grant `campus_wins_public` to anon.
   - **Never** edit or revert an applied migration.
   - If data must be restored, take a fresh backup first, then restore the
     step-2 export (`backup-restore.md`), and write any schema correction as a
     new migration.

**Preserved in every path:**

- student accounts and credentials;
- attendance-derived rankings and publications;
- saved Classic and V2 looks, including every `ink` value;
- consent settings;
- reward ownership (`reward_events` is append-only).

## 6. University approval still required

Written approval is required before these new public disclosures in
production (CLAUDE.md: real identities only with approval):

1. **Students' chosen characters on the public boards.** This applies to
   Classic looks, which are already technically possible because
   `avatar_personalization` is on (0 links approved so far), and to V2 custom
   looks once `character_studio_v2` is on. A verified link ties a chosen
   look to a named rank.
2. **Reward cosmetics on public looks.** Champion, Podium and Elite items
   reveal a student's past top-10, top-3 or 1st finish beyond the current
   week's board.
3. **Campus Wins with characters.** This applies only with each student's
   separate Campus Wins consent.
4. **The AI-generated artwork,** displayed publicly under the university's
   name (`artwork-provenance.md` §10 and §13). The OpenAI terms assign
   output rights to the account holder; they are not a university licence.
