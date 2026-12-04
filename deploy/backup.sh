#!/usr/bin/env bash
# Nightly backup of the database and uploaded material. Keeps 14 days.
#   sudo crontab -e   →   30 2 * * * /opt/pariksha/deploy/backup.sh
set -euo pipefail
DATA_HOME=$(getent passwd pariksha | cut -d: -f6)
DEST=${BACKUP_DIR:-/var/backups/pariksha}
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p "$DEST"
# consistent snapshot of the live PostgreSQL database (restore with pg_restore)
sudo -u postgres pg_dump -d pariksha -Fc -f "$DEST/pariksha-$STAMP.dump"
# uploaded documents and the knowledge graphs built from them
tar -czf "$DEST/files-$STAMP.tar.gz" -C "$DATA_HOME" viva-webapp/data .hermes/workspace/viva-sessions 2>/dev/null || true
find "$DEST" -type f -mtime +14 -delete
echo "backup written to $DEST ($STAMP)"
