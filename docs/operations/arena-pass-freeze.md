# Arena Pass: frozen for this release (2026-11-29)

**Owner decision:** Arena Pass and XP progression are deferred to a future
release. Elite, Podium and Champion leaderboard rewards are not affected:
eligibility, grants, ownership, reconciliation and server validation are
unchanged.

## What is frozen

| Surface | Frozen behaviour |
|---|---|
| Studio tabs | No ARENA PASS tab (`#v2-tab-pass` hidden). The panel never renders, and `renderPass()` is not called. |
| Keyboard | Arrow keys on the section tabs cycle only Create and Wardrobe. |
| Wardrobe | No Seasonal (Arena Pass) collection chip and no Seasonal items. Scholar items stay listed as "not active", as before. |
| Unlock and celebration | Unchanged. Arena Pass never granted anything. |
| Server | Unchanged. XP earning was never switched on. The Seasonal collection stays `inactive` in the catalogue, the database has no XP source, and the reward rules grant only Elite, Podium and Champion. |

## What is kept intact

- The UI code in `assets/studio-v2.js`: `renderPass`, the pass markup in
  `index.html`, and the styles.
- Catalogue entries: the `seasonal` collection, `headwear.circuitcap`,
  `top.circuithoodie`, `back.circuitpack`, `backdrop.circuit` and
  `sticker.circuit`, with their allowlists.
- Database support from the B2/B3 migrations: entitlements, reward events and
  feature switches. Nothing was migrated or deleted.
- Any saved look or entitlement that references a Seasonal item is untouched.
  Validation is unchanged.

## How the freeze works

The switch is `ARENA_CONFIG.arenaPass`. `scripts/build.mjs` writes it into
`assets/runtime-config.js` as `false` for every build mode. The studio reads it
once (`PASS_ENABLED`):

- it hides the tab and panel;
- it limits the section list to Create and Wardrobe;
- it filters Seasonal items out of the Wardrobe.

Because the value is fixed at build time, no URL, local storage key or
browser state can turn it on. There is no hash routing to the section.

## Re-enabling (future release; owner approval required)

1. Approve the XP earning rules and the Seasonal reward policy.
2. If XP is to be earned server-side, add a **new** migration for the XP
   tables, rules and a server feature switch, then add the matching pgTAP and
   live tests. Never edit a merged migration.
3. Set `arenaPass: true` in `scripts/build.mjs`, or derive it from the server
   feature switch through `/api/public/features`.
4. Restore the browser assertions in `tests/browser/v2-character-studio.spec.mjs`
   and `tests/browser/b2-character-server.spec.mjs` that expect the tab, the
   tiers and the "isn't switched on" banner. They are replaced today by
   freeze assertions. Then run:

   ```bash
   npm test
   npm run test:browser
   npm run test:browser:webkit
   npm run check:security
   ```

5. Follow the normal staging and production gates.
