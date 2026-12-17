# Approvals before any real use

None of these is given. Nothing in the repository records institutional approval, and every artwork entry reads
"provisional". Real attendance processing is prohibited until the university authorises it.

## Institutional checklist

Each needs a named approver, a date and a written reference. The institution decides; nothing here presumes the answer.

| # | Decision | Question to answer | Current provisional behaviour | Signed |
|---|---|---|---|---|
| 1 | Attendance processing | May registers be processed for this purpose, on what legal basis? | only fictional data | ☐ |
| 2 | Derived private progression | May each student be shown XP, tiers and mission states derived from it? | private to the student | ☐ |
| 3 | Student privacy notice | What are students told, where, and can they object or opt out? | no notice written | ☐ |
| 4 | Participation export | Which export, per session or weekly counts, with which opaque student reference, held by whom? | two CSV contracts; no institutional format assumed | ☐ |
| 5 | Progression policy | Are the XP values, weekly mission level (80 %) and tier thresholds accepted? | policy version 2, provisional | ☐ |
| 6 | Late enrolment | How is a student who joins late measured? | own weeks, never fewer than half | ☐ |
| 7 | Grace week | How many, if any? | one per season | ☐ |
| 8 | Retention | How long are participation records and history kept, and who deletes them? | kept indefinitely; no automatic deletion | ☐ |
| 9 | Artwork use | May this AI-generated artwork and the university colours be used publicly? | provisional | ☐ |
| 10 | Pilot scope | Which cohort and module, which season dates, who runs imports and corrections, what is the appeal route? | none | ☐ |

## Owner approval of the ten seasonal rewards

The database refuses to open a non-synthetic season until the policy and **all ten** rewards, including the two
titles (approval of their wording), have an owner-recorded approval. Tests cover none, policy only, nine of ten and all.

| Tier | Reward | Item key | Master SHA-256 (start) | Approved |
|---|---|---|---|---|
| 1 | Kickoff | `rise.title.kickoff` | text only | ☐ |
| 2 | Spark Crest | `rise.emblem.spark-crest` | `dee93d8ba74a` | ☐ |
| 3 | Night Laps | `rise.scene.night-laps` | `f610bb23be07` | ☐ |
| 4 | Showing Up | `rise.title.showing-up` | text only | ☐ |
| 5 | Relay Frame | `rise.frame.relay` | `42beaaa0c5eb` | ☐ |
| 6 | Sunrise Stadium | `rise.scene.sunrise-stadium` | `c91653237594` | ☐ |
| 7 | Velocity | `rise.accent.velocity` | `ba7fb944a9a4` | ☐ |
| 8 | Ridgeline Crest | `rise.emblem.ridgeline-crest` | `3aac68175c03` | ☐ |
| 9 | Ascent Champion | `rise.banner.ascent-champion` | `9ddd0352c26e` | ☐ |
| 10 | The Summit | `rise.scene.the-summit` | `7f25658f07e1` | ☐ |

Also look at, though the database does not gate them: the five zones, the warm-up scene and the season insignia.

### Approval is for exact files

The database records an approval against a reward's key only. The **revision** closes that gap: a hash of the master's
hash and every served file's hash (for a title, its wording). `rise/art/approvals.json` records the revision and hashes
that were reviewed; it is empty. `scripts/rise-release-check.mjs` fails when an approved reward's files or wording have
changed since. The unit tests run it on every change, and `scripts/release-production.mjs` refuses to verify, migrate
or deploy while it fails.

### Workflow, only after the checklist allows it

1. Print the current revisions: `node scripts/rise-release-check.mjs --list`.
2. Review each reward in the running app (Collection, Season gear, reveal) on a phone and a computer.
3. For each reward accepted, add an entry to `rise/art/approvals.json` with `item`, `revision`, `masterSha256` and
   `outputs` exactly as printed, plus `reviewedBy`, `reviewedOn` and a written `reference`. Commit and review it.
4. As the database owner, record the same approval. The reference (3 to 120 characters) must contain the printed
   `rev:` token:

```sql
select app_private.operator_approve_rise_artwork('<item key>', 'rev:<12 characters>, <approver>, <date>');
select app_private.operator_approve_rise_policy('rise-provisional', 2, '<approver>, <date>, <reference>');
```

5. **Immediately before opening a real season**, export the database's approvals and check them against the artwork:

```sql
select coalesce(json_agg(json_build_object('item_key', item_key, 'reference', reference)), '[]')
from app_private.rise_artwork_approvals;
```

```bash
node scripts/rise-release-check.mjs --require-all --database approvals-from-database.json
```

It must report that every reward's current artwork is approved. The Staff Desk then reads "Artwork approved: 10 of 10".

If artwork changes, delete its database row
(`delete from app_private.rise_artwork_approvals where item_key = '<key>';`), remove its entry from the file and review
again. **The limit of this guard:** the database itself cannot see file bytes, so step 5 is a required release step,
not something the server enforces. Ownership, entitlements and XP never depend on the file.
