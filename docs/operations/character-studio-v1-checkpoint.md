# Character Studio V1: release checkpoint (2026-12-07)

**Owner decision (2026-12-07):** the current Character Studio is accepted as
**Character Studio V1** and frozen. No further cosmetic, architectural or
interface changes until the owner explicitly reopens it. Deferred work is
in `docs/design/character-studio-v2-backlog.md`. Hosted integration is in
`docs/operations/character-studio-v1-staging.md`.

Nothing in this checkpoint has been pushed, merged, deployed or migrated.

## 1. Identity

| Item | Value |
|---|---|
| Branch | `art/hybrid-pilot` (local only, worktree `.worktrees/hybrid-pilot`) |
| Last implementation commit | `f15f8e8` |
| Checkpoint | local annotated tag `checkpoint/character-studio-v1`, on the docs commit that adds this file |
| Base | `main` @ `9175405` (merge-base; PR #22 hotfix included) |
| Commits on top of `main` | 107 before this docs commit |
| Earlier local checkpoints | `checkpoint/pre-compositing-rework`, `checkpoint/pre-hybrid-architecture` |

Resolve the exact hash with `git rev-parse checkpoint/character-studio-v1`.

## 2. Feature inventory (V1)

- **Characters:** 24. Omar keeps the modular (layered) implementation.
  The other 23 are *hybrid*: each look is one complete approved illustration.
- **Looks:** 188 complete looks (55 of them reward looks). Each has a 920 px
  studio image, a 320 px thumbnail and a 320 px portrait crop, all WebP.
  Manifest: 1,132 files.
- **Wardrobe:** hairstyles, outfits, headwear, glasses, earrings, back and
  neck items are offered only where an approved look depicts them. A
  combination with no illustration is disabled, never approximated.
- **Independent colours:** garment and headscarf colours. There are 36
  material sets and 180 transparent colour patches, drawn over the complete
  look. Each colour combines independently with the others. Hair colour is
  **not** offered: it is left original.
- **Accessories:** glasses, earrings, headwear and back items, only where
  they are drawn.
- **Achievement rewards (Elite / Podium / Champion):**
  - every character has a wearable Podium, Elite and Champion appearance;
  - the Podium medal and Elite pin are authored vector overlays with
    occluders;
  - rewards also include scenes, badges and frames;
  - ownership is checked by the catalogue validator, the BFF and the
    database.
- **Labels:** per-character display labels, for example Ari "Close-cropped
  hair" and Ines "Braided ponytail" / "Loose box braids". Stored identifiers
  are unchanged.
- **Frozen or hidden:**
  - Arena Pass (`docs/operations/arena-pass-freeze.md`): its tab and panel
    are hidden.
  - Procedural (code-built) artwork is not offered to new students. Saved
    code-built looks still draw.

## 3. Test results and verification limits

| Gate | Result | When |
|---|---|---|
| `npm test` (unit/frontend) | 182 pass | 2026-12-07, at `f15f8e8` |
| `npm run test:browser` (Chromium) | pass | 2026-12-07 |
| `AA_BROWSER=webkit` browser run | pass with the Mac's display awake | 2026-12-07 |
| `npm run check:security` | pass | 2026-12-07 |
| `node scripts/hybrid/verify.mjs` | 165 passed, 0 failed, 23 skipped | 2026-12-07 |
| pgTAP `npx --no-install supabase test db` | 558 pass | earlier on 2026-12-07; not re-run, because no backend file changed since |
| Live M2/M3 `npm run test:m2:local` | 49 + 1 pass | as pgTAP |

Re-run at this checkpoint: `npm test` and `npm run check:security`. Their
results are recorded in `docs/progress.md`.

**Limits:**

- **WebKit:** Playwright WebKit on macOS mis-delivers pointer events while
  the display sleeps. The runner's preflight fails fast with that cause.
  Run it under `caffeinate -d`. A single "non-finite value" page error was
  never reproduced, so its cause is not confirmed.
- **`verify.mjs`:** it skips 23 looks, each with a reason. 17 are
  native-derived and have no registration ledger entry; 6 are native looks
  covered elsewhere. Its sources are in `art-intake/`, which is git-ignored
  and exists only on this Mac. The committed report
  `docs/design/evidence/hybrid-quality-2026-12-05/quality.json` is what CI
  reads.
- **Not tested:**
  - Nothing has been tested against hosted staging or production.
  - Real Safari on iOS is untested; Playwright WebKit stands in for it.
- **Known visual limitations (accepted for V1):**
  - the ribbon colour differs between baked Podium looks;
  - Dina's medal rests against the books in the baked art;
  - garment and headscarf masks are approximations;
  - five leaky patch sets were withdrawn: those looks offer their original
    colour only.

## 4. Artwork inventory and provenance

| Group | Source | Status |
|---|---|---|
| 9 original 3D characters | ChatGPT family sheet (OpenAI C2PA) | Provenance recorded |
| 15 added characters (v01) | ChatGPT generation (OpenAI C2PA) | Provenance recorded |
| Skin-corrected v02 (Salwa, Amani, Ines); Ari v02 replacement | Supplier package, C2PA stripped | Provenance recorded; **Ari's identity needs approval** |
| Omar edits (24) and reward v02 pieces | ChatGPT editing; supplier compositing | Provenance recorded |
| Four reward deliveries (Leo, Jude, Mira Podium medal; Tariq Elite varsity), 2026-12-06 | Owner-supplied, registered in `scripts/hybrid/deliveries.json` | Measured directly by `verify.mjs` |
| Podium medal and Elite pin overlays | Authored vector in this repository | No external source |
| Colour patches, size profiles, the silver Rana medal | Derived offline by `scripts/hybrid/*` | Reproducible from sources |
| Comic (`*-ink.png`) and other V6 styles | Unknown | **Unknown** |

The record is `docs/design/artwork-provenance.md`.

**Still open:**

- **Section 4 of that record is not filled in.** It holds the licence, the
  review and the approval of each new image, and the owner must complete it.
- **The original sources exist only in `art-intake/`**, which is git-ignored.
  Back it up before this Mac is changed or cleaned; see the staging document,
  P5.

## 5. Database migrations

There is no new migration since Release B. V1 needs these three, in order:

| Migration | Content | Hosted state (last recorded) |
|---|---|---|
| `202611230001_character_publication_state` | Release A | Staging only |
| `202611270001_release_b_character_v2_and_rewards` | V2 config, catalogue, entitlements, reward events; `character_studio_v2` and `cosmetic_rewards` switches created **off** | None |
| `202611280001_character_library_3d` | 24 character keys | None |

- **Hosted state:** confirm it read-only before staging, including the
  `202611200002`/`03` hotfix migrations from PR #22. This checkpoint cannot
  see hosted state.
- **Before merge:** `202611270001` and `202611280001` are unapplied
  anywhere hosted, so they may still be amended.
- **After merge:** migrations are append-only.

## 6. Saved appearance compatibility

- **Classic V1 looks** are untouched and are never read as V2.
- **V2 looks without `character`** draw the code-built figure (`none`).
- **A saved hybrid look with no exact illustration** draws the nearest look:
  - hairstyle weighs most;
  - no colour patches are applied;
  - it never crashes. This is covered by the "legacy saved config" test.
- **Identifiers are unchanged:**
  - stored identifiers such as Ari's `bald` and Ines's `cornrows` are kept;
  - labels are display-only;
  - no data migration is needed for any save.
- **Reward ownership** is unchanged: the same 6 achievement items and the
  same earning rules.
- **Omar's** modular files are unchanged.

## 7. Deployment prerequisites (summary)

The full list and the checklist are in `character-studio-v1-staging.md`.

1. The owner approves the artwork: the cast image, the Ari identity and
   section 4 of the provenance record.
2. A PR is opened and reviewed: `art/hybrid-pilot` (which carries Release B)
   into `main`.
3. A backup is taken before any production migration.
4. The staging acceptance checklist passes.
5. The switches stay off until the owner turns each one on.

## 8. Rollback

**Frontend:**

- Redeploy the previous Pages deployment from the Cloudflare dashboard
  (Deployments → previous → Rollback).
- No database object depends on the artwork, so this is always safe.

**Switches:**

- Turn `character_studio_v2` off, and `cosmetic_rewards` off. The Classic
  studio returns and no reward is granted.
- Saved V2 looks stay stored and draw again when the switch is turned back
  on.

**Migrations:**

- Do not roll back by editing migrations.
- To undo a migration, restore the pre-migration backup
  (`docs/operations/backup-restore.md`). Otherwise, leave the additive schema
  in place with the switches off. That is the preferred route: the Release B
  tables are inert while their switches are off.

**Local:**

- Run `git checkout checkpoint/character-studio-v1` to return to this
  state.
- Earlier states are `checkpoint/pre-hybrid-architecture` and
  `checkpoint/pre-compositing-rework`.
