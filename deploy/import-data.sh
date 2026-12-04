#!/usr/bin/env bash
# Load an export-data.sh archive into a server prepared by setup-server.sh.
#
#   sudo bash /opt/pariksha/deploy/import-data.sh pariksha-export-<date>.tar.gz
#
# The data goes in unchanged: the database is restored from the dump as-is (no
# rewrites), and the files land at the same paths they had on the source machine,
# which works because setup-server.sh was run with DATA_HOME = the source home.
# Stops if the PostgreSQL version differs, the database isn't empty, or any row
# count doesn't match the source.
set -euo pipefail

ARCHIVE="${1:?usage: import-data.sh <pariksha-export-….tar.gz>}"
APP_USER=pariksha
DB_NAME=pariksha
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo"; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
tar -C "$WORK" -xzf "$ARCHIVE" --warning=no-unknown-keyword
pg_ctlcluster 18 main status >/dev/null 2>&1 || pg_ctlcluster 18 main start
. <(grep -E '^(SOURCE_HOME|PG_VERSION)=' "$WORK/MANIFEST")
HOME_DIR=$(getent passwd "$APP_USER" | cut -d: -f6)
SERVER_PG=$(sudo -u postgres psql -tAc 'show server_version' | awk '{print $1}')

echo "Source: home $SOURCE_HOME, PostgreSQL $PG_VERSION"
echo "Server: home $HOME_DIR, PostgreSQL $SERVER_PG"
[ "$SERVER_PG" = "$PG_VERSION" ] || { echo "PostgreSQL versions differ — stopping."; exit 1; }
[ "$HOME_DIR" = "$SOURCE_HOME" ] || {
  echo "The service home ($HOME_DIR) differs from the source home ($SOURCE_HOME)."
  echo "Stored file paths would break. Re-run setup-server.sh with DATA_HOME=$SOURCE_HOME on a fresh server."
  exit 1; }
TABLES=$(sudo -u postgres psql -d "$DB_NAME" -tAc "SELECT count(*) FROM pg_stat_user_tables")
[ "$TABLES" = 0 ] || { echo "Database '$DB_NAME' already has $TABLES tables — import only into an empty database."; exit 1; }

echo "==> Stopping the API"
systemctl stop pariksha-api 2>/dev/null || true

echo "==> Files"
tar -C "$WORK/files" -cf - . | tar -C "$HOME_DIR" -xf - --no-same-owner
chown -R "$APP_USER:$APP_USER" "$HOME_DIR"

echo "==> Database"
# read by root and piped in: the postgres user cannot open root's temp folder
sudo -u postgres pg_restore --exit-on-error --no-owner --role="$APP_USER" -d "$DB_NAME" < "$WORK/database.dump"

echo "==> Checking row counts"
bad=0
while read -r _ table want; do
  got=$(sudo -u postgres psql -d "$DB_NAME" -tAc "SELECT count(*) FROM $table")
  if [ "$got" = "$want" ]; then printf '  ✓ %-38s %s\n' "$table" "$got"
  else printf '  ✗ %-38s %s (source had %s)\n' "$table" "$got" "$want"; bad=1; fi
done < <(grep '^ROWS ' "$WORK/MANIFEST")
[ "$bad" = 0 ] || { echo "Row counts differ — the API was left stopped."; exit 1; }

echo "==> Starting the API"
systemctl start pariksha-api
for i in $(seq 1 30); do curl -fsS http://127.0.0.1:7860/health >/dev/null 2>&1 && break; sleep 2; done
curl -fsS http://127.0.0.1:7860/health && echo && echo "Import complete."
