#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# RentalAdmin — Interactive Production Installer
# ==============================================================================

REPO_URL_DEFAULT="https://github.com/RaulctoCZECH/RentalAdmin.git"
BRANCH_DEFAULT="main"
INSTALL_DIR_DEFAULT="${HOME}/rental-prod"
PROJECT_NAME_DEFAULT="rental-prod"
PORT_DEFAULT="3002"

# Colors
C_RESET='\033[0m'
C_BOLD='\033[1m'
C_DIM='\033[2m'
C_BLUE='\033[1;34m'
C_CYAN='\033[1;36m'
C_GREEN='\033[1;32m'
C_YELLOW='\033[1;33m'
C_RED='\033[1;31m'

banner() {
  printf "\n${C_CYAN}${C_BOLD}"
  printf "╔══════════════════════════════════════════════════════════════╗\n"
  printf "║              RentalAdmin — Production Installer              ║\n"
  printf "╚══════════════════════════════════════════════════════════════╝\n"
  printf "${C_RESET}\n"
}

step()  { printf "\n${C_BLUE}[%s]${C_RESET} ${C_BOLD}%s${C_RESET}\n" "$1" "$2"; }
ok()    { printf "${C_GREEN}  ✓${C_RESET} %s\n" "$*"; }
hint()  { printf "${C_DIM}    %s${C_RESET}\n" "$*"; }
warn()  { printf "${C_YELLOW}  ! %s${C_RESET}\n" "$*"; }
err()   { printf "${C_RED}  ✗ %s${C_RESET}\n" "$*" >&2; exit 1; }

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
      hint "Installing base tools (git, openssl, curl, ca-certificates)..."
      run_root apt-get update -qq
      run_root apt-get install -y -qq git openssl curl ca-certificates
    else
      err "Automatic setup supports Debian/Ubuntu (apt-get). Please install git, openssl, curl, and Docker Compose v2 manually."
    fi
  fi

  if ! command -v docker >/dev/null 2>&1; then
    hint "Installing Docker Engine and Docker Compose v2 plugin..."
    curl -fsSL https://get.docker.com | run_root sh
    if command -v systemctl >/dev/null 2>&1; then
      run_root systemctl enable --now docker >/dev/null 2>&1 || true
    fi
  elif ! docker compose version >/dev/null 2>&1; then
    hint "Installing Docker Compose v2 plugin..."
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
    printf "${C_CYAN}?${C_RESET} ${C_BOLD}%s${C_RESET} ${C_DIM}[%s]${C_RESET}: " "$label" "$default_val"
    read -r val
    val="${val:-$default_val}"
  else
    while [[ -z "$val" ]]; do
      printf "${C_CYAN}?${C_RESET} ${C_BOLD}%s${C_RESET}: " "$label"
      read -r val
    done
  fi
  printf -v "$var_name" '%s' "$val"
}

prompt_secret() {
  local var_name="$1" label="$2" min_len="${3:-1}" val=""
  while true; do
    printf "${C_CYAN}?${C_RESET} ${C_BOLD}%s${C_RESET}: " "$label"
    read -r -s val
    printf '\n'
    if [[ ${#val} -lt "$min_len" ]]; then
      warn "Value must be at least ${min_len} characters long."
      continue
    fi
    break
  done
  printf -v "$var_name" '%s' "$val"
}

rand_hex() { openssl rand -hex 24; }
rand_b64_32() { openssl rand -base64 32; }

banner

step "1/6" "Checking system prerequisites"
install_dependencies
require_cmd git
require_cmd docker
require_cmd openssl
docker compose version >/dev/null 2>&1 || err "Docker Compose v2 plugin is required."
ok "git, openssl, docker, and docker compose v2 are ready."

AVAIL_KB=$(df -Pk / | awk 'NR==2 {print $4}')
if [[ "${AVAIL_KB:-0}" -lt 3145728 ]]; then
  warn "Less than 3 GB free disk space on / (${AVAIL_KB} KB). Docker build may fail if disk fills up."
fi

step "2/6" "Configuration"
hint "Where to download the source code and which branch to use:"
prompt REPO_URL "GitHub repository URL" "$REPO_URL_DEFAULT"
prompt BRANCH "Git branch" "$BRANCH_DEFAULT"
prompt INSTALL_DIR "Installation directory (must be writable by current user)" "$INSTALL_DIR_DEFAULT"
prompt PROJECT_NAME "Docker Compose project name (isolates containers & volumes)" "$PROJECT_NAME_DEFAULT"

printf "\n"
hint "Public domain (used for CORS) and local loopback port for your reverse proxy:"
prompt DOMAIN "Production domain (without https://)" "rental.example.com"
prompt PORT "Local loopback port (127.0.0.1:<port>)" "$PORT_DEFAULT"

printf "\n"
hint "Initial administrator account for logging into RentalAdmin:"
prompt ADMIN_EMAIL "Admin email" ""
prompt ADMIN_NAME "Admin full name" "Admin"
prompt_secret ADMIN_PASSWORD "Admin password (hidden, min. 12 chars)" 12

printf "\n"
hint "Backup encryption key protects .backup files (e.g. for Google Drive)."
hint "Leave empty to generate a new 32-byte key automatically."
printf "${C_CYAN}?${C_RESET} ${C_BOLD}Existing BACKUP_KEY (optional)${C_RESET}: "
read -r -s BACKUP_KEY_INPUT
printf '\n'
BACKUP_KEY="${BACKUP_KEY_INPUT:-$(rand_b64_32)}"

step "3/6" "Downloading repository"
if [[ -d "$INSTALL_DIR/.git" ]]; then
  hint "Updating existing repository in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" fetch origin "$BRANCH"
  git -C "$INSTALL_DIR" checkout "$BRANCH"
  git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
else
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
fi
ok "Repository ready at $INSTALL_DIR"

cd "$INSTALL_DIR"

ENV_FILE="$INSTALL_DIR/.env.prod"
step "4/6" "Generating environment secrets ($ENV_FILE)"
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
ok "Secrets written to $ENV_FILE (permissions 600)."

COMPOSE=(docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE")

step "5/6" "Building image & initializing database"
hint "Building production Docker image..."
"${COMPOSE[@]}" build app

hint "Starting PostgreSQL and waiting for it to become healthy..."
"${COMPOSE[@]}" up -d --wait postgres

hint "Running database migrations..."
"${COMPOSE[@]}" run --rm --no-deps app node --input-type=module -e \
  "import {runMigrations} from './dist/db/runMigrations.js'; import {closeDatabase} from './dist/db/index.js'; await runMigrations(); await closeDatabase();"

hint "Creating initial administrator account..."
ADMIN_OPERATION=create \
ADMIN_EMAIL="$ADMIN_EMAIL" \
ADMIN_NAME="$ADMIN_NAME" \
ADMIN_PASSWORD="$ADMIN_PASSWORD" \
"${COMPOSE[@]}" run --rm --no-deps \
  -e ADMIN_OPERATION -e ADMIN_EMAIL -e ADMIN_NAME -e ADMIN_PASSWORD \
  app node ops/admin.mjs
ok "Database migrated and admin account created."

step "6/6" "Starting services & verifying readiness"
"${COMPOSE[@]}" up -d app backup
"${COMPOSE[@]}" exec -T app node ops/readiness.mjs || warn "Readiness check reported warnings; review output above."

printf "\n${C_GREEN}${C_BOLD}"
printf "╔══════════════════════════════════════════════════════════════╗\n"
printf "║                   Installation Complete!                     ║\n"
printf "╚══════════════════════════════════════════════════════════════╝\n"
printf "${C_RESET}\n"

cat <<EOF
Next steps:
  1. Point your reverse proxy (Nginx / Caddy) for https://${DOMAIN} to http://127.0.0.1:${PORT}
     Example Nginx block:
       server {
         server_name ${DOMAIN};
         location / {
           proxy_pass http://127.0.0.1:${PORT};
           proxy_set_header Host \$host;
           proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto \$scheme;
         }
       }

  2. Save BACKUP_KEY from ${ENV_FILE} in a password manager.
     You will need it to decrypt .backup files if you ever migrate servers.

  3. Open https://${DOMAIN}, log in as ${ADMIN_EMAIL}, and complete your company details in Settings.
EOF
