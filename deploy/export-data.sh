#!/usr/bin/env bash
# Pack the current Pariksha data into one archive for import-data.sh on a server.
# Run on the machine the app runs on now (e.g. the Mac):
#
#   bash deploy/export-data.sh            → ./pariksha-export-<date>.tar.gz
#
# Contains, unchanged:
#   - database.dump      pg_dump of the whole 'pariksha' database (custom format)
#   - files/viva-webapp/data            uploaded documents
#   - files/.hermes/workspace/viva-sessions   knowledge graphs built from them
#   - MANIFEST           source home folder, PostgreSQL version, row count of every table
# Nothing else from ~/.hermes is included (that folder also holds credentials).
set -euo pipefail
export COPYFILE_DISABLE=1          # macOS: no ._ resource files in the archive
XATTR=$(tar --version 2>/dev/null | grep -q bsdtar && echo "--no-xattrs --no-mac-metadata" || true)

DB_NAME="${DB_NAME:-pariksha}"
PGBIN="${PGBIN:-$(dirname "$(command -v pg_dump || echo /opt/homebrew/opt/postgresql@18/bin/pg_dump)")}"
STAMP=$(date +%Y%m%d-%H%M)
OUT="${1:-$PWD/pariksha-export-$STAMP.tar.gz}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo "==> Database ($("$PGBIN/psql" -d "$DB_NAME" -tAc 'show server_version'))"
"$PGBIN/pg_dump" -d "$DB_NAME" -Fc -f "$WORK/database.dump"

{
  echo "SOURCE_HOME=$HOME"
  echo "PG_VERSION=$("$PGBIN/psql" -d "$DB_NAME" -tAc 'show server_version' | awk '{print $1}')"
  echo "CREATED=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "# table rows"
  "$PGBIN/psql" -d "$DB_NAME" -tA -F' ' -c "
    SELECT format('%s.%s', schemaname, relname) FROM pg_stat_user_tables ORDER BY 1" |
  while read -r t; do
    echo "ROWS $t $("$PGBIN/psql" -d "$DB_NAME" -tAc "SELECT count(*) FROM $t")"
  done
} > "$WORK/MANIFEST"

echo "==> Files"
mkdir -p "$WORK/files"
[ -d "$HOME/viva-webapp/data" ] && tar $XATTR -C "$HOME" -cf - viva-webapp/data | tar -C "$WORK/files" -xf -
[ -d "$HOME/.hermes/workspace/viva-sessions" ] && tar $XATTR -C "$HOME" -cf - .hermes/workspace/viva-sessions | tar -C "$WORK/files" -xf -

tar $XATTR -C "$WORK" -czf "$OUT" MANIFEST database.dump files
echo "==> Wrote $OUT ($(du -h "$OUT" | cut -f1))"
grep -c '^ROWS' "$WORK/MANIFEST" | xargs echo "    tables:"
