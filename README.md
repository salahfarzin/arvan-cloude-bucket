# ArvanCloud Object Storage Scripts

Python scripts for interacting with [ArvanCloud Object Storage](https://www.arvancloud.ir/en/products/cloud-storage) (S3-compatible API).

## Requirements

- Python 3.9+
- Node.js 20.19+ or 22.12+, only to build the web UI
- An ArvanCloud account with Object Storage enabled

## Setup

1. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

2. Create a `.env` file in the project root:
   ```env
   ARVAN_ENDPOINT=https://s3.ir-thr-at1.arvanstorage.ir
   ARVAN_ACCESS_KEY=your-access-key
   ARVAN_SECRET_KEY=your-secret-key
   ARVAN_BUCKET=your-bucket-name
   ```

3. Optionally tune multipart upload thresholds:
   ```env
   MULTIPART_THRESHOLD_MB=16   # files larger than this use multipart upload (default: 16)
   PART_SIZE_MB=8              # size of each part in multipart upload (default: 8)
   ```

## Scripts

### `create_bucket.py` — Create a bucket
```bash
python3 create_bucket.py <bucket_name>
```

### `list_objects.py` — List objects in a bucket
```bash
# List all objects
python3 list_objects.py

# Filter by prefix
python3 list_objects.py <prefix>
```

### `upload.py` — Upload a file
Automatically uses multipart upload for large files (configurable via `MULTIPART_THRESHOLD_MB`).
```bash
python3 upload.py <file_path> [object_key]
```

### `download.py` — Download an object
```bash
python3 download.py <object_key> [destination_path]
```

### `download_latest.py` — Download the newest object (daily cron)
Downloads the most recently uploaded object into a folder, using the same parallel,
resumable, checksum-verified download as `download.py`. If a file with the same name and
size is already in the folder, it is never downloaded again, whatever its date; a
same-named file of a different size is treated as incomplete and replaced. Two optional prune flags clean up
afterwards:

| Option | What it does |
| --- | --- |
| `--prefix P` | Only consider keys starting with `P` (also limits remote pruning) |
| `--prune-local DAYS` | Delete files older than `DAYS` from the download folder (top level only) |
| `--prune-remote DAYS` | **Delete bucket objects** older than `DAYS` |
| `--dry-run` | Show what would be downloaded and deleted, change nothing |
| `--force` | Download again even if the file is already there |

Pruning only runs after the newest object is safely on disk (a failed download exits
non-zero and deletes nothing), and the newest object is never pruned, so a stalled
upload job can't empty the bucket. Exits `1` when there is nothing to download.

```bash
python3 download_latest.py /var/backups/arvan --prefix backups/ \
    --prune-local 14 --prune-remote 30 --dry-run
```

To run it every day at 03:30, create the log folder once (`mkdir -p storage/logs`; the
redirect below fails without it), then add this with `crontab -e` (adjust the paths;
`flock` skips a run if the previous one is still going):

```cron
30 3 * * * cd /opt/arvan-cloud && flock -n /tmp/arvan-download-latest.lock .venv/bin/python download_latest.py /var/backups/arvan --prune-local 14 --prune-remote 30 >> storage/logs/download_latest.log 2>&1
```

Try it with `--dry-run` first, and check `storage/logs/download_latest.log` after the
first run.

### `delete.py` — Delete objects
Asks for confirmation unless `-y` is given. Exits non-zero if a key doesn't exist.
```bash
python3 delete.py <object_key> [object_key...]
python3 delete.py -y <object_key>   # no prompt (cron/scripts)
```

### `upload.sh` — Upload the newest file in a folder
For scheduled uploads, for example a nightly backup from cron. Uploads the most recently
modified file in the folder with `upload.py`, then **deletes files older than 7 days from
that folder** (top level only). Expects the virtual environment in `.venv/`.
```bash
./upload.sh <directory> [object_key]
```

### `presign.py` — Generate a pre-signed URL
```bash
python3 presign.py <object_key> [expires_in_seconds]
```
Default expiry is 3600 seconds (1 hour).

## Web UI

A small React + TypeScript + SCSS page to list, upload, download and delete objects, served by
`web/server.py`. The Arvan keys stay on the server. Downloads go straight from Arvan to the
browser: the server signs a URL valid for `DOWNLOAD_LINK_TTL` seconds (default 900) and the
browser's own download bar shows progress, so the file never passes through the server or an
SSH tunnel. If the browser cannot reach the Arvan endpoint, set `UI_DOWNLOAD_MODE=proxy`; then
downloads work like `download.py`: the server fetches the object in byte ranges over `DOWNLOAD_CONCURRENCY` parallel connections
(retrying each `DOWNLOAD_RETRIES` times) and streams them to the browser in order. Because
one slow range would stall the stream, a range that takes longer than `DOWNLOAD_RANGE_TIMEOUT`
seconds (default 15) is requested again on a fresh connection and the first copy to arrive is
used, up to `DOWNLOAD_HEDGES` extra requests per range (default 2). Upload
progress shows the bytes Arvan has received, not just the hop to the local server, and the
download button shows a progress ring while the file streams to the browser (proxy mode). It shows used storage (the sum of all object sizes); set
`ARVAN_QUOTA_GB` in `.env` to your plan size to also see the total and a usage bar.

The server logs each API request, upload, delete and download link, and every error with its
full traceback, to the terminal and to `storage/logs/server.log` (a new file each midnight; the last
`LOG_RETENTION_DAYS` days, default 14, are kept as `server.log.YYYY-MM-DD`; set
`LOG_PATH` to use another folder, and `LOG_LEVEL` to `WARNING` or
`ERROR` to log only problems). When the page shows an error, look there for
the reason: `tail -f storage/logs/server.log`.

Traffic is optional because the S3 API cannot report it. Set `ARVAN_API_KEY` to an API key from
the Arvan panel ([how to create one](https://docs.arvancloud.ir/fa/developer-tools/api/api-key))
and the UI shows **today's** download and upload traffic from Arvan's management API
(`storage.arvanapis.ir`), which resets these counters daily and refreshes them about every
5 minutes (the server caches them as long; **Refresh** fetches them again).
`ARVAN_TRAFFIC_QUOTA_GB` is your plan's **monthly** traffic; it is shown for reference but not
compared with today's numbers, since the bucket API has no month-to-date figure.

```bash
make ui        # http://127.0.0.1:8787 (builds the page first if web/ui/dist is missing)
```

It listens on 127.0.0.1 only. To use it on a server, tunnel the port from your machine:

```bash
ssh -L 8787:127.0.0.1:8787 <server>   # then run `make ui` there and open http://127.0.0.1:8787
```

### Developing the UI

The UI lives in `web/ui`: TypeScript (`src/*.ts`, `src/*.tsx`) and SCSS (`src/style.scss`),
built with Vite, which compiles the SCSS through the `sass` package. It needs Node 20.19+
(or 22.12+). In `style.scss`, Sass variables and mixins hold build-time constants (fonts, radii);
theme colours stay CSS custom properties so dark mode can swap them at runtime.

| Command             | What it does                                                       |
| ------------------- | ------------------------------------------------------------------ |
| `make ui-build`     | Install dependencies, type-check (`tsc`) and build to `web/ui/dist` |
| `make ui-typecheck` | Type-check only                                                    |
| `make ui-dev`       | API server plus Vite dev server with live reload on http://localhost:5173; Ctrl+C stops both |

The build output `web/ui/dist` is git-ignored, so build it after cloning or pulling (`make ui`
does this when it is missing) and after editing `web/ui/src`. A type error fails the build.
CI type-checks and builds the UI on every push.

## Changelog

Release notes are in [CHANGELOG.md](CHANGELOG.md), one file per version under
[docs/changelog/](docs/changelog/README.md).

## Makefile

A `Makefile` is provided for convenience. See available targets with:
```bash
make help
```
