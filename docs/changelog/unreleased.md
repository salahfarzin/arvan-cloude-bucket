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
- **Web UI server log file**: `web/server.py` writes every API request, upload,
  delete, download link and error (with full traceback) to
  `storage/logs/server.log` as well as the terminal, rotated daily at midnight
  with the last `LOG_RETENTION_DAYS` days kept (default 14). Set
  `LOG_PATH` to use another folder and `LOG_LEVEL` (default `INFO`) to
  choose how much is written.

### Changed

- **Web UI downloads go straight from Arvan to the browser** with a presigned URL
  (valid `DOWNLOAD_LINK_TTL` seconds, default 900), instead of streaming through
  the server and the SSH tunnel, which was slow and stalled. The browser's
  download bar shows progress; the page no longer does. Set
  `UI_DOWNLOAD_MODE=proxy` to keep the old streamed download, for networks where
  the browser cannot reach Arvan.

### Fixed

- **`make ui-dev` starts the API server too.** It used to start only the Vite
  page, so every action failed with a bare `500 Internal Server Error` unless
  `make ui` was running in another terminal. Ctrl+C now stops both.
- **The page says when it can't reach the API server** (`web/server.py`)
  instead of showing `500 Internal Server Error`, and an unexpected error in the
  API server now reaches the page with its cause.

- **Web UI shows why a call to Arvan failed** (for example
  `Arvan request failed (InternalError: …)` or a connection timeout) instead of a
  bare `500 Internal Server Error`. The server answers `502` and still logs the
  full traceback.

- **Proxied web UI downloads no longer freeze partway** (for example at 50 MB). The server
  sends ranges to the browser in order, so one slow range held up the whole
  download for up to minutes. A range slower than `DOWNLOAD_RANGE_TIMEOUT`
  seconds (default 15) is now requested again and the first copy to arrive wins,
  up to `DOWNLOAD_HEDGES` times (default 2); range reads also time out after
  20 s instead of botocore's 60 s.
