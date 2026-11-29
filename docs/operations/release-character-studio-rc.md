# Character Studio V2 illustrated wardrobe: release candidate (B3 review)

Branch `art/illustrated-intake`, local only. It sits on Release B
(`release-b/character-studio-v2` @ `4769a18`) and adds the illustrated
library, artwork request 2 and the studio wardrobe. Nothing in this document
has been run against a hosted environment.

## 1. Database changes

| Migration | Content | Hosted state (from `progress.md`) |
|---|---|---|
| `202611230001_character_publication_state` | Release A | Staging only |
| `202611270001_release_b_character_v2_and_rewards` | V2 config, generated catalogue, entitlements, reward events, projections, switches off | None |
| `202611280001_character_library_3d` | 24 character keys in the 5 character constraints and the classic save function | None |

**This release candidate adds no migration.**
- Every wardrobe item uses an existing catalogue key, collection and rarity;
  `catalog.js` is unchanged since `061a55c`.
- The drawings are static files plus a generated manifest. The server never
  reads them.
- Display names ("Elite cap", "Bomber jacket", "Champion coat & cape") live
  only in the manifest.
- No migration has been rewritten. `202611270001` and `202611280001` are
  unapplied anywhere hosted, so a later fix may still amend them before
  merge; after merge they are append-only.

**Compatibility:**

- **Existing production looks:**
  - Classic V1 looks are untouched and never read as V2.
  - V2 looks without `character` default to `none`, the code-built figure.
- **Saved illustrated looks:** values with no drawing fall back to the
  character's own (`drawn()`). An old save never breaks or fakes art.
- **Reward catalogue:** the same 6 achievement items
  (`top.varsity`, `headwear.eliteband`, `top.podiumjacket`, `neck.medal`,
  `back.cape`, `headwear.laurel`) and the same collections and earning rules.
  Ownership is checked by the catalogue validator, the BFF and the database,
  exactly as before.

**Rollback:**

- Redeploy the previous Pages build. Nothing in the database depends on the
  art.
- A look saved with, for example, Omar's locs is still valid catalogue data
  and draws again after a re-deploy.

## 2. Order of release

This candidate needs the Release B schema. Release B's own gates come first
(`release-b-deploy.md`):

1. **Staging (owner approval):**
   1. Apply `202611270001`, then `202611280001`, to staging:

      ```bash
      node scripts/release-production.mjs migrate --tree <TREE> --expect <file>
      ```

      This uses the staging-targeted equivalents in `release-b-deploy.md`.
   2. Deploy the build to `academic-arena-staging`.
   3. Run `node scripts/b3-staging-acceptance.mjs` (15 steps) with fictional
      fixtures.
2. **Staging acceptance for this candidate** (add to the run, fictional
   student):
   1. My Character → Character → Omar: Hair, Outfit, Headwear, Glasses and
      Extras appear.
   2. Locs + T-shirt (navy) + round glasses + headphones → Save. Reload, and
      the same look draws. A signed-out window shows it on the board after
      the next load.
   3. Afro → Headwear: Cap and Beanie are shown disabled ("not drawn for this
      hairstyle").
   4. Without a reward: Champion's laurel, Elite cap and Elite varsity are
      tagged 1ST PLACE / TOP 10. Try-on works and Save is blocked. A direct
      `PUT /api/me/character` with `headwear: "laurel"` returns
      `item_not_owned`.
   5. After a fictional Top-1 grant (staging, `cosmetic_rewards` on for the
      fixture only): laurel, cape and coat, medal and Podium jacket save.
      Switch to Kofi and back: ownership is still listed. Kofi wears the
      laurel; Salwa offers no headwear.
   6. Network: no 4xx on `/assets/avatar-v2/illustrated/`. The board page
      loads only the art of looks on screen.
   7. A new fictional student starts on an illustrated character, and
      "Build your own" is not offered. A fixture whose saved look uses the
      code-built figure still shows it, can edit and save it, and switches
      only by choosing a character.
   8. Omar with locs and a beanie: the beanie sits over the hair. The Full
      preview has no uncovered band above the scene (desktop and mobile).
   9. Desktop 1440 and mobile 390 screenshots of each step.
3. **Production (owner approval, after the PR is merged):**
   1. Steps 0–4 of `release-b-deploy.md` (backup first).
   2. Then `migrate --expect 202611280001_character_library_3d.sql`, deploy,
      `smoke`.
   3. Switches stay off until the owner turns them on, one at a time.

## 3. Post-deployment smoke

- `node scripts/release-production.mjs smoke`: every line `ok`.
- Signed out: Week 5 boards unchanged; no request to `/api/me/*` succeeds.
- Fetch three manifest files (an Omar hair layer, a roster laurel, a scene):
  200, `image/webp`, same origin.
- With `character_studio_v2` off: My Character shows only the Classic
  studio.

## 4. Before release (owner)

- Approve each new character image and the Ari replacement identity
  (`docs/design/evidence/rc-2026-11-29/08-cast-approval.jpg`).
- Complete the licence and review record:
  `docs/design/artwork-provenance.md`, section 4.
- Decide whether the reward coverage below is acceptable for launch.

### Achievement rewards each character can actually use

Measured with `fit()` from the shipped manifest.

| Characters | Elite (Top 10) | Podium (Top 3) | Champion (1st) |
|---|---|---|---|
| omar | Elite cap, varsity, scene, badge | Podium jacket, medal, scene, badge | Laurel, Champion coat & cape, scene, badge |
| mariam, malek, nour2, zein, kofi, rami, jude, ari | Elite cap, scene, badge | Scene, badge | Laurel, scene, badge |
| zahra, mira, tobi | Scene, badge | Scene, badge | Laurel, scene, badge |
| youssef, amara, tariq, dina, hassan, leo; headscarf: habiba2, salwa, amani, rana, sara; ines | Scene, badge | Scene, badge | Scene, badge |

- Every character gets a distinct scene and badge or frame at each tier.
  These show on the board card and in the studio.
- 12 characters have **no wearable** reward. Among them are all 5 headscarf
  characters and Ines (prosthetic hand). Zein (wheelchair) and Ari (crutches)
  have the Elite cap and the laurel; Zahra (wheelchair) has the laurel.
- Never drawn for any character: `headwear.podiumcap`, `shoes.elite`,
  `shoes.gold` and `neck.elitepin`. They are granted, but the editor never
  offers them. The unlock message lists them as "not drawn for your …
  character yet", separately from what can be worn now. The Wardrobe marks
  them "not drawn for this character yet".
- The only wearable reward for most characters is headwear. A
  headscarf-compatible reward (for example a pin or a medal per pose) needs
  new fitted art per character. That is outside this release candidate.
- Approve the reward policy before `cosmetic_rewards` is ever switched on in
  production.
