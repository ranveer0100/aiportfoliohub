#!/usr/bin/env bash
# Copies the hub's state and daily backups out of the container to a folder on another disk or share.
# Usage: BACKUP_DIR=/mnt/backup/hub ./backup-offhost.sh
# Optional: set BACKUP_PASSPHRASE to encrypt each archive (AES-256, files end in .tar.gz.enc). Keep the passphrase somewhere other than this host.
#   Restore: openssl enc -d -aes-256-cbc -pbkdf2 -in hub-STAMP.tar.gz.enc -pass env:BACKUP_PASSPHRASE | tar -xz
# Schedule daily with cron, for example: 0 2 * * * cd /opt/portfolio-hub-service/deploy && BACKUP_DIR=/mnt/backup/hub ./backup-offhost.sh
set -euo pipefail
cd "$(dirname "$0")"
: "${BACKUP_DIR:?set BACKUP_DIR to a folder on another disk or share}"

mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y%m%d-%H%M)
umask 077
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  OUT="$BACKUP_DIR/hub-$STAMP.tar.gz.enc"
  docker compose -f docker-compose.internal.yml exec -T hub tar -C /data -cf - backups | gzip | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE > "$OUT"
else
  OUT="$BACKUP_DIR/hub-$STAMP.tar.gz"
  docker compose -f docker-compose.internal.yml exec -T hub tar -C /data -cf - backups | gzip > "$OUT"
  echo "NOTE: backups are not encrypted. Set BACKUP_PASSPHRASE to encrypt them." >&2
fi

# Keep 30 days of archives in the off-host folder. Only hub-*.tar.gz files are removed.
find "$BACKUP_DIR" \( -name 'hub-*.tar.gz' -o -name 'hub-*.tar.gz.enc' \) -mtime +30 -delete
echo "Backed up to $OUT"
