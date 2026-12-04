#!/usr/bin/env bash
# One-time setup of the Pariksha API on a fresh Ubuntu 24.04 server.
#
#   sudo bash setup-server.sh <api-domain> <frontend-origin> [branch]
#   e.g. sudo DATA_HOME=/Users/vishalshivakumar bash setup-server.sh api.gurusish.in https://gurusish.in DEV
#
# Point the API domain's DNS A record at this server before running it, so
# Caddy can obtain the HTTPS certificate.
#
# PostgreSQL is installed at exactly PG_VERSION (default 18.1, the version the
# app was developed on) and held there, so apt upgrades never change it.
# To move existing data in afterwards, see import-data.sh.
set -euo pipefail

API_DOMAIN="${1:?usage: setup-server.sh <api-domain> <frontend-origin> [branch]}"
FRONTEND_ORIGIN="${2:?usage: setup-server.sh <api-domain> <frontend-origin> [branch]}"
BRANCH="${3:-DEV}"
REPO="${REPO:-https://github.com/vishal152354/LMS-gurusish.git}"
APP_DIR=/opt/pariksha
APP_USER=pariksha
# The service user's home holds uploads (~/viva-webapp/data) and knowledge graphs (~/.hermes).
# Stored file paths include this folder, so when moving data from another machine set it to
# that machine's home (e.g. DATA_HOME=/Users/vishalshivakumar) and the paths stay valid as-is.
DATA_HOME="${DATA_HOME:-/var/lib/pariksha}"
PG_MAJOR=18
PG_VERSION="${PG_VERSION:-18.1}"
DB_NAME=pariksha
DB_LOCALE=en_US.UTF-8
DB_TIMEZONE="${DB_TIMEZONE:-Asia/Kolkata}"

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
. /etc/os-release
[ "$VERSION_CODENAME" = noble ] || echo "WARNING: written for Ubuntu 24.04 (noble); this is $PRETTY_NAME"

echo "==> System packages"
apt-get update -qq
apt-get install -y -qq git python3 python3-venv python3-pip curl ca-certificates locales \
  debian-keyring debian-archive-keyring apt-transport-https gnupg
locale-gen "$DB_LOCALE" >/dev/null

echo "==> PostgreSQL $PG_VERSION (pinned)"
install -d /usr/share/postgresql-common/pgdg
KEY=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
curl -fsSL -o "$KEY" https://www.postgresql.org/media/keys/ACCC4CF8.asc
# current repo, plus the archive that keeps every older minor release
echo "deb [signed-by=$KEY] https://apt.postgresql.org/pub/repos/apt $VERSION_CODENAME-pgdg main" > /etc/apt/sources.list.d/pgdg.list
echo "deb [signed-by=$KEY] https://apt-archive.postgresql.org/pub/repos/apt $VERSION_CODENAME-pgdg-archive main" > /etc/apt/sources.list.d/pgdg-archive.list
apt-get update -qq
PKG_VER="$(apt-cache madison postgresql-$PG_MAJOR | awk -v v="$PG_VERSION-" 'index($3, v) == 1 {print $3; exit}')"
[ -n "$PKG_VER" ] || { echo "PostgreSQL $PG_VERSION is not available for $VERSION_CODENAME"; exit 1; }
apt-get install -y -qq --allow-downgrades \
  "postgresql-$PG_MAJOR=$PKG_VER" "postgresql-client-$PG_MAJOR=$PKG_VER" "libpq5=$PKG_VER"
apt-mark hold "postgresql-$PG_MAJOR" "postgresql-client-$PG_MAJOR" libpq5 >/dev/null
systemctl enable postgresql >/dev/null 2>&1 || true
pg_ctlcluster "$PG_MAJOR" main status >/dev/null 2>&1 || pg_ctlcluster "$PG_MAJOR" main start
sudo -u postgres psql -tAc "select version()"

echo "==> Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy
fi

echo "==> Service user (home: $DATA_HOME)"
mkdir -p "$(dirname "$DATA_HOME")"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "$DATA_HOME" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_HOME" && chown "$APP_USER:$APP_USER" "$DATA_HOME"

echo "==> Database"
# The app connects over the local socket as the 'pariksha' OS user (peer auth): no password needed.
sudo -u postgres psql -qtAc "SELECT 1 FROM pg_roles WHERE rolname='$APP_USER'" | grep -q 1 \
  || sudo -u postgres createuser "$APP_USER"
sudo -u postgres psql -qtAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
  || sudo -u postgres createdb --owner="$APP_USER" --encoding=UTF8 --locale-provider=libc \
       --locale="$DB_LOCALE" --template=template0 "$DB_NAME"
sudo -u postgres psql -qc "ALTER DATABASE $DB_NAME SET timezone TO '$DB_TIMEZONE'"

echo "==> Code ($BRANCH)"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "==> Python environment (a few minutes)"
sudo -u "$APP_USER" bash -c "
  cd $APP_DIR/viva-webapp
  [ -d venv ] || python3 -m venv venv
  ./venv/bin/pip install -q --upgrade pip
  ./venv/bin/pip install -q -r requirements.txt
  ./venv/bin/pip install -q -e ../hermes-agent
"

echo "==> Configuration"
ENV_FILE="$APP_DIR/viva-webapp/.env"
if [ ! -f "$ENV_FILE" ]; then
  # Only what the app needs. No PROFESSOR_/ADMIN_PASSWORD: those would overwrite the
  # logins already stored in an imported database.
  cat > "$ENV_FILE" <<ENV
HERMES_API_URL=https://openrouter.ai/api/v1
HERMES_MODEL=nvidia/nemotron-3.5-super-vl:free
HERMES_API_TIMEOUT=75
HERMES_API_KEY=
DATABASE_URL=postgresql:///$DB_NAME
TOKEN_SECRET=$(openssl rand -hex 32)
CORS_ORIGINS=$FRONTEND_ORIGIN
APP_URL=$FRONTEND_ORIGIN
HERMES_BIN=$APP_DIR/viva-webapp/venv/bin/hermes
EDGE_TTS_BIN=$APP_DIR/viva-webapp/venv/bin/edge-tts
ENV
fi
chown "$APP_USER:$APP_USER" "$ENV_FILE"; chmod 600 "$ENV_FILE"

echo "==> systemd service"
install -m 644 "$HERE/pariksha-api.service" /etc/systemd/system/pariksha-api.service
systemctl daemon-reload
systemctl enable pariksha-api >/dev/null
# Not started yet: import existing data first, or start it yourself for an empty install.

echo "==> Caddy site"
mkdir -p /var/log/caddy && chown caddy:caddy /var/log/caddy
sed "s|__API_DOMAIN__|$API_DOMAIN|g" "$HERE/Caddyfile.template" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl reload caddy || systemctl restart caddy

if command -v ufw >/dev/null; then ufw allow OpenSSH >/dev/null; ufw allow 80,443/tcp >/dev/null; fi

cat <<MSG

Done. Remaining steps:
  1. Put your OpenRouter key in $ENV_FILE  (HERMES_API_KEY=…)
  2. Either import your existing data:
       sudo bash $APP_DIR/deploy/import-data.sh /path/to/pariksha-export-….tar.gz
     or, for an empty install:
       sudo systemctl start pariksha-api
  3. Check https://$API_DOMAIN/health from your laptop.
MSG
