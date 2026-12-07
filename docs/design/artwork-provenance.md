# Artwork provenance record (illustrated 3D library, 2026-11-29)

This records only what can be verified from the files and the handoff notes.
**No licence or approval is recorded here, because none has been given yet.**
The owner completes section 4.

## 1. How the facts were checked

- **Embedded C2PA Content Credentials.** ChatGPT image output carries a
  signed manifest. A byte search of each file found:
  - the claim generator "OpenAI Media Service API";
  - the software agent "ChatGPT", `gpt-image`;
  - the IPTC source type `trainedAlgorithmicMedia`;
  - a creation timestamp;
  - a signing chain "OpenAI OpCo, LLC".

  The signatures were **not** cryptographically verified (no C2PA tool is
  installed). The text is consistent with genuine OpenAI output.
- **Handoff READMEs** written by the supplier (the owner's ChatGPT
  conversation):
  - `art-intake/inbox/Academic_Arena_Artwork_Handoff/README.md`;
  - `.../Academic_Arena_Launch_Blockers_11_Candidates 2/README.md`.
- **Repository history** (`git log`).

## 2. Sources

| Asset group | Where it came from | Evidence | Creation date |
|---|---|---|---|
| The 9 original 3D characters (omar, mariam, youssef, amara, tariq, habiba2, malek, nour2, zein): `assets/characters/<key>-3d*.{png,jpg}` | Cut from `assets/source/3d-family-sheet.png` by `create_3d_assets.py`: crop and background removal | The sheet carries OpenAI C2PA (ChatGPT, `created` then `converted`). Imported with V6 in `ad9c74c` | Sheet created 2026-11-15T09:13Z (C2PA) |
| 15 new characters, v01 (kofi, salwa, dina, rami, amani, jude, zahra, hassan, mira, tobi, rana, leo, ines, sara, ari) | ChatGPT image generation, in the owner's conversation | OpenAI C2PA in every v01 file in the handoff `inbox/` | 2026-11-28, 14:40–15:04Z |
| salwa, amani, ines v02 (skin correction) | Supplier package "Launch Blockers". README: "localized skin recolouring" of v01 | No C2PA (stripped by the supplier's processing). Same illustration as v01 | Not recorded |
| ari v02 (replacement) | Supplier README: "newly generated whole-character replacement" | No C2PA | Not recorded |
| Omar edits, v01 (8 hairstyles, 6 outfits, 5 glasses, beanie, cap, Elite cap, studs, headphones): 24 files, delivered with descriptive names | ChatGPT image editing of `omar-3d.png` | OpenAI C2PA in all 24 | 2026-11-28T22:01Z to 2026-11-29T11:04Z |
| Elite varsity, Podium jacket, Podium medal and Champion coat v02; laurels ×3 | Supplier package. README: "built using the exact source image and mask-clipped compositing"; the cape panels were "extracted from the earlier generated costume art" | No C2PA. Built from ChatGPT output and the production base | Not recorded |
| Everything under `assets/avatar-v2/illustrated/` | Derived offline in this repository by `scripts/art-intake/*` (registration, masking, recolour, WebP) from the files above | Scripts in git. No network, no AI at build time | 2026-11-28 to 29 |
| Comic (`*-ink.png`) and other V6 styles | Imported with V6 (`ad9c74c`). No metadata found | **Unknown** | Unknown |

Not recorded anywhere:
- the per-image prompts;
- the conversation link;
- the account and plan used.

The handoff README says individual generation dates and owner
review/licensing approval "are not independently recorded".

## 3. What is shipped vs what the code declares

`catalog.PROVENANCE` (`generatedByAI: false`) and the "Provenance and
licensing" section of `character-v2.md` describe **only** the procedural SVG
engine (`render.js`). They are accurate for that engine. They are **not** a
statement about the illustrated library: the illustrated library is
AI-generated (section 2). Do not quote them for the illustrated art.

## 4. Processing history (offline, in this repository)

There was no further image generation after the handoff. Every transformation
of the ChatGPT output above is deterministic code in `scripts/art-intake/`,
run locally in headless Chromium canvas:

- registration (scale and offset) to the production base;
- slot masks;
- difference extraction;
- solid-hat silhouettes and hair cuts;
- material recolours;
- brow and jaw protection;
- WebP encoding.

The owner visual review of 2026-11-29 changed only these scripts and their
outputs (`docs/design/visual-review-2026-11-29.md`).

## 5. Applicable terms

The ChatGPT output was produced under the OpenAI Terms of Use
(https://openai.com/policies/terms-of-use/). This record does not interpret
those terms or state that they permit any particular use. The owner confirms:
- which version applied on each generation date;
- the account type;
- that university display, modification and public web use are permitted.

The C2PA signatures were not cryptographically verified, and no third-party
approval exists.

## 6. Owner to complete before staging

Nothing below is filled in, deliberately.

- [ ] Licence basis for ChatGPT output used for university display,
      modification and public web use. Confirm the provider terms in force on
      the generation dates, and the account type.
- [ ] Origin of the Comic (`*-ink`) artwork and other V6 styles.
- [ ] Human review for likeness, symbols and stereotypes. Record per image
      or per batch, with reviewer and date. The approval sheet is
      `evidence/rc-2026-11-29/08-cast-approval.jpg`.
- [ ] Ari v02 identity: a new face, T7 deep skin per plan, silver hoops
      (the plan says gold).
- [ ] When approved: set `status` and `provenance` in
      `art-intake/registry.json` (git-ignored workspace), then run
      `node scripts/art-intake/intake.mjs status <key> approved`.
- [ ] Release gate: owner approval of the four corrected character portraits
      (Salwa, Amani, Ines, Ari) and of this release candidate after the
      second acceptance review. The blazer and overshirt remain deferred.

## 7. Owner visual acceptance (2026-12-07)

The owner accepted the Character Studio V1 checkpoint (`c526f1e`, tag
`checkpoint/character-studio-v1`). **Visually** accepted were:

- the current V1 cast: 24 characters as shipped at the checkpoint;
- Ari's v02 replacement appearance;
- the four reward deliveries of 2026-12-06 (Leo, Jude and Mira Podium medal;
  Tariq Elite varsity);
- the final visual review package (`AA_Final_Quality_Review.zip`, 79 files).

**This is visual product acceptance only.** It is not a licence, legal or
usage-rights approval, and it does not complete the licence items in
section 6.

## 8. Remaining provenance issues (not resolved by section 7)

| # | Issue | Affects |
|---|---|---|
| R1 | No licence basis recorded for ChatGPT output used for university display, modification and public web use (section 5): terms version, account type | All 3D and illustrated art, including the V1 cast and the reward deliveries |
| R2 | C2PA signatures present but **not cryptographically verified** (no C2PA tool) | The family sheet, v01 characters, Omar edits and the 2026-12-06 deliveries, whose files carry OpenAI C2PA text ("ChatGPT", `gpt-image`, `trainedAlgorithmicMedia`) |
| R3 | Supplier-processed files have no metadata (C2PA stripped): Salwa, Amani and Ines v02 and Ari v02, the reward v02 pieces and the laurels | Generation chain asserted only by the supplier README |
| R4 | Per-image prompts, conversation link and account are not recorded | All AI-generated art |
| R5 | Human review for likeness, symbols and stereotypes is not recorded per image, with reviewer and date. Section 7 is the owner's visual acceptance, not this review record | All characters |
| R6 | **Comic Original (`*-ink.png`) origin unknown**: see section 9 | The 9 original characters' Comic family |

## 9. Comic Original artwork: investigation (2026-12-07)

**Facts found:**

- **Files:** nine `assets/characters/<key>-ink.png` files (omar, mariam,
  youssef, amara, tariq, habiba2, malek, nour2, zein), imported with V6 in
  `ad9c74c` (2026-11-15).
- **Embedded metadata:** none. There is no C2PA, no OpenAI or ChatGPT
  string, and no creator or software tag.
- **Earliest copy:** the V4 director prototype
  (`~/Downloads/Academic_Arena_V4_Visual_Prototype.zip`). Its
  `assets/omar.png`, dated 2026-11-12, is byte-identical to today's
  `omar-ink.png`.
- **What the V4 README says:** the demo artwork "consists of newly
  generated illustrative assets". It says it does not use screenshots or
  copyrighted characters from Snapchat, Bitmoji or Duolingo.
- **What it does not say:** the generator, the account and the terms.
- **The other eight:** they first appear in the V5 prototype (2026-11-12 to
  2026-11-14). The V6 README calls the style "director-approved comic-style"
  and also gives no generator.
- **Conclusion:** the usage rights **cannot be established** from the
  repository or the local packages. They are "generated" by an unnamed tool,
  probably the same ChatGPT workflow, but that is not evidenced.

**Where it is live today (already in production since V1):**

- **Classic studio:** the default style is `ink` (`assets/app.js`).
- **Saved data:** `family` and `avatar_family` columns accept
  `'ink' | 'cartoon3d'`. Campus Wins snapshots fall back to `'ink'`.
- **Public boards:** these draw `cartoon3d` for non-personalized rows, and
  the student's saved family for personalized rows.
- **Not used by Character Studio V1:** the V2 studio uses the 3D/illustrated
  library only.

**Recommended safe release treatment (owner decision; not implemented,
because the Character Studio is frozen):**

1. **Keep all data.** Do not delete or rewrite any stored `ink` value. It
   stays valid in every check constraint, so a saved choice can be shown
   again if the rights are later established.
2. **Display-time substitution.** Draw `ink` as the same character's 3D
   Cartoon art (`familyFor()` already does this for the 15 Comic-deferred
   characters). The change is frontend-only and reversible by redeploying.
3. **Offer it to no one new.** Remove "Comic Original" from the Classic
   style picker and set the default to `cartoon3d`.
4. **Ship no unused files.** Drop the `*-ink.png` and `*-face.png` (Comic)
   files from the production build, so that unlicensed files are not
   served. Keep them in git history and in the backup.
5. **Reconcile the documents.** This conflicts with the CLAUDE.md
   non-negotiable "Preserve the approved UI: … Comic and 3D Cartoon avatar
   families". It needs the owner's explicit decision, and the CLAUDE.md
   wording should then be updated.

If the origin is later confirmed (for example the original generation
conversation) and the licence basis R1 covers it, nothing needs to be undone
except step 2.
