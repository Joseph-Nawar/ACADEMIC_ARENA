# Removing the artwork masters from the unpublished history

**Status: not run.** It waits for a backup location on a second physical disk. Everything else, including a rehearsal
in a disposable clone, is done. Until then the 15 masters (33 MB) are still in this branch's local history, so **do not
push yet**.

## Rehearsal (2026-12-14, disposable clone; the real branch was not touched)

| | |
|---|---|
| Original tip rehearsed | `01f2575` |
| Rewritten tip in the clone | `00b90d7` |
| Commits after `b804879` | 12 before and 12 after |
| Difference between the two tips | 15 deleted files, all masters |
| Master objects reachable in a fresh clone of the rewritten branch | none |
| Branch objects since `b804879` | 35.8 MB before, 3.3 MB after |
| Production and demo builds | byte-identical (2172 and 2174 files) |
| Fresh clone without masters | tests 304 pass, 1 unavailable; secret scans pass |
| Pipeline with masters restored from the archive | reproduced the committed artwork |
| Original branch from the Git bundle | restored, all 15 masters, `fsck` clean |

The test bundle was written to the same disk, which is **not** a backup. No verified backup on a second disk exists.
Later commits change both tips; record the real ones after the run.

## Scope

Only `rise/art/masters/`, added in one commit (the Batch 4 artwork integration) after `b804879` and never changed.
Only `feature/arena-rise` is rewritten, from that commit on; `b804879` and everything before it, `main`, tags and other
branches keep their hashes. No published reference is involved.

## How to run it

The script (`rise-history-cleanup.sh`, kept with the review evidence, outside the repository) takes the backup folder:

```bash
bash rise-history-cleanup.sh "/Volumes/<drive>/arena-rise-backup"
```

```bash
bash rise-history-cleanup.sh "/Volumes/<drive>/arena-rise-backup" --apply
```

It stops unless: the branch is absent from `origin`; the tree is clean; the folder is on another physical disk (or
`--approved-location` is given for a location the owner approves); the artwork archive matches its recorded hash and
the intake manifest. It then writes a Git bundle and a copy of the archive there, restores the bundle to prove it, and
rehearses in a disposable clone. With `--apply` it rewrites the branch with `git filter-branch`, checks that only the
15 files left and no other reference moved, and restores the masters into the ignored folder.

## Afterwards

- Run the full verification again: every commit from the artwork integration on has a new hash. Record the old and new
  tips here and in the release plan.
- Push only this branch, by name. Never `--all` or `--mirror`, which could send the backup references.
- Old commits stay under `refs/original/` and in the reflog. Leave them.

## Undo

On a clean tree, `git reset --hard refs/original/refs/heads/feature/arena-rise`, or fetch from the bundle.

## Accepted consequences

CI and fresh clones cannot check the master files themselves. Commits between the artwork integration and the test
change fail the old master test if checked out one by one.
