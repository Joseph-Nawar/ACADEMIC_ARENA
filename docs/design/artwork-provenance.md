# Artwork provenance record (illustrated 3D library, 2026-11-29)

> **Release status (2026-12-08):** completed for the Character Studio V1
> release from the evidence that exists. §10 records the applicable OpenAI
> terms, §11 the bounded visual review, §12 the Comic retirement that was
> implemented, and §13 the limitations that remain open. This is a factual
> record, **not legal advice, not third-party rights clearance and not
> university approval** for any new public disclosure.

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

**Release treatment (recommended 2026-12-07; owner-approved and implemented
2026-12-08, see §12):**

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

## 10. Applicable OpenAI terms (consulted 2026-12-08)

**What is established:** the owner states that the new illustrations were
generated with ChatGPT as fictional characters, and that later edits were
based on those illustrations. The embedded C2PA text in §1 is consistent
with that.

**Versions in force on the generation dates (2026-11-12 to 2026-12-06):**
both pages below were current when consulted and pre-date every generation
date, so they were in force throughout.

| Version | URL | Date | Applies to |
|---|---|---|---|
| Rest of world | https://openai.com/policies/terms-of-use/ (same text as `/row-terms-of-use/`) | Effective 2026-01-01 | Users outside the EEA, Switzerland and the UK; contracting party OpenAI OpCo, LLC |
| Europe | https://openai.com/policies/eu-terms-of-use/ | Updated 2026-01-16 | Residents of the EEA and Switzerland (OpenAI Ireland Ltd) and the UK (OpenAI OpCo, LLC) |

Which of the two governed depends on the account holder's residence, which is
**not recorded** (see §13, L2).

**The output-ownership provision (same substance in both versions):**

- As between the user and OpenAI, the user keeps the rights in Input and owns
  the Output.
- OpenAI assigns to the user all its right, title and interest in Output,
  **"if any"**, and only to the extent permitted by applicable law.

**Its limitations, as stated in the terms:**

1. **It is a contract between the user and OpenAI only.** It transfers
   whatever rights OpenAI has. It does not say that Output is protected by
   copyright, and it does not grant anything on behalf of third parties.
2. **Output may not be unique.** Other users may receive similar output, and
   the assignment does not cover their output.
3. **The user is responsible for Content.** Use must not infringe or violate
   anyone's rights, and must comply with applicable law and the Usage Policies
   (https://openai.com/policies/usage-policies/).
4. **Output may not be represented as human-generated.** Nothing in this
   repository or the site says the art is hand-drawn. The site should not
   claim it is.
5. **No warranty of non-infringement.** The rest-of-world terms provide the
   Services "as is" and disclaim warranties, including non-infringement. The
   EU terms instead promise reasonable skill and care, preserve statutory
   rights, and put business use under a separate addendum.
6. **Business-use indemnity.** Organisations using the Services indemnify
   OpenAI against third-party claims arising from their use and Content.
   Whether the owner's use counts as business use is not recorded.

**What this does and does not establish:**

- **It does** establish that, contractually, OpenAI claims no ownership of
  the ChatGPT output and assigns any rights it has to the account holder.
- **It does not** establish:
  - that any copyright exists in the art;
  - that the art is free of third-party rights;
  - which terms version governed;
  - the university's permission to display it.

## 11. Bounded visual review (2026-12-08, Claude, for the release)

**Scope:**

- the 24 shipped 3D characters (`assets/characters/*-3d.png`);
- the 55 reward looks (coat, medal, varsity, Podium medal, Elite varsity),
  reviewed as contact sheets;
- the Salwa, Amani, Ines and Ari v02 portraits
  (`evidence/rc-2026-11-29/08-cast-approval.jpg`);
- magnified crops of every prop that could carry text or a logo: Salwa's
  robot kit, Mira's and Jude's headphones, Jude's laptop stickers, Dina's
  books, Kofi's sketchbook, Hassan's cup, Leo's camera, Rana's varsity letter,
  and Nour2's T-shirt graphic.

It is a visual check by an AI reviewer at the shipped resolution. It is not
a legal, trademark or likeness search.

| Check | Result |
|---|---|
| Third-party branding | **None legible.** The cameras, cups, laptop, robot kit and books carry no brand name or recognisable logo. The varsity "A" with laurels is generic. Note: Jude's headphones carry a small gold circular emblem; it is illegible and not identifiable as any brand at shipped size. Recorded, not isolated. |
| Recognisable real-person likeness | **None identified.** Generic stylised 3D-cartoon faces. An AI reviewer cannot exclude a chance resemblance. |
| Inappropriate content | **None.** Fully clothed campus outfits, friendly poses, no weapons, gestures, text or symbols of concern. |
| Harmful stereotypes | **None observed.** Headscarf, vitiligo, prosthetic arm, crutches, cane and wheelchair characters are shown as everyday students, in the same poses and reward outfits as everyone else. No caricatured features. Religious dress is limited to headscarves, by design (staff never auto-assign them). |

**No asset presents a genuine rights concern that warrants isolation.** The
only isolated artwork is the Comic family (§12), for its unknown provenance.

## 12. Comic Original retirement (implemented 2026-12-08, owner-approved)

The changes are in commit "Retire Comic Original…" on
`release/character-studio-v1`:

- **Display.** `familyFor()` returns `cartoon3d` for every stored family. A
  saved `ink` look draws the same character's approved 3D art everywhere:
  the studio, header, board, podium and Campus Wins faces.
- **Selection.** The Classic picker offers only 3D Cartoon, and new students
  default to `cartoon3d`. The single option shows as selected for a stored
  `ink` look. Opening and saving without choosing a style keeps `ink`
  unchanged.
- **Data.** Nothing is rewritten. `ink` stays valid in the browser
  (`data-access.js`), the BFF (`validation.js`) and every database
  constraint. At the 2026-12-08 read-only check, production holds 33 saved
  Classic looks, 26 of them `ink`, and staging holds 14, 6 of them `ink`.
- **Build.** `scripts/build.mjs` never ships `characters/<key>-ink.png` or
  `<key>-face.png`. `tests/frontend/build.test.mjs` asserts that none is in
  the bundle. The files remain in git and in the 2026-12-07 backup, for
  possible reinstatement if their origin is ever established.
- **CLAUDE.md** now names 3D Cartoon as the approved family.

## 13. Unresolved limitations (as of 2026-12-08)

| # | Limitation | Status |
|---|---|---|
| L1 | Per-image prompts, conversation links and generation metadata are not recorded for any ChatGPT image (R4). None has been reconstructed or invented. | Open; cannot be recovered from the repository |
| L2 | Account holder, account type (consumer or business) and residence, and so whether the rest-of-world or EU terms governed, are not recorded | Owner to record |
| L3 | C2PA signatures are not cryptographically verified (R2). No C2PA tool is installed, and none was downloaded for this release. | Open |
| L4 | Supplier-processed files (Salwa, Amani and Ines v02, Ari v02, the reward v02 pieces and the laurels) carry no metadata. Their chain rests on the supplier README (R3). | Open |
| L5 | No signed licence, model release or third-party clearance exists for any artwork; none is required by the OpenAI terms, and none is claimed | Recorded |
| L6 | Comic Original origin unknown (R6) | **Mitigated:** retired and not shipped (§12) |
| L7 | §11 is a bounded AI visual review. A per-image human review with reviewer and date (R5) is still the owner's record to make, if the university requires one. | Open |
| L8 | University approval for public display of the artwork and of students' chosen characters | Owner and university (CLAUDE.md) |
