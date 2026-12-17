# Participation data and import contracts

These contracts are implemented in the database (`202612130003`) with the reference model in
[imports.js](../../rise/engine/imports.js). Differences in the database: rows also carry the roster (`username`) kind,
unmatched rows are reported and left out only after confirmation, and a week in which an enrolled student had nothing
scheduled counts as reported and exempt (the reference model reads it as not reported). All fixtures are fictional.

## Which contract

| | A: session records | B: weekly aggregates |
|---|---|---|
| Use when | registers are kept per session **and** enrolment and timetable are reliable | only counts per student per week are available |
| Can tell "missing" from "absent" | yes | no |
| Can audit one session | yes | no |
| Excused / cancelled | per session | counts only |

Prefer A. B is a deliberate, limited fallback: it is **never** expanded into invented sessions, and a season uses one of
the two, not both.

## Columns (CSV, exact header, UTF-8, no quoting)

- **A** `season_id,teaching_week,session_id,student_ref,status,correction_reason`; key season, session, student.
  `status`: `attended`, `absent`, `excused`, `cancelled`, `unknown`.
- **B** `season_id,teaching_week,student_ref,attended_count,eligible_count,excused_count,cancelled_count,completeness,correction_reason`;
  key season, week, student. `completeness`: `complete` or `partial`. A partial week awards no attendance XP yet.
- **Activities** `season_id,teaching_week,activity_id,kind,student_ref,status,correction_reason`; key season, activity,
  student. `kind`: `quiz`, `workshop`. `status`: `verified`, `pending`, `void`.
- **Supporting (A only)** calendar `season_id,teaching_week,teaching,label`; schedule
  `season_id,teaching_week,session_id,course_ref,cancelled`; enrolment `season_id,student_ref,course_ref,from_week,to_week`.

Templates: `rise/fixtures/templates/`. Worked examples, including a correction, a refused correction, duplicates,
conflicts, an unmatched student, a week replacement and an invalid file: `rise/fixtures/examples/`
(regenerate both with `node scripts/rise-fixtures.mjs`).

## Meaning of each state

| State | Counts as eligible | Effect |
|---|---|---|
| attended | yes | earns |
| absent | yes | no XP; never negative |
| excused | no | leaves the week's denominator |
| cancelled | no | leaves the denominator |
| unknown | yes | week shows "awaiting verification" |
| missing (scheduled, no record; A only) | yes | same as unknown, never read as absent |

A week with nothing eligible is **exempt**: no penalty, momentum unaffected, and it leaves the season target.

## Import rules

1. **Parse** strictly; any structural error means nothing commits.
2. **Preview** lists creates, updates, removals, unchanged, duplicates, unmatched rows and errors.
3. **Commit** only the previewed revision (otherwise `preview_out_of_date`), with a named staff actor.
4. **patch** touches only the rows in the file. **replace** declares the file complete for its season and weeks; stored
   rows in scope that are absent are removed and become "missing".
5. Identical repeated rows are counted once; the same key with different values is an error.
6. Unmatched `student_ref`s are listed and must be acknowledged; they are never guessed or created.
7. Changing an already determined value needs a `correction_reason` (`register_error`, `late_evidence`,
   `excusal_approved`, `session_cancelled`, `identity_error`). Filling an `unknown`, `pending` or `partial` value does not.
8. Every create, update and removal is audited with before and after. Re-importing the last committed file changes nothing.

## Minimum data the institution must supply

| | Contract A | Contract B |
|---|---|---|
| Stable opaque student reference mapped to an account (mapping held operator-side) | required | required |
| Numbered teaching weeks and breaks for the season | required | required |
| Sessions with stable ids and cancellations | required | not used |
| Enrolment with start and end weeks | required | only the student's eligibility start week |
| Attendance | one status per session and student | attended, eligible, excused, cancelled counts |
| Completeness signal | from missing records | explicit column |
| Who may excuse, and when a week is final | required | required |
| Quiz and workshop participation | optional | optional |

No names, emails, student numbers, grades or scores belong in any of these files.
