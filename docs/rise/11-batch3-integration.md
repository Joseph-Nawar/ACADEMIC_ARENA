# Batch 3 integration contract

## Endpoints (same origin, `__Host-` session cookie, students only)

| Request | Response |
|---|---|
| `GET /api/me/rise` | the object below, or `{"state":"unavailable"}` while `rise_student_view` is off |
| `PUT /api/me/rise/equip` `{slot, item}` (`item: null` clears) | 204; 403 `item_not_owned`; 409 `rise_unavailable` |
| `POST /api/me/rise/receipts` `{ids:[…1..50]}` | `{acknowledged}`; repeating returns 0 |

Writes need the `X-CSRF-Token` header. Errors are `{error}` with the codes above, `invalid_request`, `unauthorized`,
`forbidden` or `request_rejected`.

```
state      "none" (no season for this student) | "pending" | "open" | "closed"
updating   true while this student's figures are queued
season     {key, title, synthetic} | null
lifetimeXp
progress   {xp, tier 0..10, xpToNextTier|null, complete, momentum{current,best,provisional|null,graceAvailable},
            awaitingVerification, correctedAt|null, updatedAt} | null
weeks[]    {week, label, attendance, quiz, workshop}: "met" | "not-met" | "pending" | "not-applicable"
track[]    {tier, item, slot, label, owned, artApproved}
owned[]    {item, slot, label}
loadout    {slot: item}
receipts[] {id, item, slot, label, earnedAt}     (empty while rise_notifications is off)
history[]  {key, title, xp, tier, complete, bestMomentum}
achievements[] keys
```

A suspended account cannot sign in, so there is no suspended state in the response. Never add client-side arithmetic
that reconstructs attendance. Ownership never depends on seeing or acknowledging a reveal.

## Reward slots (art not yet made)

| Tier | Item | Slot |
|---|---|---|
| 1 | `rise.title.kickoff` | title |
| 2 | `rise.emblem.spark-crest` | emblem |
| 3 | `rise.scene.night-laps` | scene |
| 4 | `rise.title.showing-up` | title |
| 5 | `rise.frame.relay` | frame |
| 6 | `rise.scene.sunrise-stadium` | scene |
| 7 | `rise.accent.velocity` | accent (animated) |
| 8 | `rise.emblem.ridgeline-crest` | emblem (premium) |
| 9 | `rise.banner.ascent-champion` | banner |
| 10 | `rise.scene.the-summit` | scene (grand reward) |

All universal (no character-specific art), none approved, none reusing leaderboard collection art. The Batch 1
prototypes' cap and jacket are **not** in the inventory. Students must be able to see and use what they equip.

## Design decisions recorded from the owner

- My Arena follows direction A (Athlete's Journey); Arena Pass follows B (The Circuit); The Collection follows C
  (Champion's Vault). One language: A's sports editorial type, deep teal, cream, gold, restrained red.
- The prototypes are approved as structure, not final visuals.
- Keep A's large character hero and next-reward ticket; improve the mobile hero hierarchy and the Arena Pass button.
- Replace The Circuit's simple vector scene with a premium illustrated sports world; add "jump to current checkpoint"
  and accessible reward inspection.
- Combine C's collectible display cases with its season history.
- Reward reveals: cinematic, short, dismissible, with a reduced-motion form.
- Use the existing approved character artwork. No test controls or simulation in production.
- Update name "Rise"; Season 01 provisionally "Ascent".
