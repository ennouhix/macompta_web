# AGENTS.md — Règles de travail pour MaCompta Web

> À relire au début de chaque phase. Toute déviation doit être justifiée dans `docs/DECISIONS.md`.

## Produit

SaaS multi-entreprises de gestion commerciale et de conformité pour PME marocaines (SARL, SA, auto-entrepreneurs, comptables).

- Un utilisateur peut gérer plusieurs sociétés.
- Interface fr (défaut), ar (RTL complet), en — via `next-intl`, **aucune chaîne en dur** dans les composants.
- Devise MAD, fuseau Africa/Casablanca.
- Montants : **entiers en centimes** uniquement (jamais de flottant). Tous les calculs passent par `src/lib/money.ts` (arrondi demi-supérieur / HALF_UP, testé).
- Quantités : `Decimal(12,3)` en base, converties en milli-unités entières pour les calculs.

## Stack imposée (ne pas changer)

- Next.js 15 (App Router) + TypeScript strict
- PostgreSQL 16 + Prisma ORM, migrations versionnées
- Auth.js (v5) : email + mot de passe, hachage argon2, sessions JWT httpOnly SameSite=Lax, réinitialisation par email (Mailpit en dev)
- Tailwind CSS + composants shadcn/ui (Radix + cva + tailwind-merge)
- react-hook-form + Zod (même schéma côté client et serveur, messages = clés i18n `validation.*`)
- next-intl (fr / ar / en, `dir="rtl"` pour ar)
- PDF : `@react-pdf/renderer` ; Excel : `exceljs` ; CSV natif
- Tests : Vitest (unitaires + intégration sur PostgreSQL réel) ; Playwright (E2E)
- Qualité : ESLint, Prettier, husky + lint-staged, commits conventionnels (`feat:`, `fix:`, `test:`, `docs:`, `chore:`)
- Conteneurs : Dockerfile multi-étapes + docker-compose (app, postgres, mailpit)
- CI : GitHub Actions (lint, typecheck, tests, build, E2E)

## Règles absolues

1. **Argent** : entiers centimes, calculs centralisés dans `src/lib/money.ts`, arrondi défini et testé.
2. **Aucune valeur légale en dur** : taux de TVA, plafond espèces, taux de retenue, rubriques de déclaration → en base ou configuration société modifiable, valeurs initiales par seed. Les taux seedés (20/14/10/7 %, exonérés, hors champ) sont **paramétrables**, jamais codés dans la logique.
3. **Ne rien inventer** : pas d'API DGI réelle, pas de format officiel, pas de taux incertain. Si incertain → `TODO` dans le code + entrée dans `docs/A_VERIFIER.md`.
4. **Isolation par société** : chaque table métier porte `companyId` ; toute requête passe par `src/lib/tenant.ts` (`forCompany(companyId)` + `requireTenant`). Tests d'isolation obligatoires.
5. **RBAC** : rôles `OWNER`, `ADMIN`, `ACCOUNTANT`, `SALES`, `READER` ; vérifiés côté serveur dans chaque action (jamais seulement dans l'UI).
6. **Sécurité** : validation Zod sur toutes les entrées serveur, CSRF (Origin/Host + SameSite), en-têtes de sécurité (CSP, HSTS, etc.), rate limiting auth, aucun secret dans le code (`.env.example` fourni).
7. **Audit** : `AuditLog` (qui, quoi, quand) pour toute création, modification, validation, suppression de document comptable. Document validé = immuable (trigger PostgreSQL + services) ; seul un avoir le corrige.
8. **Tests** : chaque fonctionnalité testée. Une tâche n'est finie que si lint + typecheck + tests passent.
9. **i18n** : tous les textes via next-intl (fr/ar/en, clés synchronisées).
10. **Accessibilité & responsive** : labels, navigation clavier, contrastes, utilisable sur mobile.

## Rôles (matrice de permissions)

| Action                                                     | OWNER | ADMIN                 | ACCOUNTANT | SALES | READER          |
| ---------------------------------------------------------- | ----- | --------------------- | ---------- | ----- | --------------- |
| Gérer la société (paramètres, supprimer)                   | ✅    | ✅ (sauf suppression) | ❌         | ❌    | ❌              |
| Gérer membres                                              | ✅    | ✅                    | ❌         | ❌    | ❌              |
| Tiers, produits                                            | ✅    | ✅                    | ✅         | ✅    | ❌              |
| Documents commerciaux (créer, modifier brouillon, valider) | ✅    | ✅                    | ✅         | ✅    | ❌              |
| Paiements, instruments                                     | ✅    | ✅                    | ✅         | ❌    | ❌              |
| TVA, comptabilité, e-facturation                           | ✅    | ✅                    | ✅         | ❌    | ❌ (lecture ✅) |
| Audit                                                      | ✅    | ✅                    | ❌         | ❌    | ❌              |
| Consultation                                               | ✅    | ✅                    | ✅         | ✅    | ✅              |

## Architecture

```
src/app/[locale]/...        Pages (App Router, Server Components + Server Actions)
src/app/api/...             Routes API (PDF, exports, cron, attachments, auth)
src/lib/money.ts            Module monétaire unique (BigInt, HALF_UP)
src/lib/tenant.ts           Couche d'accès isolée par société (extension Prisma)
src/lib/authz.ts            requireUser, requireTenant(companyId, roles?)
src/lib/services/*          Services métier (documents, payments, vat, accounting, einvoice, partners…)
src/lib/validation/*        Schémas Zod partagés (messages = clés i18n)
src/lib/pdf/*               Documents PDF @react-pdf/renderer
src/lib/exports/*           CSV / XLSX
src/lib/amount-to-words.ts  amountToWordsFr / amountToWordsAr
messages/{fr,ar,en}.json    Traductions
prisma/schema.prisma        Modèle de données + migrations (triggers SQL)
tests/unit, tests/integration, e2e
```

## Conventions de code

- Imports via alias `@/` (racine `src/`).
- Server Actions : `'use server'`, commencent par `requireTenant`, valident avec le schéma Zod partagé, retournent `ActionResult<T>` (`{ ok: true, data } | { ok: false, error, fieldErrors? }`), erreurs = clés i18n.
- Jamais de `prisma` nu dans les services : uniquement `forCompany(companyId)` (sauf `User`, `Company`, `PasswordResetToken`, `Membership` gérés par `authz.ts`).
- Migrations SQL : triggers d'intégrité (immutabilité documents, équilibre des écritures) dans `prisma/migrations`.
- Dates : `Date` UTC, exercice = année civile de `issueDate` (Africa/Casablanca).
- Commits : `feat(scope): …`, `fix(scope): …`, `test(scope): …`, `docs(scope): …`, `chore(scope): …`.

## Variables d'environnement

Voir `.env.example`. En local : `DATABASE_URL=postgresql://macompta:macompta@localhost:55432/macompta?schema=public`, `AUTH_SECRET`, `AUTH_URL=http://localhost:13000`, `SMTP_HOST/PORT`, `MAIL_FROM`, `CRON_SECRET`, `STORAGE_DIR`.

## Commandes

`npm run dev` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:e2e` · `npm run build` · `npm run db:migrate` · `npm run db:seed`

## Méthode de phase

1. Relire le dépôt + AGENTS.md, annoncer un plan (≤ 10 lignes).
2. Exécuter.
3. Lint + typecheck + tests verts, README + CHANGELOG à jour, commit.
4. Passer à la phase suivante sans attendre.
