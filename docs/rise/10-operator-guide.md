# Staff and operator guide

Fictional data only until the institution approves. The Rise section of the Staff Desk appears for publishers and
administrators (with authenticator) only while `rise_import` is on.

## Roles

| Action | Publisher | Administrator |
|---|---|---|
| See overview, download templates, preview, commit new data, finish processing | yes | yes |
| Create, open, close, archive seasons; weeks; roster, schedule, enrolment; finalise; recalculate | no | yes |
| Change already verified data (with a reason) | no | yes |

## Workflow

1. **New season**: code, title, weeks, break weeks, "by week" or "by session".
2. **Roster** (`student_ref` + Arena username). `student_ref` must be an opaque reference made for Rise, **never a
   university number**. Keep the reference list on the operator's device.
3. By session only: **schedule**, then **enrolment**.
4. While it is a draft, weeks can be changed under "Teaching weeks and finalising". Then **Open season**.
5. **Attendance** and **quizzes and workshops**: download the template, fill it, **Preview**, read the effect, commit.
   "Add and update" touches only listed rows. "Replace chosen weeks" treats the file as the whole truth for those weeks
   and removes what it omits.
6. **Finalise** each week: "Check week" shows how many students have incomplete data; those stay pending. Refused when
   more than half are incomplete.
7. Correct by importing the right value with a `correction_reason`: `register_error`, `late_evidence`,
   `excusal_approved`, `session_cancelled`, `identity_error`.
8. **Close**, later **archive**. Neither can be undone.

Spreadsheet export: exact header, comma separated, no quotes, lowercase codes, at most 5,000 rows. No institutional
spreadsheet format has been assumed; a converter must produce these columns.

## Switches (database owner only)

No migration turns anything on. Enable in this order with `app_private.operator_set_feature_flag(flag, true)`.

| Switch | Needs | On | Off |
|---|---|---|---|
| `rise_import` | | staff section and all staff functions | staff surface closed, including processing; data kept |
| `rise_progression` | | XP, tiers, momentum calculated | imports are stored and queued, nothing recalculated |
| `rise_rewards` | progression | new rewards granted | no new grants; owned items stay; corrections still revoke |
| `rise_student_view` | | My Arena, Arena Pass, The Collection, Season gear, equip | those disappear and the app is as before; nothing is deleted |
| `rise_notifications` | rewards, student view | unlock reveals listed | no reveals; ownership unaffected |

## Rollback

| Problem | Do |
|---|---|
| Wrong data imported | correct with a new import and reason |
| Calculation looks wrong | switch off `rise_student_view` and `rise_rewards`; fix; **Recalculate everyone** |
| Stop everything | switch off in reverse order: notifications, student view, rewards, progression, import |
| A reward granted by mistake | `app_private.operator_grant_rise_item(username, item, ref, true)` removes a staff grant; participation rewards follow corrected data |
| Database loss | encrypted backup and restore ([runbook](../operations/backup-restore.md)); switches come back off |

Turning a switch off never deletes records, XP, rewards or equip choices. There is no down-migration.

## Housekeeping (database owner)

`app_private.operator_purge_expired_rise_previews()` removes abandoned import previews;
`app_private.operator_rise_retention_report()` shows counts. See [13-retention.md](13-retention.md).

## Real seasons

A non-synthetic season cannot open without an owner-recorded policy approval and artwork approval for every reward
(`operator_approve_rise_policy`, `operator_approve_rise_artwork`). Synthetic seasons open only where the database allows
fictional accounts (`runtime_controls.allow_fictional_account_lifecycle`), which must stay off on a hosted production
project.
