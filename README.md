# MaCompta Web

SaaS multi-entreprises de gestion commerciale et de conformité pour les PME marocaines (SARL, SA, auto-entrepreneurs, cabinets comptables).

Interface **fr / ar (RTL complet) / en**, devise **MAD**, fuseau **Africa/Casablanca**, montants stockés et calculés en **entiers de centimes** (aucun flottant).

## Fonctionnalités

- **Sociétés & rôles** : multi-sociétés par utilisateur, rôles `OWNER`, `ADMIN`, `ACCOUNTANT`, `SALES`, `READER`, isolation stricte par société (`companyId` + extension Prisma `forCompany`), journal d'audit.
- **Tiers & catalogue** : clients/fournisseurs (ICE, IF, RC, patente, CNSS), import CSV, produits et services, banques (RIB marocain avec clé mod 97).
- **Documents commerciaux** : devis, factures, avoirs, bons de commande, factures d'achat ; numérotation continue par société/type/exercice (`FA/2026/0001`) transactionnelle ; validation irréversible (triggers PostgreSQL), avoirs plafonnés au restant de la facture d'origine.
- **PDF** : facture conforme FR/AR (en-tête société complet, ICE client, lignes, récapitulatif TVA par taux, RIB, conditions de paiement et retard, mention d'exonération, total en toutes lettres via `amountToWordsFr` / `amountToWordsAr`, mise en page RTL arabe).
- **TVA** : rapports mensuels/trimestriels, régimes **débits** ou **encaissements** (paiements alloués), sections TVA facturée par taux / récupérable immobilisations / récupérable charges / TVA due / crédit, exports **PDF, CSV, XLSX**, rubriques configurables, balance âgée, journaux ventes/achats, contrôle de cohérence comptes TVA ↔ rapport TVA.
- **Encaissements** : paiements alloués à plusieurs factures (partiel, trop-perçu), chèques et effets (reçus/émis) avec workflow historisé `DRAFT → PORTFOLIO → DEPOSITED → COLLECTED` / `UNPAID` / `CANCELLED`, échéancier liste + calendrier, rappels d'échéance configurables (in-app + e-mail), gestion des impayés (réouverture facture, frais bancaires optionnels), bordereau de remise en banque PDF, plafond espèces paramétrable (`WARN` / `BLOCK`).
- **Comptabilité CGNC** : plan de comptes, règles comptables configurables, écritures équilibrées générées automatiquement à la validation des factures/avoirs/paiements, grand livre, balance, journaux, contrôle d'équilibre garanti par trigger différé.
- **Facturation électronique (simulation)** : interface `EInvoiceProvider`, `MockProvider`, file d'envoi avec journal (`PENDING/SENT/ACCEPTED/REJECTED/ERROR`), tentatives, backoff exponentiel plafonné, idempotence, archivage payload/réponse, paramètres test/production, tableau de bord des rejets. **Aucun appel réel à la DGI** — voir [docs/A_VERIFIER.md](docs/A_VERIFIER.md).
- **Tableau de bord & outils** : chiffre d'affaires, encaissements, créances et échéances, TVA estimée, retards, alertes de conformité, recherche globale, pièces jointes, notifications, paramètres société complets, seed de démonstration réaliste.

## Stack technique

| Couche           | Technologie                                                                     |
| ---------------- | ------------------------------------------------------------------------------- |
| Application      | Next.js 15 (App Router) + TypeScript strict + React 19                          |
| Base de données  | PostgreSQL 16 + Prisma ORM (migrations SQL versionnées, triggers d'intégrité)   |
| Authentification | Auth.js v5 (credentials, argon2id, JWT httpOnly SameSite=Lax, reset par e-mail) |
| i18n             | next-intl (fr / ar RTL / en)                                                    |
| UI               | Tailwind CSS + composants maison accessibles (inspirés shadcn/ui, Radix)        |
| Validation       | Zod (schémas partagés client/serveur, messages = clés i18n)                     |
| Documents        | `@react-pdf/renderer` (PDF), `exceljs` (XLSX), CSV natif                        |
| Tests            | Vitest (unitaires + intégration PostgreSQL réel), Playwright (E2E)              |
| Conteneurs       | Dockerfile multi-étapes + docker-compose (app, postgres, mailpit, scheduler)    |

## Démarrage rapide avec Docker

```bash
docker compose up --build
```

L'application démarre sur **http://localhost:13000** :

- migrations Prisma appliquées automatiquement (`prisma migrate deploy`) ;
- seed de démonstration exécuté automatiquement si `SEED_DEMO=true` (idempotent) ;
- PostgreSQL sur `localhost:55432` (`macompta` / `macompta`, base `macompta`) ;
- Mailpit (SMTP de test) : SMTP `localhost:18025`, interface web **http://localhost:18026** ;
- service `scheduler` : appelle `/api/cron/run` toutes les 5 minutes (rappels d'échéance + file e-facture).

Compte de démonstration : **demo@macompta.ma** / **Demo2026!**
Société fictive « Atlas Négoce SARL » (ICE `001525487000061`, RIB de test valide).

> Les données de démonstration sont entièrement fictives. Les identifiants, taux et mentions fournis par défaut doivent être vérifiés — voir [docs/A_VERIFIER.md](docs/A_VERIFIER.md).

## Installation locale (sans Docker pour l'app)

Prérequis : Node.js ≥ 18.18 (testé avec 18.19 et 20), PostgreSQL 16, Mailpit optionnel.

```bash
# 1. Dépendances
npm ci

# 2. Services (PostgreSQL + Mailpit)
docker compose up -d postgres mailpit

# 3. Configuration
cp .env.example .env
# adapter DATABASE_URL, AUTH_SECRET, AUTH_URL (http://localhost:13000), SMTP_*, CRON_SECRET

# 4. Base de données
npm run db:deploy        # applique les migrations
npm run db:seed          # crée le compte et les données de démonstration (idempotent)

# 5. Développement (le port 13000 correspond à AUTH_URL)
PORT=13000 npm run dev
```

### Production locale

```bash
npm run build
PORT=13000 npm run start
# ou avec la sortie standalone :
cp -r .next/static .next/standalone/.next/static
mkdir -p .next/standalone/public && cp -r public/. .next/standalone/public/
cp -r src/assets/fonts .next/standalone/src/assets/fonts 2>/dev/null || true
PORT=13000 HOSTNAME=0.0.0.0 node .next/standalone/server.js
```

## Variables d'environnement

Voir [`.env.example`](.env.example). Les variables principales :

| Variable                                                                           | Rôle                                                                   | Exemple                                                                 |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                                                                     | Connexion PostgreSQL                                                   | `postgresql://macompta:macompta@localhost:55432/macompta?schema=public` |
| `AUTH_SECRET`                                                                      | Secret de signature JWT Auth.js (≥ 32 octets aléatoires en production) | —                                                                       |
| `AUTH_URL` / `NEXT_PUBLIC_APP_URL`                                                 | URL publique de l'application                                          | `http://localhost:13000`                                                |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, `MAIL_FROM` | Envoi d'e-mails (relances, invitations, reset)                         | Mailpit `localhost:18025`                                               |
| `CRON_SECRET`                                                                      | Secret attendu dans l'en-tête `x-cron-secret` pour `/api/cron/run`     | —                                                                       |
| `STORAGE_DIR`                                                                      | Répertoire de stockage des pièces jointes et archives e-facture        | `./storage`                                                             |
| `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_SEC`                                | Rate limiting des échecs de connexion                                  | `10` / `300`                                                            |
| `EINVOICE_MOCK_MODE`                                                               | Mode du fournisseur simulé (`accept`, `reject`, `network-error`)       | `accept`                                                                |
| `SEED_DEMO`                                                                        | Docker : exécute le seed idempotent au démarrage                       | `true`                                                                  |

## Scripts npm

| Script                                           | Description                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| `npm run dev`                                    | Serveur de développement (`PORT=13000` pour correspondre à `AUTH_URL`) |
| `npm run build`                                  | `prisma generate` + build Next.js (sortie standalone)                  |
| `npm run start`                                  | Démarre la build de production                                         |
| `npm run lint`                                   | ESLint (`--max-warnings=0`)                                            |
| `npm run typecheck`                              | Vérification TypeScript stricte                                        |
| `npm test`                                       | Tests Vitest unitaires + intégration (PostgreSQL réel)                 |
| `npm run test:unit` / `npm run test:integration` | Sous-ensembles Vitest                                                  |
| `npm run test:e2e`                               | Tests Playwright (démarre l'app sur le port 13000)                     |
| `npm run db:migrate`                             | Migration de développement                                             |
| `npm run db:deploy`                              | Applique les migrations (production/CI)                                |
| `npm run db:seed`                                | Données de démonstration (idempotent)                                  |
| `npm run db:reset`                               | Réinitialise la base                                                   |
| `npm run cron:run`                               | Exécute localement rappels + file e-facture                            |
| `npm run format` / `format:check`                | Prettier                                                               |

## Comptes & rôles

Le seed crée un compte `OWNER` (`demo@macompta.ma`). Les autres membres s'ajoutent depuis **Paramètres → Membres** avec les rôles suivants :

| Capacité                         | OWNER | ADMIN | ACCOUNTANT | SALES | READER  |
| -------------------------------- | :---: | :---: | :--------: | :---: | :-----: |
| Gérer la société (paramètres)    |  ✅   |  ✅   |     —      |   —   |    —    |
| Gérer les membres                |  ✅   |  ✅   |     —      |   —   |    —    |
| Tiers & produits                 |  ✅   |  ✅   |     ✅     |  ✅   |    —    |
| Documents commerciaux            |  ✅   |  ✅   |     ✅     |  ✅   |    —    |
| Paiements & instruments          |  ✅   |  ✅   |     ✅     |   —   |    —    |
| TVA, comptabilité, e-facturation |  ✅   |  ✅   |     ✅     |   —   | lecture |
| Audit                            |  ✅   |  ✅   |     —      |   —   |    —    |
| Consultation                     |  ✅   |  ✅   |     ✅     |  ✅   |   ✅    |

Toutes les permissions sont vérifiées côté serveur (RBAC + Zod sur chaque action).

## Architecture

```
src/app/[locale]/...        Pages App Router (Server Components + Server Actions)
src/app/api/...             Routes API (PDF, exports, cron, pièces jointes, auth, santé)
src/app/actions/...         Server Actions (RBAC, Zod, ActionResult)
src/components/...          Composants clients (formulaires, navigation, actions)
src/lib/money.ts            Module monétaire unique (BigInt, arrondi HALF_UP)
src/lib/tenant.ts           Accès données isolé par société (extension Prisma)
src/lib/authz.ts            Sessions, sociétés courantes, requireTenant
src/lib/rbac.ts             Matrice de permissions
src/lib/services/*          Services métier (documents, paiements, TVA, comptabilité, e-facture…)
src/lib/validation/*        Schémas Zod partagés
src/lib/pdf/*               Documents PDF (@react-pdf/renderer)
src/lib/exports/*           Exports CSV / XLSX
messages/{fr,ar,en}.json    Traductions synchronisées
prisma/schema.prisma        Modèle de données + migrations SQL (triggers d'intégrité)
tests/{unit,integration}    Vitest (166 tests)
e2e/                        Playwright (12 parcours)
docs/                       Décisions, points à vérifier, guide utilisateur, sauvegarde, sécurité
```

## Tests et CI

```bash
# Tests unitaires + intégration (base macompta_test migrée)
DATABASE_URL="postgresql://macompta:macompta@localhost:55432/macompta_test?schema=public" npm test

# E2E (nécessite une build et la base de démo seedée)
npm run build
npm run test:e2e
```

La CI GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) exécute lint, typecheck, tests (PostgreSQL 16 + Mailpit en services), build puis Playwright E2E. Un hook husky `pre-commit` lance `lint-staged`.

## Documentation

- [Guide utilisateur par rôle](docs/USER_GUIDE.md)
- [Décisions d'architecture](docs/DECISIONS.md)
- [Points à vérifier (valeurs légales, DGI, etc.)](docs/A_VERIFIER.md)
- [Sauvegarde et restauration](docs/BACKUP.md)
- [Revue de sécurité](docs/SECURITY.md)
- [Journal des modifications](CHANGELOG.md)

## Limites connues

- **Aucune API DGI réelle** : la facturation électronique est simulée par `MockProvider` ; le format de payload est interne (`macompta-mock-v1`).
- Les taux de TVA, rubriques, plan comptable CGNC, plafond espèces et mentions légales seedés sont **paramétrables** et indicatifs : ils ne constituent pas un avis juridique ou fiscal.
- Le rate limiting d'authentification est en mémoire (mono-instance) ; utiliser un stockage partagé (Redis/PostgreSQL) pour un déploiement multi-instances.
