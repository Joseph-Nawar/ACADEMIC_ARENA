# Removing the artwork masters from the unpublished history

**Status: done on 2026-12-15, before the first push.** The owner waived the second-disk backup requirement, so the
recovery copies are **local only**: a Git bundle and the artwork archive in a folder outside the repository, plus a
local reference `refs/recovery/arena-rise-before-cleanup`. They protect against a bad rewrite, **not** against loss of
this computer's disk. Keep the archive and bundle somewhere else too when you can; the script still demands a second
physical disk by default (`--local-backup-authorized` is the explicit waiver).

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

## Result

| | |
|---|---|
| Original tip | `4ea9402` |
| Rewritten tip | `4e3c115` (later commits add documentation only) |
| Commits after `origin/main` (`47cb18f`) | 37 before, 37 after; order, messages, author and committer dates and identities identical |
| Commits whose hash changed | 13 (the artwork integration and everything after it); the other 24 are unchanged |
| Master objects reachable from the branch | none |
| Production and demo builds before and after | byte-identical (2172 and 2174 files) |
| Bundle SHA-256 | `7bd3cdd3359bd4e69786a4c65cdfb8b828d123bf66b45d7c3eac5dab5f2f95a2` |
| Artwork archive SHA-256 | `c585e58d7780aac3db1450ee8e332f623cd2c78d45a39d2029ac6d24f8d79c6f` |

The old commits remain locally under `refs/original/` and `refs/recovery/`; those are never pushed. Hash mapping of the
changed commits:

| Original | Rewritten |
|---|---|
| `3fdc004` | `8cf5b78` |
| `9cb9723` | `03b20a6` |
| `92d8f88` | `5fe4c05` |
| `f223666` | `6101c99` |
| `177fa4a` | `848aece` |
| `65dbd2e` | `a594cfe` |
| `eeffef1` | `868ff66` |
| `c9b9235` | `ee426ee` |
| `1f4c2e9` | `f452731` |
| `029d682` | `a364770` |
| `d66e3f0` | `864c6d8` |
| `01f2575` | `00b90d7` |
| `4ea9402` | `4e3c115` |

## Attribution

All 37 commits are authored and committed as the repository owner's GitHub account using its GitHub-provided no-reply
address, which matches the account's numeric ID and the address on earlier merged work. No correction was needed, so no
author field was changed. No commit was added, moved or re-dated. No third-party authors exist in the range.
The repository-local Git identity is set to that account.

GitHub counts commits on the profile once they are on the default branch, and only via a regular merge or fast-forward
that keeps them. Merge this release with a **regular merge commit**, not a squash (squashing collapses 37 commits into
one). Counts can take a while to appear after the merge.
