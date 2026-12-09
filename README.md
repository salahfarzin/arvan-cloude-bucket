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
`web/server.py`. The Arvan keys stay on the server. Downloads work like `download.py`: the
server fetches the object in byte ranges over `DOWNLOAD_CONCURRENCY` parallel connections
(retrying each `DOWNLOAD_RETRIES` times) and streams them to the browser in order. Upload
progress shows the bytes Arvan has received, not just the hop to the local server, and the
download button shows a progress ring while the file streams to the browser. It shows used storage (the sum of all object sizes); set
`ARVAN_QUOTA_GB` in `.env` to your plan size to also see the total and a usage bar.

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
| `make ui-dev`       | Vite dev server with live reload; run it next to `make ui`, which serves `/api` |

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
