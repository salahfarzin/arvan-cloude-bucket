"""Small web UI for the bucket: list, upload, download, delete.

Listens on 127.0.0.1 only; use an SSH tunnel to reach it on a server.
"""

from __future__ import annotations

import json
import os
import posixpath
import re
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

import boto3
from boto3.s3.transfer import TransferConfig
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from dotenv import load_dotenv
from flask import Flask, Response, abort, jsonify, request, send_from_directory

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DIST = Path(__file__).resolve().parent / "ui" / "dist"
MB = 1024 * 1024
TRANSFER = TransferConfig(
    multipart_threshold=int(os.getenv("MULTIPART_THRESHOLD_MB", 16)) * MB,
    multipart_chunksize=int(os.getenv("PART_SIZE_MB", 8)) * MB,
)
# Downloads fetch byte ranges in parallel, like download.py, and use its settings
DOWNLOAD_CONCURRENCY = int(os.getenv("DOWNLOAD_CONCURRENCY", 10))
DOWNLOAD_RETRIES = int(os.getenv("DOWNLOAD_RETRIES", 3))
# Smaller than PART_SIZE_MB: parts are held in memory while streaming in order,
# so at most DOWNLOAD_CONCURRENCY parts of this size are in flight
STREAM_PART = 8 * MB
ALLOWED_HOSTS = {"127.0.0.1", "localhost"}

# Traffic is not in the S3 API; it comes from Arvan's management API (optional).
# Arvan refreshes these numbers every 5 minutes, so cache for as long.
STORAGE_API = "https://storage.arvanapis.ir/v1/buckets/"
USAGE_TTL = 300
usage_cache: dict = {"at": 0.0, "data": None}
usage_lock = threading.Lock()
TRANSFER_ID = re.compile(r"[A-Za-z0-9-]{8,64}")
TRANSFER_TTL = 60

# Progress of uploads and downloads, keyed by a client-chosen id, so the page can
# show real numbers: for uploads the browser only sees the fast hop to this server,
# and for downloads a plain link gives the page no progress at all. Finished entries
# are kept TRANSFER_TTL seconds so a short transfer is not mistaken for one that
# never started.
transfers: dict[str, dict] = {}
transfers_lock = threading.Lock()

app = Flask(__name__, static_folder=None)
client = boto3.client(
    "s3",
    endpoint_url=os.environ["ARVAN_ENDPOINT"],
    aws_access_key_id=os.environ["ARVAN_ACCESS_KEY"],
    aws_secret_access_key=os.environ["ARVAN_SECRET_KEY"],
    config=Config(max_pool_connections=max(DOWNLOAD_CONCURRENCY, 10)),
)
bucket = os.environ["ARVAN_BUCKET"]


@app.before_request
def check_host():
    # Blocks DNS-rebinding pages from driving the API through the browser
    if request.host.split(":")[0] not in ALLOWED_HOSTS:
        abort(403)


def _exists(key: str) -> bool:
    try:
        client.head_object(Bucket=bucket, Key=key)
        return True
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
            return False
        raise


@app.get("/api/objects")
def list_objects():
    prefix = request.args.get("prefix", "")
    objects = []
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents", []):
            objects.append(
                {
                    "key": obj["Key"],
                    "size": obj["Size"],
                    "modified": obj["LastModified"].isoformat(),
                }
            )
    # S3 has no quota API, so the plan size comes from .env (optional)
    return jsonify(bucket=bucket, objects=objects, quota=_gb_env("ARVAN_QUOTA_GB"))


def _transfer_id(value: str | None) -> str:
    return value if value and TRANSFER_ID.fullmatch(value) else ""


def _track(tid: str, total: int) -> None:
    if not tid:
        return
    now = time.time()
    with transfers_lock:
        for old in [k for k, t in transfers.items() if t["done"] and now - t["at"] > TRANSFER_TTL]:
            del transfers[old]
        transfers[tid] = {"sent": 0, "total": total, "done": False, "error": None, "at": now}


def _advance(tid: str, sent: int = 0, total: int | None = None) -> None:
    if not tid:
        return
    with transfers_lock:
        state = transfers.get(tid)
        if state:
            state["sent"] += sent
            if total is not None:
                state["total"] = total


def _finish(tid: str, error: str | None = None) -> None:
    if not tid:
        return
    with transfers_lock:
        state = transfers.get(tid)
        if state:
            state.update(done=True, error=error, at=time.time())


@app.get("/api/transfers/<tid>")
def transfer_progress(tid):
    with transfers_lock:
        state = transfers.get(tid)
        state = {k: v for k, v in state.items() if k != "at"} if state else None
    if state is None:
        return jsonify(error="unknown transfer"), 404
    return jsonify(state)


@app.put("/api/objects/<path:key>")
def upload(key):
    if _exists(key) and request.args.get("overwrite") != "1":
        return jsonify(error=f"'{key}' already exists"), 409
    tid = _transfer_id(request.headers.get("X-Transfer-Id"))
    _track(tid, request.content_length or 0)
    error = None
    try:
        # s3transfer calls the callback from its worker threads with bytes sent to Arvan
        client.upload_fileobj(
            request.stream,
            bucket,
            key,
            Config=TRANSFER,
            Callback=lambda n: _advance(tid, n),
        )
    except Exception as exc:
        error = str(exc)
        raise
    finally:
        _finish(tid, error)
    return jsonify(key=key), 201


@app.delete("/api/objects/<path:key>")
def delete(key):
    if not _exists(key):
        return jsonify(error=f"'{key}' not found"), 404
    client.delete_object(Bucket=bucket, Key=key)
    return "", 204


def _gb_env(name: str) -> int | None:
    return int(float(os.getenv(name) or 0) * 1024 * MB) or None


def _fetch_traffic(api_key: str) -> dict:
    if not api_key.lower().startswith("apikey "):
        api_key = f"apikey {api_key}"
    req = urllib.request.Request(
        STORAGE_API + quote(bucket),
        headers={
            "Authorization": api_key,
            "x-ar-view-type": "metrics",
            "Accept": "application/json",
        },
    )
    # Fixed https URL, not user input
    with urllib.request.urlopen(req, timeout=15) as resp:  # nosec B310
        data = json.load(resp)["data"]
    return {
        "download": data.get("bucketDownload", 0),
        "upload": data.get("bucketUpload", 0),
        "size": data.get("bucketSize"),
        "modified": data.get("modifiedTime"),
    }


@app.get("/api/usage")
def usage():
    api_key = os.getenv("ARVAN_API_KEY", "").strip()
    quota = _gb_env("ARVAN_TRAFFIC_QUOTA_GB")
    if not api_key:
        return jsonify(traffic=None, trafficQuota=quota, configured=False)
    with usage_lock:
        fresh = usage_cache["data"] and time.time() - usage_cache["at"] < USAGE_TTL
        if not fresh or request.args.get("refresh") == "1":
            try:
                usage_cache["data"] = _fetch_traffic(api_key)
                usage_cache["at"] = time.time()
            except urllib.error.HTTPError as exc:
                hint = " (check ARVAN_API_KEY)" if exc.code in (401, 403) else ""
                return jsonify(error=f"Arvan usage API: HTTP {exc.code}{hint}"), 502
            except (urllib.error.URLError, TimeoutError, KeyError, ValueError) as exc:
                return jsonify(error=f"Arvan usage API: {exc}"), 502
        traffic = usage_cache["data"]
    return jsonify(traffic=traffic, trafficQuota=quota, configured=True)


def _get_range(key: str, start: int, end: int) -> bytes:
    expected = end - start + 1
    for attempt in range(1, DOWNLOAD_RETRIES + 1):
        try:
            resp = client.get_object(Bucket=bucket, Key=key, Range=f"bytes={start}-{end}")
            data = resp["Body"].read()
            if len(data) != expected:
                raise ValueError(f"range {start}-{end}: got {len(data)}B, expected {expected}B")
            return data
        except (BotoCoreError, ClientError, ValueError):
            if attempt == DOWNLOAD_RETRIES:
                raise
            time.sleep(2**attempt)
    raise AssertionError("unreachable")


def _attachment(filename: str) -> str:
    # ASCII fallback plus RFC 5987 form so non-ASCII names survive
    fallback = filename.encode("ascii", "replace").decode().replace('"', "").replace("?", "_")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(filename)}"


@app.get("/api/download/<path:key>")
def download(key):
    tid = _transfer_id(request.args.get("id"))
    _track(tid, 0)
    try:
        head = client.head_object(Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
            _finish(tid, f"'{key}' not found")
            return jsonify(error=f"'{key}' not found"), 404
        _finish(tid, str(exc))
        raise
    total = head["ContentLength"]
    _advance(tid, total=total)
    ranges = [(s, min(s + STREAM_PART, total) - 1) for s in range(0, total, STREAM_PART)]

    def stream():
        # Keep DOWNLOAD_CONCURRENCY ranges in flight, yield them in file order
        pool = ThreadPoolExecutor(max_workers=DOWNLOAD_CONCURRENCY)
        todo = iter(ranges)
        pending = deque(
            pool.submit(_get_range, key, *r) for _, r in zip(range(DOWNLOAD_CONCURRENCY), todo)
        )
        error = None
        try:
            while pending:
                data = pending.popleft().result()
                nxt = next(todo, None)
                if nxt:
                    pending.append(pool.submit(_get_range, key, *nxt))
                yield data
                _advance(tid, len(data))
        except GeneratorExit:
            error = "cancelled"
            raise
        except Exception as exc:
            error = str(exc)
            raise
        finally:
            # Also runs when the browser cancels the download
            pool.shutdown(wait=False, cancel_futures=True)
            _finish(tid, error)

    headers = {
        "Content-Length": str(total),
        "Content-Disposition": _attachment(posixpath.basename(key) or key),
    }
    return Response(
        stream(), headers=headers, mimetype=head.get("ContentType") or "application/octet-stream"
    )


@app.get("/")
@app.get("/<path:path>")
def ui(path="index.html"):
    if not (DIST / "index.html").is_file():
        return "Web UI is not built. Run `make ui-build` (needs Node), then reload.", 503
    if not (DIST / path).is_file():
        path = "index.html"
    return send_from_directory(DIST, path)


if __name__ == "__main__":
    port = int(os.getenv("ARVAN_UI_PORT", 8787))
    print(f"Bucket UI for '{bucket}' → http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, threaded=True)
