#!/usr/bin/env bash
# Verified MongoDB restore utility for Unbrekt production archives created by backup-mongo.sh.
set -euo pipefail

ARCHIVE_PATH="${1:-}"
DROP_EXISTING="${DROP_EXISTING:-false}"

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "Usage: MONGODB_URI=... $0 /path/to/unbrekt-YYYYMMDDTHHMMSSZ.archive.gz" >&2
  exit 1
fi

if [[ -z "${MONGODB_URI:-}" ]]; then
  echo "ERROR: MONGODB_URI must be set before running restore-mongo.sh" >&2
  exit 1
fi

if ! command -v mongorestore >/dev/null 2>&1; then
  echo "ERROR: mongorestore CLI not found in PATH. Install mongodb-database-tools." >&2
  exit 1
fi

if [[ -f "${ARCHIVE_PATH}.sha256" ]]; then
  echo "Verifying SHA-256 checksum..."
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c "${ARCHIVE_PATH}.sha256"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -c "${ARCHIVE_PATH}.sha256"
  fi
fi

EXTRA_FLAGS=()
if [[ "${DROP_EXISTING}" == "true" ]]; then
  EXTRA_FLAGS+=("--drop")
fi

echo "Restoring MongoDB archive ${ARCHIVE_PATH}..."
mongorestore --uri="${MONGODB_URI}" --archive="${ARCHIVE_PATH}" --gzip "${EXTRA_FLAGS[@]}"

echo "Restore completed. Run 'npm run db:indexes' if restoring into a fresh database."
