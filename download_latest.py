"""Download the most recently uploaded object, for a daily cron job.

Optionally prunes old files afterwards:
  --prune-local DAYS   delete files older than DAYS from the download folder
  --prune-remote DAYS  delete objects older than DAYS from the bucket

Pruning only runs once the newest object is safely on disk, and the newest
object is never pruned, locally or remotely, so a stalled upload job can't leave
you with nothing. Use --dry-run to see what would happen.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from datetime import datetime, timedelta, timezone

from download import _resolve_filename, download, get_client

DAY = 24 * 60 * 60


def log(message: str) -> None:
    print(f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {message}", flush=True)


def list_all(client, bucket: str, prefix: str) -> list[dict]:
    objects = []
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        # Keys ending in "/" are folder markers, not files
        objects.extend(o for o in page.get("Contents", []) if not o["Key"].endswith("/"))
    return objects


def already_downloaded(path: str, obj: dict) -> bool:
    """A file with the same name and size is already in the folder.

    Timestamps are deliberately ignored: a laptop clock that is behind, or a file
    copied in with its original date, must not cause the same file to be
    downloaded again. A same-named file of a different size is incomplete or a
    different file, so it is downloaded.
    """
    return os.path.isfile(path) and os.path.getsize(path) == obj["Size"]


def prune_local(dest_dir: str, days: int, keep: str, dry_run: bool) -> int:
    cutoff = time.time() - days * DAY
    removed = 0
    for name in sorted(os.listdir(dest_dir)):
        path = os.path.join(dest_dir, name)
        # Top level only; never the file just downloaded or its resumable parts
        is_kept = path == keep or name.startswith(os.path.basename(keep) + ".part")
        if not os.path.isfile(path) or is_kept:
            continue
        if os.path.getmtime(path) < cutoff:
            log(f"{'Would delete' if dry_run else 'Deleting'} local {path}")
            if not dry_run:
                os.remove(path)
            removed += 1
    return removed


def prune_remote(client, bucket: str, objects: list[dict], days: int, keep_key: str, dry_run: bool):
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    removed = 0
    for obj in sorted(objects, key=lambda o: o["LastModified"]):
        if obj["Key"] == keep_key or obj["LastModified"] >= cutoff:
            continue
        size_mb = obj["Size"] / (1024 * 1024)
        log(
            f"{'Would delete' if dry_run else 'Deleting'} s3://{bucket}/{obj['Key']} "
            f"({size_mb:.1f} MB, {obj['LastModified']:%Y-%m-%d})"
        )
        if not dry_run:
            client.delete_object(Bucket=bucket, Key=obj["Key"])
        removed += 1
    return removed


def days_arg(value: str) -> int:
    days = int(value)
    if days < 1:
        raise argparse.ArgumentTypeError("must be at least 1 day")
    return days


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Download the newest object from the bucket and optionally prune old files."
    )
    parser.add_argument("dest_dir", help="folder to download into (created if missing)")
    parser.add_argument("--prefix", default="", help="only consider keys starting with this")
    parser.add_argument(
        "--prune-local",
        type=days_arg,
        metavar="DAYS",
        help="delete files older than DAYS from dest_dir (top level only)",
    )
    parser.add_argument(
        "--prune-remote",
        type=days_arg,
        metavar="DAYS",
        help="delete bucket objects older than DAYS (within --prefix); the newest is always kept",
    )
    parser.add_argument("--dry-run", action="store_true", help="only show what would happen")
    parser.add_argument(
        "--force", action="store_true", help="download even if the file is already there"
    )
    args = parser.parse_args()

    client = get_client()
    bucket = os.environ["ARVAN_BUCKET"]
    where = f"s3://{bucket}/{args.prefix}"

    objects = list_all(client, bucket, args.prefix)
    if not objects:
        log(f"No objects found in {where}")
        return 1

    latest = max(objects, key=lambda o: o["LastModified"])
    head = client.head_object(Bucket=bucket, Key=latest["Key"])
    dest_path = os.path.join(args.dest_dir, _resolve_filename(head, latest["Key"]))
    size_mb = latest["Size"] / (1024 * 1024)
    log(
        f"Newest in {where}: {latest['Key']} "
        f"({size_mb:.1f} MB, uploaded {latest['LastModified']:%Y-%m-%d %H:%M} UTC)"
    )

    if already_downloaded(dest_path, latest) and not args.force:
        log(f"Already in folder, not downloading again: {dest_path}")
    elif args.dry_run:
        log(f"Would download to {dest_path}")
    else:
        if os.path.isfile(dest_path) and not args.force:
            size_mb = os.path.getsize(dest_path) / (1024 * 1024)
            log(f"{dest_path} is {size_mb:.1f} MB, not the object's size: replacing it")
        os.makedirs(args.dest_dir, exist_ok=True)
        # Raises (non-zero exit, no pruning) if the download or its checksum fails
        download(latest["Key"], dest_path)
        log(f"Downloaded {dest_path}")

    if args.prune_local and os.path.isdir(args.dest_dir):
        n = prune_local(args.dest_dir, args.prune_local, dest_path, args.dry_run)
        log(f"Local prune: {n} file(s) older than {args.prune_local} day(s)")

    if args.prune_remote:
        n = prune_remote(client, bucket, objects, args.prune_remote, latest["Key"], args.dry_run)
        log(f"Remote prune: {n} object(s) older than {args.prune_remote} day(s)")

    return 0


if __name__ == "__main__":
    sys.exit(main())
