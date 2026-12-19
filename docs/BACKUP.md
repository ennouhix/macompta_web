# Sauvegarde et restauration

MaCompta Web stocke deux types de données à sauvegarder **ensemble** pour garantir la cohérence :

1. **La base PostgreSQL** (documents, écritures, paiements, paramètres, journal d'audit, utilisateurs…).
2. **Le répertoire de stockage `STORAGE_DIR`** (pièces jointes, archives de payloads/réponses e-facture). En Docker, il correspond au volume nommé `macompta_storage` (volume Compose `<projet>_macompta_storage`).

> Une sauvegarde de la base seule ne permet pas de restaurer les pièces jointes et archives e-facture, et inversement. Sauvegardez les deux au même moment (ou à un instant aussi proche que possible) et conservez ensemble les archives générées.

## Sauvegarde avec Docker Compose

Adapter `PROJECT` au nom du projet Compose (`docker compose ls` ou préfixe des volumes retournés par `docker volume ls`).

```bash
# 1. Dump PostgreSQL (format custom compressé)
docker compose exec -T postgres pg_dump -U macompta -d macompta -Fc > backup-db-$(date +%F-%H%M).dump

# 2. Archive du stockage (pièces jointes + archives e-facture)
docker run --rm \
  -v "${PROJECT:-comptamar}_macompta_storage:/data:ro" \
  -v "$PWD:/backup" \
  alpine:3.20 tar czf /backup/backup-storage-$(date +%F-%H%M).tar.gz -C /data .
```

Vérifier la lisibilité du dump :

```bash
docker compose exec -T postgres pg_restore -l < backup-db-AAAA-MM-JJ-HHMM.dump | head
```

## Sauvegarde hors Docker (installation locale)

```bash
# Dump de la base (adapter DATABASE_URL ou les paramètres pg_dump)
pg_dump -Fc --dbname="$DATABASE_URL" -f backup-db-$(date +%F-%H%M).dump

# Archive du répertoire de stockage
tar czf backup-storage-$(date +%F-%H%M).tar.gz -C "$(dirname "$STORAGE_DIR")" "$(basename "$STORAGE_DIR")"
```

## Restauration

> Si les sauvegardes sont chiffrées (`.age` / `.gpg`), les déchiffrer au préalable (`age -d -i cle.txt db-....dump.age > db-....dump`, `gpg -d -o db-....dump db-....dump.gpg`) et vérifier les empreintes avec `sha256sum -c SHA256SUMS`.

### 1. Base de données

```bash
# Arrêter l'application pour éviter les écritures pendant la restauration
docker compose stop app scheduler

# Recréer une base propre puis restaurer
docker compose exec -T postgres dropdb -U macompta --if-exists macompta
docker compose exec -T postgres createdb -U macompta macompta
docker compose exec -T postgres pg_restore -U macompta -d macompta --no-owner --clean --if-exists < backup-db-AAAA-MM-JJ-HHMM.dump

# Alternative : restauration dans une base neuve avec l'image applicative
# (les migrations sont appliquées au démarrage suivant)
```

### 2. Stockage

```bash
docker run --rm \
  -v "${PROJECT:-comptamar}_macompta_storage:/data" \
  -v "$PWD:/backup:ro" \
  alpine:3.20 sh -c 'rm -rf /data/* && tar xzf /backup/backup-storage-AAAA-MM-JJ-HHMM.tar.gz -C /data'
```

### 3. Redémarrage et vérification

```bash
docker compose up -d app scheduler
curl -fsS http://localhost:13000/api/health
```

Vérifications post-restauration :

- connexion avec un compte existant ;
- ouverture d'une facture validée et téléchargement de son PDF ;
- téléchargement d'une pièce jointe et d'une archive e-facture ;
- contrôle de cohérence TVA et balance comptable dans l'application.

> En cas de restauration dans un environnement neuf, définir `SEED_DEMO=false` pour ne pas exécuter le seed de démonstration.

## Bonnes pratiques

- **Fréquence** : sauvegarde quotidienne automatique (cron système ou tâche planifiée), avec rétention (par exemple 7 quotidiennes, 4 hebdomadaires, 3 mensuelles).
- **Chiffrement et stockage hors site** : chiffrer les archives (age/GPG ou volume chiffré) et les copier vers un emplacement distant.
- **Tests de restauration** : tester périodiquement la restauration complète (base + stockage) dans un environnement isolé.
- **Secrets** : sauvegarder séparément et de façon sécurisée `AUTH_SECRET`, `CRON_SECRET`, les identifiants SMTP et les mots de passe de base de données (ne jamais les inclure dans les archives de données).
- **Cohérence** : éviter les sauvegardes pendant les migrations ; pour un arrêt planifié, arrêter `app` et `scheduler` avant le dump.

## Script fourni : `scripts/backup.sh`

Le dépôt fournit un script testé qui réalise une sauvegarde cohérente (dump PostgreSQL vérifié par `pg_restore -l`, archive du stockage vérifiée, empreintes SHA-256, chiffrement optionnel, purge par ancienneté) :

```bash
# Stack Docker Compose (mode détecté automatiquement si le service app tourne)
BACKUP_DIR=./backups scripts/backup.sh

# Chiffrement avec age (ou BACKUP_GPG_RECIPIENT pour gpg)
BACKUP_DIR=./backups BACKUP_AGE_RECIPIENT=age1... scripts/backup.sh

# Installation locale sans Docker
BACKUP_MODE=local BACKUP_DIR=./backups \
  DATABASE_URL="postgresql://macompta:motdepasse@localhost:5432/macompta" \
  STORAGE_DIR=./storage scripts/backup.sh
```

Variables principales : `BACKUP_MODE` (`docker`/`local`), `BACKUP_DIR` (défaut `./backups`), `BACKUP_RETENTION_DAYS` (défaut 30, `0` désactive la purge), `PG_SERVICE`/`APP_SERVICE`/`POSTGRES_USER`/`POSTGRES_DB`, `STORAGE_VOLUME` (détecté depuis le montage du conteneur `app`), `BACKUP_AGE_RECIPIENT` ou `BACKUP_GPG_RECIPIENT`, `TAR_IMAGE`.

Sorties : `db-<horodatage>.dump`, `storage-<horodatage>.tar.gz` (suffixés `.age`/`.gpg` si chiffrés) et `SHA256SUMS`. Un verrou (`flock`) empêche deux sauvegardes simultanées.

Planification quotidienne par cron (adapter le chemin et l'utilisateur) :

```cron
15 2 * * * cd /srv/macompta && BACKUP_DIR=/srv/backups /srv/macompta/scripts/backup.sh >> /var/log/macompta-backup.log 2>&1
```

> Vérifier le code de sortie, la présence des fichiers du jour et copier les archives hors site. Tester périodiquement une restauration complète dans un environnement isolé.

## Exemple minimal sans le script

```bash
#!/usr/bin/env bash
set -euo pipefail
cd /srv/macompta
STAMP=$(date +%F-%H%M)
mkdir -p backups
docker compose exec -T postgres pg_dump -U macompta -d macompta -Fc > "backups/db-${STAMP}.dump"
docker run --rm -v macompta_macompta_storage:/data:ro -v "$PWD/backups:/backup" alpine:3.20 \
  tar czf "/backup/storage-${STAMP}.tar.gz" -C /data .
# Purge des sauvegardes de plus de 30 jours
find backups -type f -mtime +30 -delete
```
