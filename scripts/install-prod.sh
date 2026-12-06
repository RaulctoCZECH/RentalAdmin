#!/usr/bin/env bash
set -euo pipefail

# Interactive production installer for RentalAdmin (Docker Compose).
# Safe to run alongside an existing DEV instance when using a separate
# directory, Compose project name, and local port.

REPO_URL_DEFAULT="https://github.com/RaulctoCZECH/RentalAdmin.git"
BRANCH_DEFAULT="main"
INSTALL_DIR_DEFAULT="/opt/rental-prod"
PROJECT_NAME_DEFAULT="rental-prod"
PORT_DEFAULT="3002"

info() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*"; }
err()  { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || err "Missing required command: $1"
}

run_root() {
  if [[ "${EUID:-$(id -u)}" -eq 0 ]]; then
    "$@"
  else
    require_cmd sudo
    sudo "$@"
  fi
}

install_dependencies() {
  local need_apt=0
  for cmd in git openssl curl; do
    command -v "$cmd" >/dev/null 2>&1 || need_apt=1
  done

  if [[ "$need_apt" -eq 1 ]]; then
    if command -v apt-get >/dev/null 2>&1; then
      info "Installing base dependencies (git, openssl, curl, ca-certificates)"
      run_root apt-get update -qq
      run_root apt-get install -y -qq git openssl curl ca-certificates
    else
      err "Automatic dependency installation is supported on Debian/Ubuntu (apt-get). Please install git, openssl, curl, and Docker Compose v2 manually."
    fi
  fi

  if ! command -v docker >/dev/null 2>&1; then
    info "Installing Docker Engine and Docker Compose v2 plugin"
    curl -fsSL https://get.docker.com | run_root sh
    if command -v systemctl >/dev/null 2>&1; then
      run_root systemctl enable --now docker >/dev/null 2>&1 || true
    fi
  elif ! docker compose version >/dev/null 2>&1; then
    info "Installing Docker Compose v2 plugin"
    if command -v apt-get >/dev/null 2>&1; then
      run_root apt-get update -qq
      run_root apt-get install -y -qq docker-compose-plugin || curl -fsSL https://get.docker.com | run_root sh
    else
      err "Docker Compose v2 plugin is missing and apt-get is unavailable."
    fi
  fi
}

prompt() {
  local var_name="$1" label="$2" default_val="${3:-}" val=""
  if [[ -n "$default_val" ]]; then
    read -r -p "$label [$default_val]: " val
    val="${val:-$default_val}"
  else
    while [[ -z "$val" ]]; do
      read -r -p "$label: " val
    done
  fi
  printf -v "$var_name" '%s' "$val"
}

prompt_secret() {
  local var_name="$1" label="$2" val=""
  while [[ -z "$val" ]]; do
    read -r -s -p "$label: " val
    printf '\n' >&2
  done
  printf -v "$var_name" '%s' "$val"
}

rand_hex() { openssl rand -hex 24; }
rand_b64_32() { openssl rand -base64 32; }

info "Checking and installing prerequisites"
install_dependencies
require_cmd git
require_cmd docker
require_cmd openssl
docker compose version >/dev/null 2>&1 || err "Docker Compose v2 plugin is required."

AVAIL_KB=$(df -Pk / | awk 'NR==2 {print $4}')
if [[ "${AVAIL_KB:-0}" -lt 3145728 ]]; then
  warn "Less than 3 GB free on / (${AVAIL_KB} KB). Docker build may fail if disk fills up."
fi

info "Production configuration"
prompt REPO_URL "GitHub repository URL" "$REPO_URL_DEFAULT"
prompt BRANCH "Git branch" "$BRANCH_DEFAULT"
prompt INSTALL_DIR "Installation directory" "$INSTALL_DIR_DEFAULT"
prompt PROJECT_NAME "Docker Compose project name" "$PROJECT_NAME_DEFAULT"
prompt DOMAIN "Production domain (without https://)" "rental.example.com"
prompt PORT "Local loopback port (must not collide with DEV)" "$PORT_DEFAULT"

prompt ADMIN_EMAIL "Initial admin email" ""
prompt ADMIN_NAME "Initial admin full name" "Admin"
prompt_secret ADMIN_PASSWORD "Initial admin password"

read -r -s -p "Existing BACKUP_KEY (leave empty to generate a new 32-byte key): " BACKUP_KEY_INPUT
printf '\n'
BACKUP_KEY="${BACKUP_KEY_INPUT:-$(rand_b64_32)}"

info "Cloning repository into $INSTALL_DIR"
if [[ -d "$INSTALL_DIR/.git" ]]; then
  git -C "$INSTALL_DIR" fetch origin "$BRANCH"
  git -C "$INSTALL_DIR" checkout "$BRANCH"
  git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
else
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

ENV_FILE="$INSTALL_DIR/.env.prod"
info "Writing $ENV_FILE (chmod 600)"
DB_USER="rental"
DB_NAME="rental_prod"
DB_PASSWORD="$(rand_hex)"
COOKIE_SECRET="$(rand_hex)"
JWT_SECRET="$(rand_hex)"
TOTP_ENCRYPTION_KEY="$(rand_hex)"
DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@postgres:5432/${DB_NAME}"

umask 077
cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=${PORT}
HOST=0.0.0.0
CORS_ORIGIN=https://${DOMAIN}
COOKIE_DOMAIN=
DB_USER=${DB_USER}
DB_NAME=${DB_NAME}
DB_PASSWORD=${DB_PASSWORD}
DATABASE_URL=${DATABASE_URL}
COOKIE_SECRET=${COOKIE_SECRET}
JWT_SECRET=${JWT_SECRET}
TOTP_ENCRYPTION_KEY=${TOTP_ENCRYPTION_KEY}
BACKUP_KEY=${BACKUP_KEY}
EOF
chmod 600 "$ENV_FILE"

COMPOSE=(docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE")

info "Building production Docker image"
"${COMPOSE[@]}" build app

info "Starting PostgreSQL"
"${COMPOSE[@]}" up -d postgres

info "Running database migrations"
"${COMPOSE[@]}" run --rm --no-deps app node --input-type=module -e \
  "import {runMigrations} from './dist/db/runMigrations.js'; import {closeDatabase} from './dist/db/index.js'; await runMigrations(); await closeDatabase();"

info "Creating initial admin account"
ADMIN_OPERATION=create \
ADMIN_EMAIL="$ADMIN_EMAIL" \
ADMIN_NAME="$ADMIN_NAME" \
ADMIN_PASSWORD="$ADMIN_PASSWORD" \
"${COMPOSE[@]}" run --rm --no-deps \
  -e ADMIN_OPERATION -e ADMIN_EMAIL -e ADMIN_NAME -e ADMIN_PASSWORD \
  app node ops/admin.mjs

info "Starting app and backup services"
"${COMPOSE[@]}" up -d app backup

info "Checking application readiness"
"${COMPOSE[@]}" exec -T app node ops/readiness.mjs || warn "Readiness check reported warnings; review output above."

info "Installation complete!"
cat <<EOF

Next steps:
1. Point your reverse proxy (Nginx / Caddy) for https://${DOMAIN} to http://127.0.0.1:${PORT}
   Example Nginx location block:
     server {
       server_name ${DOMAIN};
       location / {
         proxy_pass http://127.0.0.1:${PORT};
         proxy_set_header Host \$host;
         proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
         proxy_set_header X-Forwarded-Proto \$scheme;
       }
     }
2. Keep BACKUP_KEY from ${ENV_FILE} in a safe place (password manager) — it is required to decrypt .backup files on another server.
3. Log in at https://${DOMAIN} with ${ADMIN_EMAIL} and complete company details in Settings.
EOF
