"""Logging for the web UI server: the terminal plus a log file that starts anew each day.

Settings (from .env):
  LOG_PATH            folder for server.log, relative to the project folder or absolute
                      (default storage/logs)
  LOG_RETENTION_DAYS  days of old files kept as server.log.YYYY-MM-DD (default 14)
  LOG_LEVEL           DEBUG, INFO (default), WARNING or ERROR: the least serious
                      entries that are written
"""

from __future__ import annotations

import logging
import os
from logging.handlers import TimedRotatingFileHandler
from pathlib import Path

FORMAT = "%(asctime)s %(levelname)-7s %(name)s: %(message)s"
# Library loggers stay at WARNING even with LOG_LEVEL=DEBUG: botocore's debug output
# is huge and includes request signatures. Werkzeug's request lines carry terminal
# colour codes, and the server logs requests itself, so only its problems are kept.
QUIET = ("werkzeug", "botocore", "boto3", "s3transfer", "urllib3")


def setup_logging(project_dir: Path) -> Path:
    """Send all logging to the terminal and to a daily log file; returns its path.

    Call it before creating the Flask app: with a handler on the root logger, Flask
    and Werkzeug use it instead of adding their own terminal-only handlers.
    """
    # A relative LOG_PATH is taken from the project folder, not the folder the
    # server was started in
    log_dir = project_dir / (os.getenv("LOG_PATH") or "storage/logs")
    log_file = log_dir / "server.log"
    days = int(os.getenv("LOG_RETENTION_DAYS") or 14)
    level_name = (os.getenv("LOG_LEVEL") or "INFO").strip().upper()
    level = logging.getLevelName(level_name)

    log_dir.mkdir(parents=True, exist_ok=True)
    formatter = logging.Formatter(FORMAT)
    root = logging.getLogger()
    root.setLevel(level if isinstance(level, int) else logging.INFO)
    for handler in (
        logging.StreamHandler(),
        # A new file each midnight; the last `days` are kept, older ones deleted
        TimedRotatingFileHandler(log_file, when="midnight", backupCount=days, encoding="utf-8"),
    ):
        handler.setFormatter(formatter)
        root.addHandler(handler)
    for name in QUIET:
        logging.getLogger(name).setLevel(logging.WARNING)

    if not isinstance(level, int):
        logging.getLogger(__name__).warning("Unknown LOG_LEVEL %r, using INFO", level_name)
    return log_file
