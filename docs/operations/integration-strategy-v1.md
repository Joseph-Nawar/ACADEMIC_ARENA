# Integration and parallel-development strategy (2026-12-07)

This is a recommendation for the owner. Nothing was pushed, merged or
deployed.

## 1. What the history shows

| Ref | Commit | Relation |
|---|---|---|
| `origin/main` | `04bd5b7` (Release A, PR #23) | Contains `202611230001`. The local `main` (`9175405`) is stale: run `git fetch` and fast-forward it before opening any PR |
| `release-b/character-studio-v2` | `4769a18` (local, also on `origin`) | 12 commits on `origin/main`. Adds migration `202611270001`. **No PR was ever opened.** |
| `art/hybrid-pilot` (V1) | tag `checkpoint/character-studio-v1` = `c526f1e` | Contains all of Release B, plus 77 commits. 89 commits on `origin/main`, and 0 behind it |

**Migrations not yet on `main`:**

1. `202611270001_release_b_character_v2_and_rewards`. It was written in
   Release B, then **amended by V1 commits** `1bf90a8` and `4549575`, which
   add the `character` field, its 24 values and three essentials tops to the
   generated catalogue. The amendment was legitimate, because the migration
   has never been applied anywhere hosted.
2. `202611280001_character_library_3d` (V1): it adds the 24 character keys
   to the constraints and the classic save function. It has a pgTAP test,
   `v19_character_library_3d`.

**Other facts:**

- The BFF change since Release B is one line (`functions/lib/validation.js`).
  Everything else in V1 is frontend, artwork, scripts and documents: 2,438
  files, most of them WebP looks.

## 2. One PR or two? Recommendation: ONE reviewed PR, reviewed in two parts

**Why not two sequential PRs (Release B first, then V1):**

- **Migration ordering.** Merging Release B as it is would put the
  *pre-amendment* `202611270001` on `main`. After merge, migrations are
  append-only (CLAUDE.md).
- **What V1 would then need.** V1 would have to drop its amendment and add a
  new compensating migration for the `character` field and values. That is
  new schema work, a pgTAP change and a fresh security review, all to
  separate two pieces that ship together anyway. It adds risk and gains
  nothing.
- **Rollback is not better.** Both parts roll back the same way: the
  switches off (`character_studio_v2`, `cosmetic_rewards`) and the previous
  Pages build. The schema is additive and inert while its switches are off,
  and neither migration is applied anywhere hosted.

**Why one PR is safer:**

- The two migrations land together in their final, tested form, with one
  migration review.
- There is one staging gate, run with `scripts/b3-staging-acceptance.mjs`
  (updated for V1) and the checklist in `character-studio-v1-staging.md`.

**How to keep the single review manageable:**

1. **Part 1: Release B.** Review the commits
   `origin/main..release-b/character-studio-v2`: schema, BFF, rewards and
   consent. This is the security-critical part, and the owner's security
   review applies.
2. **Part 2: V1.** Review
   `release-b/character-studio-v2..checkpoint/character-studio-v1`, plus the
   release-preparation commits after it:
   - the migration amendment, shown with
     `git diff release-b/character-studio-v2 HEAD -- supabase/`;
   - the artwork pipeline, which is offline and has no runtime server
     effect;
   - the studio UI.
3. **Merge:** use a normal merge commit, not a squash, so the checkpoint
   tags stay reachable. CI must pass on the final head. Record the reviewed
   tree id (`release-b-deploy.md` §0).

**Production order after merge** (each step needs owner approval):

1. Backup.
2. Migrate `202611270001`, then `202611280001`.
3. Deploy.
4. Smoke test.
5. Switch features on one at a time; rewards only after the policy is
   approved.

## 3. Preserving the frozen release candidate

- **The checkpoint tag** `checkpoint/character-studio-v1` (`c526f1e`) is
  immutable. Never move or delete it.
- **Commits after the tag** are release-preparation only (records, the V2
  backlog, the staging tooling, the reward policy, this document):
  - they change no artwork, renderer, migration or runtime behaviour;
  - the PR head should be `art/hybrid-pilot` at the end of this
    preparation;
  - the reviewed difference from the tag is visible with
    `git diff checkpoint/character-studio-v1 <head> --stat`.
- **Offline copies:**
  - a git bundle of the checkpoint is in
    `~/AcademicArena-Backups/art-intake-2026-12-07/`;
  - pushing the tag to GitHub would be a remote write, so it waits for the
    owner's decision.

## 4. Parallel development (recommended setup; not created)

```bash
git fetch origin
git branch -f main origin/main                      # local main == origin/main (no remote change)
git branch release/character-studio-v1 art/hybrid-pilot   # the release line; fixes only, with approval
git worktree add .worktrees/feature-<name> -b feature/<name> origin/main
```

**Rules:**

1. **Feature branches start from `origin/main`**, not from the release
   branch. The V1 release then deploys independently, and a feature can
   ship before or after it.
2. **Only release-blocking fixes go on the release line.** They go on
   `release/character-studio-v1`, with owner approval. Character Studio is
   frozen, so it takes no feature work.
3. **When a feature needs the Release B schema or the V1 studio:** wait
   until V1 is merged, then branch from the new `main`. Do not branch from
   the release line; that would tie the feature's deployment to V1's.
4. **Migration numbering.** New migrations must sort after
   `202611280001`, so use today's date or later. While V1 is unmerged, they
   must not modify the Release B tables or functions. Every migration
   stays append-only.
5. **One worktree per line of work**, with its own `node_modules` and its
   own demo port. The frozen demo keeps `:8789`; give features another
   port.
6. **After V1 merges,** merge `main` into each open feature branch. Do not
   rebase work that has been shared.
