#!/usr/bin/env bash
# MaCompta Web — sauvegarde cohérente base PostgreSQL + stockage (pièces jointes et archives e-facture).
#
# Usage :
#   scripts/backup.sh
#   BACKUP_MODE=local DATABASE_URL="postgresql://..." STORAGE_DIR="./storage" scripts/backup.sh
#
# Variables d'environnement :
#   BACKUP_DIR              répertoire de sortie (défaut : ./backups)
#   BACKUP_MODE             docker (défaut si docker compose est disponible) ou local
#   BACKUP_RETENTION_DAYS   purge des sauvegardes plus anciennes (défaut : 30, 0 = désactivée)
#   PG_SERVICE              service Compose PostgreSQL (défaut : postgres)
#   APP_SERVICE             service Compose propriétaire du volume de stockage (défaut : app)
#   POSTGRES_USER           utilisateur PostgreSQL en mode docker (défaut : macompta)
#   POSTGRES_DB             base PostgreSQL en mode docker (défaut : macompta)
#   STORAGE_VOLUME          volume Docker du stockage (détecté depuis le conteneur app par défaut)
#   STORAGE_CONTAINER_PATH  point de montage du stockage dans le conteneur app (défaut : /app/storage)
#   DATABASE_URL            connexion PostgreSQL en mode local (obligatoire)
#   STORAGE_DIR             répertoire de stockage en mode local (obligatoire)
#   BACKUP_AGE_RECIPIENT    si défini : chiffre les fichiers avec age (age -r ...)
#   BACKUP_GPG_RECIPIENT    si défini : chiffre les fichiers avec gpg (gpg -e -r ...)
#   TAR_IMAGE               image utilisée pour archiver le volume Docker (défaut : alpine:3.20)
#
# Sorties dans BACKUP_DIR :
#   db-<horodatage>.dump         dump PostgreSQL format custom (compressé, vérifié avec pg_restore -l)
#   storage-<horodatage>.tar.gz  archive du volume STORAGE_DIR (vérifiée)
#   SHA256SUMS                   empreintes des fichiers produits (ou .age/.gpg si chiffrés)
#
# Restauration : voir docs/BACKUP.md.

set -euo pipefail
umask 077

log() { printf '[backup] %s\n' "$*" >&2; }
die() { printf '[backup] ERREUR : %s\n' "$*" >&2; exit 1; }

if [[ -n "${BACKUP_MODE:-}" ]]; then
  MODE="$BACKUP_MODE"
elif command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1 && docker compose ps --status running --services 2>/dev/null | grep -qx "${APP_SERVICE:-app}"; then
  MODE="docker"
else
  MODE="local"
fi
[[ "$MODE" == "docker" || "$MODE" == "local" ]] || die "BACKUP_MODE invalide : $MODE (attendu : docker ou local)"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
PG_SERVICE="${PG_SERVICE:-postgres}"
APP_SERVICE="${APP_SERVICE:-app}"
POSTGRES_USER="${POSTGRES_USER:-macompta}"
POSTGRES_DB="${POSTGRES_DB:-macompta}"
STORAGE_CONTAINER_PATH="${STORAGE_CONTAINER_PATH:-/app/storage}"
TAR_IMAGE="${TAR_IMAGE:-alpine:3.20}"
STAMP="$(date +%F-%H%M%S)"

[[ "$BACKUP_RETENTION_DAYS" =~ ^[0-9]+$ ]] || die "BACKUP_RETENTION_DAYS doit être un entier positif ou nul"

mkdir -p "$BACKUP_DIR"
BACKUP_DIR_ABS="$(cd "$BACKUP_DIR" && pwd)"

if [[ "$MODE" == "docker" ]]; then
  docker compose version >/dev/null 2>&1 || die "docker compose est requis en mode docker"
  if [[ -z "${STORAGE_VOLUME:-}" ]]; then
    APP_ID="$(docker compose ps -q "$APP_SERVICE" 2>/dev/null | head -n1 || true)"
    [[ -n "$APP_ID" ]] || die "conteneur $APP_SERVICE introuvable (démarrer la stack ou définir STORAGE_VOLUME)"
    STORAGE_VOLUME="$(docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$STORAGE_CONTAINER_PATH\"}}{{.Name}}{{end}}{{end}}" "$APP_ID")"
    [[ -n "$STORAGE_VOLUME" ]] || die "volume monté sur $STORAGE_CONTAINER_PATH introuvable pour $APP_SERVICE (définir STORAGE_VOLUME)"
  fi
  docker volume inspect "$STORAGE_VOLUME" >/dev/null 2>&1 || die "volume Docker introuvable : $STORAGE_VOLUME"
else
  [[ -n "${DATABASE_URL:-}" ]] || die "DATABASE_URL est requis en mode local"
  [[ -n "${STORAGE_DIR:-}" ]] || die "STORAGE_DIR est requis en mode local"
  [[ -d "$STORAGE_DIR" ]] || die "STORAGE_DIR introuvable : $STORAGE_DIR"
  command -v pg_dump >/dev/null 2>&1 || die "pg_dump introuvable (mode local)"
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore introuvable (mode local)"
fi

if [[ -n "${BACKUP_AGE_RECIPIENT:-}" && -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
  die "Choisir soit BACKUP_AGE_RECIPIENT, soit BACKUP_GPG_RECIPIENT, pas les deux"
fi
if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
  command -v age >/dev/null 2>&1 || die "age introuvable pour BACKUP_AGE_RECIPIENT"
  ENCRYPT_SUFFIX=".age"
elif [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
  command -v gpg >/dev/null 2>&1 || die "gpg introuvable pour BACKUP_GPG_RECIPIENT"
  ENCRYPT_SUFFIX=".gpg"
else
  ENCRYPT_SUFFIX=""
fi

DB_TMP="${BACKUP_DIR_ABS}/db-${STAMP}.dump"
STORAGE_TMP="${BACKUP_DIR_ABS}/storage-${STAMP}.tar.gz"
TMP_FILES=("$DB_TMP" "$STORAGE_TMP")
cleanup() {
  local f
  for f in "${TMP_FILES[@]}"; do
    rm -f -- "$f" "${f}${ENCRYPT_SUFFIX}"
  done
}
trap cleanup EXIT

# Protège contre deux sauvegardes simultanées dans le même répertoire.
if command -v flock >/dev/null 2>&1; then
  exec 9>"${BACKUP_DIR_ABS}/.backup.lock"
  flock -n 9 || die "une sauvegarde est déjà en cours dans ${BACKUP_DIR_ABS}"
fi

log "début de la sauvegarde (${MODE}) — horodatage ${STAMP}"

# 1) Dump PostgreSQL (format custom) + vérification de lisibilité
if [[ "$MODE" == "docker" ]]; then
  log "dump PostgreSQL via le service ${PG_SERVICE}…"
  docker compose exec -T "$PG_SERVICE" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$DB_TMP"
  docker compose exec -T "$PG_SERVICE" pg_restore -l < "$DB_TMP" > /dev/null \
    || die "le dump PostgreSQL produit est illisible (pg_restore -l)"
else
  log "dump PostgreSQL via DATABASE_URL…"
  pg_dump -Fc --dbname="$DATABASE_URL" -f "$DB_TMP"
  pg_restore -l "$DB_TMP" > /dev/null || die "le dump PostgreSQL produit est illisible (pg_restore -l)"
fi
[[ -s "$DB_TMP" ]] || die "dump PostgreSQL vide"

# 2) Archive du stockage (pièces jointes + archives e-facture) + vérification
if [[ "$MODE" == "docker" ]]; then
  log "archive du volume ${STORAGE_VOLUME}…"
  docker run --rm \
    -v "${STORAGE_VOLUME}:/data:ro" \
    -v "${BACKUP_DIR_ABS}:/backup" \
    "$TAR_IMAGE" tar czf "/backup/$(basename "$STORAGE_TMP")" -C /data .
  docker run --rm \
    -v "${BACKUP_DIR_ABS}:/backup:ro" \
    "$TAR_IMAGE" tar tzf "/backup/$(basename "$STORAGE_TMP")" > /dev/null \
    || die "archive du stockage illisible"
else
  log "archive du stockage ${STORAGE_DIR}…"
  STORAGE_PARENT="$(dirname "$STORAGE_DIR")"
  STORAGE_BASE="$(basename "$STORAGE_DIR")"
  tar czf "$STORAGE_TMP" -C "$STORAGE_PARENT" "$STORAGE_BASE"
  tar tzf "$STORAGE_TMP" > /dev/null || die "archive du stockage illisible"
fi
[[ -s "$STORAGE_TMP" ]] || die "archive du stockage vide"
chmod 600 "$STORAGE_TMP"

# 3) Chiffrement optionnel
FINAL_FILES=()
encrypt_file() {
  local src="$1"
  if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
    age -r "$BACKUP_AGE_RECIPIENT" -o "${src}${ENCRYPT_SUFFIX}" "$src"
    rm -f -- "$src"
    FINAL_FILES+=("${src}${ENCRYPT_SUFFIX}")
  elif [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
    gpg --batch --yes --trust-model always -e -r "$BACKUP_GPG_RECIPIENT" -o "${src}${ENCRYPT_SUFFIX}" "$src"
    rm -f -- "$src"
    FINAL_FILES+=("${src}${ENCRYPT_SUFFIX}")
  else
    FINAL_FILES+=("$src")
  fi
}
encrypt_file "$DB_TMP"
encrypt_file "$STORAGE_TMP"

# 4) Empreintes SHA-256
SUMS_FILE="${BACKUP_DIR_ABS}/SHA256SUMS"
if command -v sha256sum >/dev/null 2>&1; then
  (
    cd "$BACKUP_DIR_ABS"
    for f in "${FINAL_FILES[@]}"; do sha256sum "$(basename "$f")"; done
  ) > "${SUMS_FILE}.new"
elif command -v shasum >/dev/null 2>&1; then
  (
    cd "$BACKUP_DIR_ABS"
    for f in "${FINAL_FILES[@]}"; do shasum -a 256 "$(basename "$f")"; done
  ) > "${SUMS_FILE}.new"
else
  log "sha256sum/shasum introuvable — empreintes non générées"
fi
[[ -f "${SUMS_FILE}.new" ]] && mv -f "${SUMS_FILE}.new" "$SUMS_FILE"
trap - EXIT

# 5) Purge des anciennes sauvegardes (durée en jours, 0 = désactivée)
if [[ "$BACKUP_RETENTION_DAYS" -gt 0 ]]; then
  find "$BACKUP_DIR_ABS" -maxdepth 1 -type f \
    \( -name 'db-*.dump' -o -name 'db-*.dump.age' -o -name 'db-*.dump.gpg' \
       -o -name 'storage-*.tar.gz' -o -name 'storage-*.tar.gz.age' -o -name 'storage-*.tar.gz.gpg' \) \
    -mtime +"$BACKUP_RETENTION_DAYS" -delete
fi

log "sauvegarde terminée dans ${BACKUP_DIR_ABS} :"
for f in "${FINAL_FILES[@]}"; do
  log "  - $(basename "$f") ($(wc -c < "$f" | tr -d ' ') octets)"
done
[[ -f "$SUMS_FILE" ]] && log "  - $(basename "$SUMS_FILE")"
log "penser à copier ces fichiers hors site et à tester la restauration (docs/BACKUP.md)"
