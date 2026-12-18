# Décisions d'architecture et de mise en œuvre

Ce document consigne les choix structurants du projet. Toute déviation par rapport aux règles d'`AGENTS.md` y est justifiée.

## Fondations

- **Montants** : entiers de centimes (`BigInt` en base, `number` safe-integer dans le code applicatif). Tous les calculs passent par `src/lib/money.ts` (BigInt, arrondi **HALF_UP** testé). Les quantités sont `Decimal(12,3)` en base et manipulées en milli-unités entières (`parseQuantityToMilli`).
- **TVA** : calculée **ligne par ligne** (arrondi HALF_UP) puis sommée. Seules les taxes de catégorie `STANDARD` génèrent de la TVA ; les catégories `EXEMPT_NO_CREDIT`, `EXEMPT_WITH_CREDIT` et `OUT_OF_SCOPE` sont suivies dans des rubriques distinctes.
- **Remises** : uniquement au niveau des lignes (exprimées en points de base, `bps`), pas de remise globale.
- **Dates** : dates métier sans heure stockées à 12:00 UTC (`parseDateOnly`), exercice comptable = année UTC de `issueDate`, affichage avec `Africa/Casablanca`.
- **Numérotation** : séquence par société/type/exercice avec préfixe et largeur configurables, incrément transactionnel (verrouillage PostgreSQL), continuité sans trou garantie par le rollback de la transaction en cas d'échec. Format `FA/2026/0001`.

## Modèle de données & intégrité

- Toutes les tables métier portent `companyId`. Les services n'utilisent jamais `prisma` nu : ils passent par `forCompany(companyId)` (extension Prisma qui injecte le filtre `companyId` en lecture, mise à jour, suppression et agrégats). Seuls `User`, `Company`, `PasswordResetToken` et `Membership` sont gérés hors extension par `authz.ts`.
- **Immutabilité** : triggers PostgreSQL empêchant la modification/suppression d'un document non brouillon et de ses lignes ; les lignes ne sont modifiables que si le document parent est brouillon. La suppression en cascade d'un brouillon est autorisée (migration `20261218230000_fix_line_delete_trigger`).
- **Avoirs** : stockés en montants **positifs**, plafonnés au restant de la facture d'origine (`totalTtc - paid - credited`). Dans les instantanés de TVA, les avoirs apparaissent dans `details` avec `sign: -1` et des montants **négatifs** (les exports/PDF n'appliquent pas de multiplication supplémentaire).
- **Écritures comptables** : contrainte différée PostgreSQL vérifiant l'équilibre débit = crédit de chaque écriture ; suppression d'écriture interdite ; numérotation par journal/société via `JournalSequence`. Toute écriture créée par les services est équilibrée (testé sans exception).
- **Chèques/effets** : transitions autorisées `DRAFT → [PORTFOLIO, CANCELLED]`, `PORTFOLIO → [DEPOSITED, UNPAID, CANCELLED]`, `DEPOSITED → [COLLECTED, UNPAID]`, états finaux `COLLECTED/UNPAID/CANCELLED`. Chaque transition est historisée (`InstrumentEvent`). Comptablement : transit 5111/5112 jusqu'à `COLLECTED` (banque), contre-passation en cas d'`UNPAID`/`CANCELLED`, frais bancaires optionnels.
- **TVA régime encaissements** : encaissements comptés uniquement lorsque l'instrument est effectivement encaissé (`COLLECTED`) ; les paiements en espèces/virement/carte sont immédiats.

## Authentification & sécurité

- Auth.js v5, stratégie **JWT** (8 h, renouvellement horaire), fournisseur _Credentials_ avec hachage **argon2id** (19 MiB, t=2, p=1).
- Sessions en cookies httpOnly `SameSite=Lax`. La société courante est mémorisée dans un cookie `macompta_company` mais **re-vérifiée en base** à chaque requête via l'appartenance (`Membership`).
- `middleware.ts` ne gère que la locale (next-intl) ; l'authentification est vérifiée dans les layouts/pages serveur (`getSessionUser`).
- **Rate limiting** des échecs de connexion par couple IP+e-mail, fenêtre glissante en mémoire (10 tentatives / 5 min par défaut, configurable). Mono-instance : pour un déploiement multi-instances, remplacer par un stockage partagé (Redis/PostgreSQL).
- **CSRF** : les Server Actions bénéficient de la vérification d'origine Next.js (Origin/Host) ; les cookies de session sont `SameSite=Lax` ; Auth.js gère son jeton CSRF ; les routes API de lecture sont en GET authentifié et `/api/cron/run` exige le secret `x-cron-secret`. Aucune route API personnalisée de mutation n'existe en dehors des Server Actions et d'Auth.js.
- **En-têtes de sécurité** (`next.config.ts`) : CSP restrictive (avec `'unsafe-inline'`/`'unsafe-eval'` requis par Next en dev/prod), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. `poweredByHeader` désactivé. HSTS est à configurer au niveau du reverse proxy TLS en production (documenté dans `docs/SECURITY.md`).
- **Secrets** : aucun secret dans le code ; `.env.example` fourni, `.env` ignoré par git.
- **RBAC** : matrice centralisée dans `src/lib/rbac.ts`, vérifiée côté serveur dans chaque Server Action et route API. `SALES` peut gérer les pièces jointes (`attachments.write`) mais pas les paiements, la TVA, la comptabilité ni les paramètres.

## Validation

- Schémas Zod partagés dans `src/lib/validation/schemas.ts` ; messages = clés i18n `validation.*`.
- `partnerSchema` exige le champ `ice` (chaîne vide autorisée pour « pas d'ICE ») ; le doublon d'ICE produit un avertissement non bloquant.
- `updateCompanySettings` exige tous les champs du formulaire ; `updateEInvoiceSettings` exige `einvoiceEnabled`, `einvoiceEnv`, `einvoiceMaxAttempts`, `einvoiceRetryBaseMinutes`.
- La date d'échéance ne peut pas précéder la date d'émission.

## PDF & exports

- `@react-pdf/renderer` avec polices embarquées : DejaVu Sans (latin) et Noto Sans Arabic (arabe, RTL) dans `src/assets/fonts/`, enregistrées par `ensurePdfFonts()`. Les polices sont incluses dans le traçage standalone (`outputFileTracingIncludes`), et `pdfkit` est externalisé (`serverExternalPackages`) avec copie de ses polices standard dans l'image Docker.
- Facture FR/AR : en-tête société complet, ICE client, lignes, récapitulatif TVA par taux, RIB, conditions de paiement/retard, mention d'exonération, total en toutes lettres (`amountToWordsFr` / `amountToWordsAr`), sens RTL pour l'arabe.
- Exports TVA / balance âgée / journaux en PDF, CSV et XLSX ; bordereau de remise bancaire PDF FR/AR/EN.

## Facturation électronique

- **Aucun appel réel à la DGI**. Interface `EInvoiceProvider` (`buildPayload`, `send`, `parseResponse`, `checkStatus`), implémentation `MockProvider` (modes `accept`, `reject`, `network-error` via `EINVOICE_MOCK_MODE`) et registre `registerProvider`.
- Journal `EInvoiceLog` unique par `(documentId, environment)` avec clé d'idempotence `{companyId}:{documentId}:{environment}`. Claim atomique `PENDING/ERROR → SENDING`, backoff exponentiel `base × 2^(tentative-1)` plafonné à 24 h, plafond de tentatives configurable par société, `retryEInvoice` manuel uniquement en état `ERROR` (ajoute 3 tentatives après épuisement).
- Payloads et réponses brutes archivés dans `STORAGE_DIR/einvoice/{companyId}/{logId}-tentative-{attempt}.json`.
- Le payload de simulation est un format interne (`macompta-mock-v1`), explicitement marqué `official: false` — aucune spécification DGI n'est inventée.

## Internationalisation & UI

- `next-intl` avec préfixe de locale systématique (`/fr`, `/ar`, `/en`), `dir="rtl"` pour l'arabe, propriétés logiques Tailwind (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`). Toutes les chaînes passent par `messages/{fr,ar,en}.json` (clés synchronisées, test `i18n`).
- Composants CSS maison (`globals.css`) : `.btn`, `.card`, `.input`, `.select`, `.table`, `.badge`, `.alert-*`, etc. ; composants partagés dans `src/components/ui.tsx`.
- `ActionForm` est un formulaire client générique connecté à une Server Action. **Navigation après action** : après une Server Action, une navigation `router.push`/`redirect()` client peut être annulée par le rafraîchissement interne du routeur Next 15 (requête RSC `ERR_ABORTED`). Pour garantir la fiabilité, les redirections de succès utilisent une navigation navigateur (`window.location.assign`) après réception du résultat ; `ActionForm` accepte `redirectTo` ou `redirectToIdPrefix`/`redirectToIdSuffix` (à partir de `data.id`).
- Formulaires en `useState` pour l'état `pending` (plutôt que `useTransition`) afin d'éviter les blocages de transition lors des appels de Server Actions.

## Tests

- Vitest : `fileParallelism: false` (base de test unique réinitialisée par `resetDb()`), alias `@`, JSX automatique. Les variables d'environnement explicites priment sur les fichiers `.env` (nécessaire en CI). `.env.test` pointe par défaut sur `macompta_test` (port 55432).
- 166 tests : 81 unitaires (money 16, amount-to-words 40, dates 8, i18n 5, csv 6, rib 6) et 85 d'intégration sur PostgreSQL réel (tenant 7, documents 14, paiements 15, TVA 13, comptabilité 17, e-facture 8, divers 11).
- Playwright épinglé à `@playwright/test@1.49.1` (compatible Node 18.19 du poste de développement et navigateur Chromium en cache). Next 15.5 déclare un peer optionnel `@playwright/test ^1.51.1`, d'où `legacy-peer-deps=true` dans `.npmrc` pour que `npm ci` fonctionne à l'identique en local, en Docker et en CI.
- 12 tests E2E couvrant les parcours principaux : authentification (4), documents + PDF (2), tiers (2), paiements (2), TVA (2).

## Déploiement & Docker

- `output: 'standalone'` pour une image d'exécution minimale (Node 20 Alpine).
- Le seed étant écrit en TypeScript et important les services `src/lib`, il est **pré-compilé en un bundle CJS** (`seed.js`) par esbuild dans l'étape `builder` (externes : `@prisma/client`, `argon2`, `nodemailer`). L'image finale contient `seed.js`, les migrations, le client Prisma et les polices nécessaires.
- Au démarrage du conteneur `app` : `prisma migrate deploy`, puis `node seed.js` si `SEED_DEMO=true` (idempotent), puis `node server.js`. Le service `scheduler` (Alpine) appelle `/api/cron/run` toutes les 5 minutes avec `x-cron-secret`.

## Déviations assumées

- **Suppression de société** : la matrice de permissions réserve `company.delete` au `OWNER`, mais aucune action de suppression n'est exposée dans l'interface de la v1.0.0 (suppression manuelle via PostgreSQL ou évolution ultérieure avec confirmation et journal d'audit).

## Points à vérifier

Toutes les valeurs légales ou fiscales incertaines sont regroupées dans [A_VERIFIER.md](A_VERIFIER.md) et signalées par `TODO(A_VERIFIER)` dans le code (`defaults.ts`, `amount-to-words.ts`, `einvoice.ts`, `seed.ts`).
