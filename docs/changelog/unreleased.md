# Unreleased

Changes on `dev` since [v1.0.0](v1.0.0.md).

### Added

- **`download_latest.py <folder>`** downloads the most recently uploaded object,
  for a daily cron job. It uses the same parallel, resumable, checksum-verified
  download as `download.py`. A file that is already in the folder (same name and
  size) is never downloaded again, whatever its date; a same-named file of a
  different size is treated as incomplete and replaced. Exits `1` when there is nothing to download. Also
  `make download-latest ARGS='...'`. The README has a ready-to-use cron line.
  - `--prune-local DAYS` deletes files older than `DAYS` from the download
    folder (top level only).
  - `--prune-remote DAYS` **deletes bucket objects** older than `DAYS`, limited
    to `--prefix` when given. It runs only after the newest object is safely on
    disk, and never deletes the newest object, so a stalled upload job can't
    empty the bucket.
  - `--dry-run` shows what would be downloaded and deleted without changing
    anything.
