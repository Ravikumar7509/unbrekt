#!/usr/bin/env bash
# Compressed, checksummed MongoDB backup utility for Unbrekt production deployments.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/unbrekt-mongo}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE_PATH="${BACKUP_DIR}/unbrekt-${TIMESTAMP}.archive.gz"

if [[ -z "${MONGODB_URI:-}" ]]; then
  echo "ERROR: MONGODB_URI must be set before running backup-mongo.sh" >&2
  exit 1
fi

if ! command -v mongodump >/dev/null 2>&1; then
  echo "ERROR: mongodump CLI not found in PATH. Install mongodb-database-tools or run inside mongo container." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
umask 077

echo "Starting compressed MongoDB backup -> ${ARCHIVE_PATH}"
mongodump --uri="${MONGODB_URI}" --archive="${ARCHIVE_PATH}" --gzip

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"
fi

# Prune archives older than RETENTION_DAYS
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'unbrekt-*.archive.gz*' -mtime "+${RETENTION_DAYS}" -delete

echo "Backup completed cleanly: ${ARCHIVE_PATH}"
