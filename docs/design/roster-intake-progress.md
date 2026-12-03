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
| P1 pilot (Nour2 combined, Malek individual, Salwa headscarf) | in progress |
| P2 roster batches | not started |
| P3 colourways and coverage | not started |
| P4 app verification, gate suites, gap request | not started |

## Pilot outcomes

(pending)

## Completed characters

(none)

## Outstanding issues

- The README inside the missing ZIP was not read, because the ZIP is absent.
  The inventory CSV holds the hashes and the preliminary notes.

## Next exact step

Build the per-character intake config and run the pilot registration for
`nour2`, `malek` and `salwa`.
