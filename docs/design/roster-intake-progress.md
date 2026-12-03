# Roster intake progress: 171 candidates (checkpoint)

Resume from this file. The machine-readable item ledger is
`docs/design/roster-intake-ledger.json`.

## Baseline (P0, 2026-12-03)

**Worktree and branch**
- Worktree: `/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake`.
- Branch: `art/roster-intake`, created from `art/illustrated-intake` at
  `c85cf6a`. The original worktree (`/Volumes/JOSEPH/.../art-prod`) is on an
  unmounted drive. Its registration was left untouched.
- A file copy of that worktree at
  `/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/art-prod` matches
  `c85cf6a` exactly; its only extra is untracked `supabase/.temp`. Its
  git-ignored `art-intake/` workspace (275 MB: Omar's interchange layers,
  registry, handoff inbox) was copied into this worktree.
- `node_modules` is a symlink to the main checkout's (same `package-lock.json`).
- Unit tests at the baseline: 161/161 pass.

**Inputs**
- `AA_Roster_Intake_171.zip` is **not present** in `~/Downloads`. The same
  171 sources were found in `~/Downloads/Academic_Arena_Roster_Expansion/`
  with `~/Downloads/AA_roster_inventory_171.csv`.
- Inventory SHA-256: `9ff043c8671c385466e1b635ffded12084422e40460e84831f420a113ca6a78a`.
- All 171 file hashes match the inventory.
- 126 individual edits for 14 characters (9 each); 45 combined edits for 9
  characters (5 each).
- All files are 1254 × 1254 RGBA, with 171 unique archive names.
- Copied, read-only, to `art-intake/roster-171/candidates/<key>/<archive name>`
  (git-ignored), together with `inventory.csv` and `TASK.md`.
- Every row is `candidate_not_validated`. Owner visual and licence approval
  remains a gate.

## Acceptance criteria (from the task)

- **Registration:** residual ≤ 15 per source, same method as Omar's intake.
- **Extraction:** each item is accepted separately.
- **Default look:** default plus default reassembles the production image
  pixel-for-pixel.
- **Inspection:** full size, 2×, and 56 px and 40 px portraits. No leak,
  seam, halo, ghosting, skin mismatch, missing prop or cropped aid.
- **Counting:** only visible, independently equippable options count. Baked
  defaults, rewards counted as everyday items, duplicates and inaccessible
  options do not.

## Phase state

| Phase | State |
|---|---|
| P0 inputs and checkpoint | done |
| P1 pilot | registration done for all 171; slot pilot (Zahra) shows per-character seams; reward overlays next |
| P2 roster batches | not started |
| P3 colourways and coverage | not started |
| P4 app verification, gate suites, gap request | not started |

## Pilot outcomes (P1)

### Registration of all 171 sources

Script: `scripts/art-intake/roster-register.mjs`; result in the ledger's
`sources`. 74 pass and 97 fail at ≤ 15.

| Kind | Pass / total |
|---|---|
| style | 31 / 42 |
| outfit | 9 / 42 |
| individual reward | 17 / 42 |
| combined look | 10 / 27 |
| combined rewards | 6 / 9 |
| accessories | 1 / 9 |

Failures were inspected and are genuine regeneration drift:
- the outfit and reward edits for Malek, Tobi and Mariam redraw the hair or
  the face (Tobi's blazer even changes the hairstyle);
- Nour2's bun look is re-scaled (scale 0.367 against 0.333);
- most accessory edits re-render the whole body.

The gate was not changed.

### Slot model pilot: Zahra

Script: `scripts/art-intake/roster-slots.mjs` with Omar's `interchange.mjs`.

**Results**
- The default look reassembles pixel-exact (identity residual 0).
- Under Omar's slot-mask method, the hair slots measure afro 8.6, braids 12.3
  and bun 8.2, and the cardigan measures 10.3. The sage hoodie measures 18.5,
  so it is rejected. The slot method is authoritative for slot items.

**Defects found at 2×** (with a generic chin split and no per-character zones)
- a hard horizontal seam where long or big hair crosses the chin line;
- original vest collar fragments beside long braids;
- the production halo behind the neck under big hair.

These are the same defects Omar needed hand-tuned halo, outfit-exclude and
front-hair zones for. **Hair and outfit swaps therefore need per-character
tuning.** None is accepted yet.

### Rewards

Reward edits keep each character's own hair and face. They can ship as
overlays on the untouched illustration (the existing overlay model), with no
slot seams. This is the next step: rewards first, as the task prioritises.

### Headscarves (Rana)

All 9 sources pass. Her Draped and Wrap scarves are near-duplicates of the
original khimar; only Sport is visibly distinct (not counted until
inspected). Scarf and outfit separation is still to be tested, because the
drape covers the chest.

## Completed characters

(none)

## Outstanding issues

- The README inside the missing ZIP was not read, because the ZIP is absent.
  The inventory CSV holds the hashes and the preliminary notes.

## Next exact step

Extract reward overlays (medal, pin, Elite varsity, Champion coat and cape)
from registration-passing reward sources for every character. Then inspect
them through the renderer.
