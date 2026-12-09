# Roster intake progress: 171 candidates (checkpoint)

> **Superseded 2026-12-04:** the current coverage, gaps and test steps are in
> `roster-final-2026-12-04.md`. The tables below are the 2026-12-03 baseline.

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
| P1 pilot | done: registration of all 171; slot pilot (Zahra); reward overlays; combined-reward split tried and parked |
| P2 roster batches | partly done: individual reward overlays shipped for 7 characters (16 items); style and outfit slots need per-character tuning (not started); combined looks and rewards need per-character regions |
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

### Combined reward split (Jude, Kofi, Leo, Mira, Nour2, Rami)

`canvas.rewardSplit` was tried in two passes: material classification, then
strong-change components. Neither isolates the cape, medal and pin reliably,
because the re-render noise merges with the objects. The items are parked as
"needs repair (per-character regions)" and none is shipped. Evidence:
`evidence/roster-intake-2026-12-03/combined-rewards-split-failed.jpg`.

## Shipped in this branch (owner approval pending)

16 reward overlays from individual reward edits, inspected at full size and
2× (`scripts/art-intake/roster-accepted.mjs`):

| Character | Items |
|---|---|
| Dina, Habiba, Zahra, Zein | Elite varsity, Champion coat & cape, Podium medal |
| Rana | Elite varsity, Champion coat & cape (gold medal held for review) |
| Amani | Champion coat & cape |
| Sara | Podium medal |

Renderer change: a colourway of the native garment is never drawn or offered
under a reward outfit or the coat, and the coat replaces the top, as on Omar.

## Coverage now (shipped manifest, `node scripts/art-intake/coverage.mjs`)

| Character | Hair or scarf styles | Hair/scarf colours | Outfits | Outfit colours | Accessories | Elite | Podium | Champion |
|---|---|---|---|---|---|---|---|---|
| omar | 11 ✓ | 8 ✓ | 7 ✓ | 8 ✓ | 9 ✓ | ✓ | ✓ | ✓ |
| mariam | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 0 (need 4) | ✓ | — | ✓ |
| youssef | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 1 (need 4) | — | — | — |
| amara | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 1 (need 4) | — | — | — |
| tariq | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 0 (need 4) | — | — | — |
| habiba2 (headscarf) | 1 (need 4) | 4 (need 6) | 1 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | ✓ | ✓ |
| malek | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | — | ✓ |
| nour2 | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 1 (need 4) | ✓ | — | ✓ |
| zein | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| kofi | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 0 (need 4) | ✓ | — | ✓ |
| salwa (headscarf) | 1 (need 4) | 7 ✓ | 1 (need 4) | 7 ✓ | 0 (need 4) | — | — | — |
| dina | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 2 (need 4) | ✓ | ✓ | ✓ |
| rami | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | — | ✓ |
| amani (headscarf) | 1 (need 4) | 7 ✓ | 1 (need 4) | 1 (need 6) | 1 (need 4) | — | — | ✓ |
| jude | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | — | ✓ |
| zahra | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 1 (need 4) | ✓ | ✓ | ✓ |
| hassan | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 1 (need 4) | — | — | — |
| mira | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 1 (need 4) | — | — | ✓ |
| tobi | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 0 (need 4) | — | — | ✓ |
| rana (headscarf) | 1 (need 4) | 7 ✓ | 1 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | — | ✓ |
| leo | 1 (need 4) | 1 (need 6) | 1 (need 4) | 7 ✓ | 1 (need 4) | — | — | — |
| ines | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 0 (need 4) | — | — | — |
| sara (headscarf) | 1 (need 4) | 7 ✓ | 1 (need 4) | 1 (need 6) | 2 (need 4) | — | ✓ | — |
| ari | 1 (need 4) | 1 (need 6) | 1 (need 4) | 1 (need 6) | 1 (need 4) | ✓ | — | ✓ |

Characters meeting every target: omar.

## Registration-passing sources not yet integrated (per character)

| Character | Styles | Outfits | Rewards (individual) | Combined looks | Combined rewards | Accessories |
|---|---|---|---|---|---|---|
| amani | 3 | 0 | 1 | 0 | 0 | 0 |
| amara | 0 | 0 | 0 | 0 | 0 | 0 |
| ari | 3 | 0 | 0 | 0 | 0 | 0 |
| dina | 0 | 1 | 3 | 0 | 0 | 0 |
| habiba2 | 2 | 3 | 3 | 0 | 0 | 0 |
| hassan | 3 | 0 | 0 | 0 | 0 | 0 |
| ines | 0 | 0 | 0 | 0 | 0 | 0 |
| jude | 0 | 0 | 0 | 1 | 1 | 0 |
| kofi | 0 | 0 | 0 | 2 | 1 | 0 |
| leo | 0 | 0 | 0 | 2 | 1 | 0 |
| malek | 2 | 0 | 0 | 0 | 0 | 0 |
| mariam | 3 | 0 | 0 | 0 | 0 | 0 |
| mira | 0 | 0 | 0 | 1 | 1 | 0 |
| nour2 | 0 | 0 | 0 | 1 | 1 | 0 |
| rami | 0 | 0 | 0 | 3 | 1 | 0 |
| rana | 3 | 3 | 3 | 0 | 0 | 0 |
| salwa | 2 | 0 | 0 | 0 | 0 | 0 |
| sara | 2 | 0 | 1 | 0 | 0 | 0 |
| tariq | 0 | 0 | 0 | 0 | 0 | 1 |
| tobi | 2 | 0 | 0 | 0 | 0 | 0 |
| youssef | 0 | 0 | 0 | 0 | 0 | 0 |
| zahra | 3 | 2 | 3 | 0 | 0 | 0 |
| zein | 3 | 0 | 3 | 0 | 0 | 0 |

Amara, Ines and Youssef have **no** registration-passing source in any
class. Tariq has only one, an accessories edit.

## Gates run on `art/roster-intake` (2026-12-03)

| Command | Result |
|---|---|
| `npm test` | 161/161 |
| `npm run test:browser` (Chromium, includes the production build) | pass |
| `npm run test:browser:webkit` | pass |
| `npm run check:security` | pass |
| `npm run test:security` | OK |
| `npm run test:m2:local` | pgTAP 558/558; live 49/49 + 1/1 on the second run |

On the first `test:m2:local` run, one test failed in its cleanup hook (a
local ECONNRESET just after Docker started). The rerun passed with no
change.

## Outstanding issues

- The README inside the missing ZIP was not read, because the ZIP is absent.
  The inventory CSV holds the hashes and the preliminary notes.

## Next exact steps (resume here)

1. **Slots.** Per-character slot tuning, starting with characters that have
   passing styles and outfits (Zahra, Rana, Habiba). Add halo zones, outfit
   excludes and front-hair zones to
   `art-intake/roster-171/slots/<key>.config.json`. Run
   `node scripts/art-intake/roster-slots.mjs <key> --front <long styles>`,
   inspect the combinations at 2×, then extend `build-illustrated.mjs` to
   build a slot entry per accepted character (as for Omar).
2. **Style-only characters** (Mariam, Ari, Hassan, Zein, Tobi, Malek,
   Salwa, Amani, Sara). Their hair slots can be integrated with the native
   outfit only, once their halo zones are tuned.
3. **Combined sets.** Per-character regions for the combined rewards and
   looks (Jude, Kofi, Leo, Mira, Nour2, Rami).
4. **Colours.** Hair and outfit colourways on the accepted layers (P3).
5. **Then** recompute coverage and write the minimal artwork request. Known
   now: Amara, Ines and Youssef have no usable source in any class.
