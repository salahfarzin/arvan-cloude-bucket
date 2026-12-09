.PHONY: help install install-dev install-hooks format lint security check ui ui-build ui-dev ui-typecheck create-bucket list upload download download-latest delete presign

help:
	@echo "Usage: make <target> [ARGS='...']"
	@echo ""
	@echo "Targets:"
	@echo "  install                      Install Python dependencies"
	@echo "  install-dev                  Install dev dependencies (ruff, bandit)"
	@echo "  install-hooks                Install git pre-push hook"
	@echo "  format                       Auto-format code with ruff"
	@echo "  lint                         Lint code with ruff"
	@echo "  security                     Run security checks with bandit"
	@echo "  check                        Run lint + security together"
	@echo "  create-bucket ARGS='<name>'  Create a new bucket"
	@echo "  list          [ARGS='<pfx>'] List objects (optional prefix filter)"
	@echo "  upload        ARGS='<file> [key]'  Upload a file"
	@echo "  download      ARGS='<key> [dest]'  Download an object"
	@echo "  download-latest ARGS='<dir> [opts]' Download newest object, optionally prune (cron)"
	@echo "  delete        ARGS='[-y] <key>...' Delete object(s)"
	@echo "  presign       ARGS='<key> [secs]'  Generate a pre-signed URL"
	@echo "  ui                           Start the web UI on http://127.0.0.1:8787 (builds it first if needed)"
	@echo "  ui-build                     Type-check and build the web UI into web/ui/dist"
	@echo "  ui-dev                       Start the API server and the Vite dev server with live reload (http://localhost:5173)"
	@echo "  ui-typecheck                 Type-check the web UI (TypeScript)"

install:
	python3 -m pip install -r requirements.txt

install-dev:
	python3 -m pip install -r requirements-dev.txt

install-hooks:
	cp hooks/pre-push .git/hooks/pre-push
	chmod +x .git/hooks/pre-push
	@echo "pre-push hook installed."

format:
	python3 -m ruff format .

lint:
	python3 -m ruff check .

security:
	python3 -m bandit -r . -c pyproject.toml

check: lint security

create-bucket:
	python3 create_bucket.py $(ARGS)

list:
	python3 list_objects.py $(ARGS)

upload:
	python3 upload.py $(ARGS)

download:
	python3 download.py $(ARGS)

download-latest:
	python3 download_latest.py $(ARGS)

delete:
	python3 delete.py $(ARGS)

presign:
	python3 presign.py $(ARGS)

ui:
	@test -f web/ui/dist/index.html || $(MAKE) ui-build
	python3 web/server.py

ui-build:
	cd web/ui && npm ci && npm run build

# The page on :5173 forwards /api to web/server.py on :8787, so start both;
# stopping the dev server (Ctrl+C) also stops the API server
ui-dev:
	@python3 web/server.py & api=$$!; \
	trap 'kill $$api 2>/dev/null' EXIT INT TERM; \
	cd web/ui && npm run dev

ui-typecheck:
	cd web/ui && npm run typecheck
