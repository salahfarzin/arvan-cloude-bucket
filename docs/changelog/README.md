# Changelog

Release notes for the ArvanCloud Object Storage scripts and web UI, one file per
released version.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html),
with the caveats described under [Versioning in practice](#versioning-in-practice).

## Index

Newest first.

| Version | Date | Headline |
| --- | --- | --- |
| [Unreleased](unreleased.md) | — | — |
| [v1.0.0](v1.0.0.md) | 2026-12-09 | First release: bucket scripts, **web UI**, `upload.sh` for scheduled uploads, quality checks |

## Versioning in practice

These are scripts and a small local web UI that someone runs against their own
bucket, not a library. "Breaking" therefore means breaking a *setup*: a cron line,
a `.env` file or a habit that stops working after `git pull`.

- **MAJOR**: a script's arguments or exit codes change, a script is removed or
  renamed, or a `.env` variable is renamed or removed. Anything that makes an
  existing cron job or `.env` fail.
- **MINOR**: a new script, a new web UI feature, a new optional `.env` variable,
  a new `make` target.
- **PATCH**: fixes with no new capability, including dependency and CI fixes.

### Breaking changes

Anything a user must do by hand goes in its own `### Breaking` section, ahead of
the standard categories, and is repeated in the version's **Upgrade notes**. In
this project that is almost always one of:

- **`.env` variables.** Renaming or removing one is breaking even when the
  scripts still start, because they silently fall back to defaults (for
  example `PART_SIZE_MB`, `DOWNLOAD_CONCURRENCY`).
- **Script arguments.** `upload.sh` and `delete.py -y` are meant for cron, so a
  changed argument fails without anyone watching.
- **New requirements** (Python version, Node for the web UI, a new package in
  `requirements.txt`).

## Conventions

Each version file uses this skeleton. Omit categories that have no entries:
never leave an empty heading.

```markdown
# vX.Y.Z — YYYY-MM-DD

One or two sentences on what this release is for.

### Breaking        <!-- only when a user must act -->
### Added
### Changed
### Deprecated
### Removed
### Fixed
### Security

## Upgrade notes     <!-- only when there is something to do -->
```

Writing rules:

- **Write for the person running the scripts, not for the committer.**
  "Downloads in the web UI use parallel connections, like `download.py`" beats
  "replace presigned redirect with ranged streaming".
- **One bullet per user-visible change**, not per commit. A feature that took
  several commits and follow-up fixes within the same release is one bullet.
- **Keep the mechanism when it explains the behaviour**, especially anything
  that deletes or overwrites data (`upload.sh` cleanup, overwrite prompts).
- **Reference the GitHub issue or PR** as `#N`, at
  `https://github.com/salahfarzin/arvan-cloude-bucket/issues/N`.
- **Name the `.env` variable** for every setting a change introduces, with its
  default.

## Adding a release

1. Collect the range: `git log --no-merges --oneline <previous-tag>..dev`.
2. Move what applies out of [unreleased.md](unreleased.md) into a new
   `vX.Y.Z.md`, rewriting commit subjects into user-facing bullets.
3. Reset `unreleased.md` to the empty skeleton, pointing at the new version.
4. Add the row to the index table above, newest first, and update the
   "Latest release" link in [CHANGELOG.md](../../CHANGELOG.md).
5. Commit the notes on `dev`, move `master` to the same commit, then tag that
   commit with the `v` prefix and publish it:

   ```bash
   git push origin dev
   git push origin dev:master
   git tag -a v1.2.0 -m "v1.2.0"
   git push origin v1.2.0
   gh release create v1.2.0 --title v1.2.0 --notes-file docs/changelog/v1.2.0.md
   ```

To see exactly what a documented release contains:

```bash
git log --no-merges v1.0.0..v1.1.0        # commits in one release
git diff --stat v1.0.0..v1.1.0            # files touched
git log --no-merges v1.0.0                # everything in the first release
```

## Tags

Tags use the `v` prefix (`v1.0.0`), so `git describe`, `--sort=v:refname` and
range queries work. Tag the commit that adds the version's notes, so the tag
carries its own changelog. `master` points at the latest release, and `dev` is
where work continues.
