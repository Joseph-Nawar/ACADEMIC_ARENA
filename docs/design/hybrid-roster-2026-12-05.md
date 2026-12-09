# Hybrid roster migration, recolour and coverage (2026-12-05)

Branch `art/hybrid-pilot` (local; nothing pushed, merged, deployed or migrated). Demo: `http://127.0.0.1:8789/`.
Omar keeps his modular implementation. The previous RC stays on `:8788`.

## What changed

- **23 characters are hybrid** (all but Omar): each look is one complete, approved illustration derived once from its
  1254 px original (920 px studio, 320 px thumb, 320 px portrait crop). 184 looks in total, generated from the intake
  inventory by `scripts/hybrid/gen-looks.mjs`, reviewed by contact sheet; quality gate
  (`scripts/hybrid/verify.mjs`): max RMSE 3.35, 0 holes, 0 spill, no new islands.
- **Colours are material patches, not flattened copies.** Per look and per material (garment, headscarf) a transparent
  WebP holds only the recoloured pixels of that exact picture (alpha = soft mask) in three profiles (920 / thumb / portrait);
  it is drawn over the complete look. Garment and headscarf colours therefore combine freely with no stored
  combination (verified: over(patch, look) equals the direct recolour, max error 1; 0 pixels change outside the mask;
  masks never overlap). Pilot comparison with flattened variants: a patch is 3-50 KB (avg 22 KB over 615 files) against
  a full 920 px picture per colour combination; storage grows with the sum of colours, not the product. Cost at runtime
  is one extra `<image>` per active colour, no canvas work.
- **Coverage:** garment colours on **30 looks (150 patches)** across 20 characters; headscarf colours on **11 looks
  (55 patches)**: Habiba2 (native, blazer, cardigan, draped, sport, hoodie) and Amani (blazer, draped, sport, wrap, hoodie).
  Both can be chosen on the same look (e.g. Habiba2 native: jacket and hijab each recoloured, verified in the rendered studio).
  Habiba2's neck wrap keeps a rust fold on some colours (documented, not tuned further).
- **Hair colour: not shipped.** After the bounded attempt the hair masks leaked onto shoulders and bags (Ari, Malek, Rami,
  Youssef, Hassan reviewed on sheets) and Jude's copper hair is indistinguishable from skin. Per the brief the hair stays
  in its original colour; the patch schema and resolver already support `hairColor` when a clean mask exists.
- **Restricted after review (kept in original colour):** denim, cream cardigans, pale sage hoodie, olive overshirts, Tariq's
  burgundy sweater, Nour2's sweater, Zahra's blazer, Ines's hoodies; scarf on Amani native/cardigan (patterned wrap, leak)
  and Salwa (cuff leak). Reasons are in `scripts/hybrid/colours.json` (`restricted`).
- **Resolver:** `headwear` is a matched field where a character has headscarf looks; hair is ignored where a covering
  hides it; an outfit drawn in another colour than the one held switches to that colour **with a notice** (no greyed
  outfit cards); unprepared colours do not fit (never tinted at runtime).
- **Source resolution, stated precisely.** Every non-native look (all 184 minus the 23 natives = 161) is derived from an
  original 1254 px picture. The native appearance of 13 characters is also high resolution (recovered by registering the
  original delivery to the shipped native with a widened search; accepted only when residual < 22 and silhouette
  difference <= 3.5 %): Leo, Mira, Rana, Ines, Hassan, Jude, Dina, Kofi, Rami, Salwa, Sara, Tobi, Zahra. Amani and Ari
  were tried and rejected (do not register). **Eight characters have no local original and keep a 418 px native:** Mariam,
  Tariq, Zein, Youssef, Amara, Habiba2, Malek, Nour2. No regeneration or generative upscaling was used.
- **Studio:** a hybrid character starts from its own native picture (earlier choices are no longer carried across
  characters, which had picked unrelated looks).

## Coverage matrix

| character | looks | hairstyles drawn | outfits drawn | hair-only looks | outfit-only looks | headscarf looks | colour pictures (incl. base) | additive neck | Elite | Podium | Champion | native |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
looks 184 colourLooks 30 colourPics 180
| ines | 10 | 4 | 4 | 3 | 2 | - | 6 | medal | look:reward-varsity | look:reward-medal | reward-coat | high |
| leo | 6 | 4 | 4 | - | - | 1 | 6 | elitepin | additive Elite pin | scene+badge only | reward-coat | high |
| mira | 6 | 4 | 4 | - | - | - | 6 | elitepin | additive Elite pin | scene+badge only | reward-coat | high |
| mariam | 10 | 4 | 5 | 3 | 3 | - | 30 | medal | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| jude | 6 | 4 | 4 | - | - | - | 12 | elitepin | additive Elite pin | scene+badge only | reward-coat | high |
| tariq | 6 | 4 | 4 | - | - | - | 6 | medal | scene+badge only | additive medal | reward-coat | 418 px |
| amani | 10 | 1 | 5 | - | 3 | 3 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| amara | 6 | 4 | 4 | - | - | - | - | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| ari | 10 | 4 | 5 | 3 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| dina | 10 | 4 | 5 | 3 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| habiba2 | 9 | 1 | 5 | - | 3 | 2 | 24 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| hassan | 8 | 3 | 4 | 2 | 2 | - | 18 | - | look:reward-varsity | look:reward-medal | reward-coat | high |
| kofi | 6 | 4 | 4 | - | - | - | 6 | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| malek | 10 | 4 | 5 | 3 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| nour2 | 6 | 4 | 4 | - | - | - | - | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| rami | 6 | 4 | 4 | - | - | - | 6 | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| rana | 9 | 1 | 4 | - | 2 | 3 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | high |
| salwa | 9 | 1 | 5 | - | 3 | 2 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| sara | 8 | 1 | 4 | - | 2 | 2 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| tobi | 9 | 3 | 5 | 2 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| youssef | 6 | 4 | 4 | - | - | - | 6 | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| zahra | 9 | 3 | 5 | 2 | 3 | - | - | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| zein | 9 | 3 | 5 | 2 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |

Independent Hair/Outfit categories appear only where verified single-attribute pictures exist (Ines, Mariam, Ari,
Dina, Hassan, Malek, Tobi, Zahra, Zein for hair; most of the rest for outfit). Characters drawn as combined looks
(Leo, Mira, Jude, Tariq, Amara, Kofi, Nour2, Rami, Youssef) offer complete looks only, with no manufactured
combinations. Elite, Podium and Champion scenes and badges are universal for every character.

## Payload and storage

Image payload to select a character is about 22-68 KB; the Colours tab adds 3-50 KB per colour chosen. Roster on disk:
48 MB under `assets/avatar-v2/illustrated` (patches 13.7 MB); a student loads one character at a time.

## Colours tab and UI

Tabs: Character, Looks, Hair, Outfit, Headscarf, Colours, Extras, Scene & badge. A tab appears only when it offers more than
one fitting value. Colours shows "Outfit colour" and "Headscarf colour" swatches; choosing an outfit that exists only in one
colour switches colour with a notice; nothing changes a student's hairstyle or outfit silently. Omar keeps his own studio.

## Reward artwork requests: delivered (2026-12-06)

The four requested pictures (Leo, Jude, Mira Podium medal; Tariq Elite varsity) were supplied and ingested mechanically
(`nativefit.mjs --deliveries`, then `compile.mjs`). Registration residual 11.3 / 14.3 / 15.9 for Leo / Jude / Mira; Tariq 61.7
(expected: the jacket replaces the hoodie, so most of the garment differs from the native used for registration; the
picture is used whole, so this only affects alignment and was reviewed on a contact sheet). Each look has its own tier
entitlement (`neck.medal`, `top.varsity`); locked until the matching verified finish, save blocked until earned, Champion items stay locked.

## Not done, by decision

18 alternative hair/outfit pictures and 17 native regenerations (deferred by the owner); hair recolour (masks unclean).
