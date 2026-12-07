# Character Studio V2 backlog (deferred, not V1 requirements)

Status: **frozen** (owner decision, 2026-12-07). Nothing here is to be built
until the owner reopens Character Studio. V1 is described in
`docs/operations/character-studio-v1-checkpoint.md`.

## 1. Backlog

| # | Item | Why it is deferred / what V1 does instead | Precondition before starting |
|---|---|---|---|
| 1 | **Truly independent hairstyle × outfit** | V1 offers only combinations that exist as a complete illustration and disables the rest | Item 2: modular art authored for it. Do not extract it |
| 2 | **Deliberately authored modular artwork** | V1 cuts nothing out at runtime; it shows complete looks | A per-character art spec: shared pose and registration, separate hair, body, garment and accessory layers with overlap margins, one source resolution (≥ 1254 px) |
| 3 | **Precise material masks** | V1 patches come from colour-threshold masks; five leaky sets were withdrawn | Masks delivered by the artist with the artwork (one channel per material), not inferred |
| 4 | **Independent hair colours** | Left original: the masks bled into skin, headscarves and prints | Item 3 for hair, including strands that cross the face and headwear |
| 5 | **Better headscarf recolouring** | 11 looks have patches; folds and shadows flatten in some colours | Item 3, plus shading-preserving recolour validated per colour |
| 6 | **More interchangeable accessories** | Only drawn accessories are offered | Item 2 anchor points (ears, nose bridge, neck, back) per pose |
| 7 | **More consistent, more desirable achievement cosmetics** | Ribbon colours differ across baked Podium looks; some rewards are scene or badge only | One reward style guide; overlays authored per pose (as the V1 medal and pin are) rather than baked |
| 8 | **Recover the missing high-resolution native artwork** | 8 characters have no local 1254 px original native; the 17 native-derived looks are not ledger-verified | Obtain the original files from the supplier; register them in the ledger |
| 9 | **Explicit alternative-look selection flow** | V1 disables an unavailable combination; the nearest-look fallback is used only for legacy saves | UX design and owner approval. Never swap silently (see lesson L6) |

## 2. Technical lessons (do not repeat)

**L1. Modular extraction from complete illustrations fails.**

- Approach: in the compositing rework (2026-12-04), heads, bodies and
  accessories were cut from complete images using colour thresholds, then
  layered.
- Result: dotted edges, holes, detached blocks, remnants of the old garment
  and shoulder seams. Each repair needed per-character, per-outfit handling,
  and 252 pairings had to be policed by visual checks.
- Evidence: `docs/design/compositing-rework-2026-12-04.md`.
- Root cause (`hybrid-quality-2026-12-05.md`): masking, not resolution.
- Lesson: layers must be authored as layers.

**L2. Resolution and masking are separate problems.**

- Soft figures came from the 418 px intake shown at 916 device px. Dirty
  edges came from the masks.
- Diagnose both separately before choosing a fix.

**L3. Complete looks work, but combinations grow fast.**

- The hybrid approach (whole approved illustrations, derived once from the
  1254 px source) is clean and verifiable.
- Each hairstyle × outfit pair needs its own picture, so independence costs
  one illustration per pair.

**L4. Material colour patches need artist-supplied masks.**

- Threshold masks leaked onto skin, prints and second garments: Jude's
  native look and sweater, Leo's sweater, and the sport scarf of Amani and
  Habiba2.
- Hair masks were never clean enough to ship.
- Withdrawing a leaky set was the right call, as was shipping no tinting
  fallback.

**L5. Never approximate.**

- An option that cannot be drawn exactly must be disabled and labelled,
  never tinted or overlaid.
- The tests "unprepared colour never fits" and "never approximated" keep
  this property and must stay.

**L6. Watch for silent substitutions in the fallback.**

- The nearest-look fallback once swapped the outfit through the cape rule
  and dropped the Afro on a hair/outfit tie. It was fixed by giving hairstyle
  the highest weight.
- Any selection flow must preserve every attribute the student did not
  change. Keep `tests/frontend/hybrid-preservation.test.mjs`.

**L7. Baked reward items clash with held props.**

- Medals in complete looks overlapped books and hands, and pasted bitmaps
  looked blurry.
- Authored vector overlays with occluders, aligned per pose, are sharp and
  consistent. Use them for new rewards.

**L8. Display labels are separate from stored identifiers.**

- To correct a label, use the manifest `labels`. Do not migrate identifiers.

**L9. The quality gate needs registered sources.**

- `verify.mjs` compares each shipped look with a lossless reference built
  from the original.
- A look with no registered source cannot be verified, so record the
  registration at intake.
- The sources in `art-intake/` are not in git and must be backed up
  separately.

**L10. A WebKit failure can be environmental.**

- Pointer events are distorted while the Mac's display sleeps, so run under
  `caffeinate -d`.
- The runner's preflight tells this apart from an application defect.

## 3. Where the history is

`docs/design/`:

- `compositing-rework-2026-12-04.md` (modular attempt);
- `hybrid-pilot-2026-12-05.md`;
- `hybrid-quality-2026-12-05.md`;
- `hybrid-roster-2026-12-05.md` (hybrid and colour patches);
- `medal-quality-correction-2026-12-07.md`;
- `illustrated-v2-feasibility.md`.

Checkpoint tags: `checkpoint/pre-compositing-rework`,
`checkpoint/pre-hybrid-architecture`, `checkpoint/character-studio-v1`.
