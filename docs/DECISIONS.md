# Décisions d'architecture et de mise en œuvre

Ce document consigne les choix structurants du projet. Toute déviation par rapport aux règles d'`AGENTS.md` y est justifiée.

## Fondations

- **Montants** : entiers de centimes (`BigInt` en base, `number` safe-integer dans le code applicatif). Tous les calculs passent par `src/lib/money.ts` (BigInt, arrondi **HALF_UP** testé). Les quantités sont `Decimal(12,3)` en base et manipulées en milli-unités entières (`parseQuantityToMilli`).
- **TVA** : calculée **ligne par ligne** (arrondi HALF_UP) puis sommée. Seules les taxes de catégorie `STANDARD` génèrent de la TVA ; les catégories `EXEMPT_NO_CREDIT`, `EXEMPT_WITH_CREDIT` et `OUT_OF_SCOPE` sont suivies dans des rubriques distinctes.
- **Remises** : uniquement au niveau des lignes (exprimées en points de base, `bps`), pas de remise globale.
- **Dates** : dates métier sans heure stockées à 12:00 UTC (`parseDateOnly`), exercice comptable = année UTC de `issueDate`, affichage avec `Africa/Casablanca`.
- **Numérotation** : séquence par société/type/exercice avec préfixe et largeur configurables, incrément transactionnel (verrouillage PostgreSQL), continuité sans trou garantie par le rollback de la transaction en cas d'échec. Format `FA/2026/0001`.

## Modèle de données & intégrité

- Toutes les tables métier portent `companyId`. Les services n'utilisent jamais `prisma` nu : ils passent par `forCompany(companyId)` (extension Prisma qui injecte le filtre `companyId` en lecture, mise à jour, suppression et agrégats). Seuls `User`, `Company`, `PasswordResetToken` et `Membership` sont gérés hors extension par `authz.ts`. `FiscalYear` est ajouté à `TENANT_MODELS`. `RateLimitBucket` et `PlatformAuditLog` sont globaux (hors extension).
- **Immutabilité** : triggers PostgreSQL empêchant la modification/suppression d'un document non brouillon et de ses lignes ; les lignes ne sont modifiables que si le document parent est brouillon. La suppression en cascade d'un brouillon est autorisée (migration `20261218230000_fix_line_delete_trigger`).
- **Avoirs** : stockés en montants **positifs**, plafonnés au restant de la facture d'origine (`totalTtc - paid - credited`). Dans les instantanés de TVA, les avoirs apparaissent dans `details` avec `sign: -1` et des montants **négatifs** (les exports/PDF n'appliquent pas de multiplication supplémentaire).
- **Écritures comptables** : contrainte différée PostgreSQL vérifiant l'équilibre débit = crédit de chaque écriture ; suppression d'écriture interdite (trigger `trg_journal_entry_delete`, seule la suppression transactionnelle d'une société avec le marqueur `macompta.allow_company_delete` y échappe) ; numérotation par journal/société via `JournalSequence`. Toute écriture créée par les services est équilibrée (testé sans exception).
- **Chèques/effets** : transitions autorisées `DRAFT → [PORTFOLIO, CANCELLED]`, `PORTFOLIO → [DEPOSITED, UNPAID, CANCELLED]`, `DEPOSITED → [COLLECTED, UNPAID]`, états finaux `COLLECTED/UNPAID/CANCELLED`. Chaque transition est historisée (`InstrumentEvent`). Comptablement : transit 5111/5112 jusqu'à `COLLECTED` (banque), contre-passation en cas d'`UNPAID`/`CANCELLED`, frais bancaires optionnels.
- **TVA régime encaissements** : encaissements comptés uniquement lorsque l'instrument est effectivement encaissé (`COLLECTED`) ; les paiements en espèces/virement/carte sont immédiats.

## Authentification & sécurité

- Auth.js v5, stratégie **JWT** (8 h, renouvellement horaire), fournisseur _Credentials_ avec hachage **argon2id** (19 MiB, t=2, p=1).
- Sessions en cookies httpOnly `SameSite=Lax`. La société courante est mémorisée dans un cookie `macompta_company` mais **re-vérifiée en base** à chaque requête via l'appartenance (`Membership`).
- `middleware.ts` ne gère que la locale (next-intl) ; l'authentification est vérifiée dans les layouts/pages serveur (`getSessionUser`).
- **Rate limiting** des échecs de connexion par couple IP+e-mail (10 tentatives / 300 s par défaut, `AUTH_RATE_LIMIT_MAX`/`AUTH_RATE_LIMIT_WINDOW_SEC`). Stockage **PostgreSQL partagé par défaut** (`RATE_LIMIT_STORE=postgres`, table `RateLimitBucket`, incrément atomique par UPSERT et fenêtre glissante ; purge des compteurs expirés par le cron et `pruneRateLimits`). `RATE_LIMIT_STORE=memory` reste disponible pour les tests/dépannage mono-instance. Les événements de blocage sont journalisés (`auth_rate_limited`).
- **CSRF** : les Server Actions bénéficient de la vérification d'origine Next.js (Origin/Host) ; les cookies de session sont `SameSite=Lax` ; Auth.js gère son jeton CSRF ; les routes API de lecture sont en GET authentifié et `/api/cron/run` exige le secret `x-cron-secret`. Aucune route API personnalisée de mutation n'existe en dehors des Server Actions et d'Auth.js.
- **En-têtes de sécurité** : module partagé `src/lib/security-headers.ts` branché dans `next.config.ts` (et testé unitairement) : CSP restrictive (`'unsafe-inline'` requis par Next ; `'unsafe-eval'` uniquement en développement, retiré en production), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. **HSTS** (`max-age=31536000; includeSubDomains`) activé par défaut en production, forçable via `ENABLE_HSTS=true/false` (désactivé en développement pour ne pas bloquer le HTTP local). `poweredByHeader` désactivé. La terminaison TLS reste assurée par le reverse proxy.
- **Secrets** : aucun secret dans le code ; `.env.example` fourni, `.env` ignoré par git.
- **Journalisation structurée** : `src/lib/logger.ts` émet des lignes JSON horodatées (`formatLogLine`, `logInfo/Warn/Error/Debug`) avec expurgation des clés sensibles (`password`, `token`, `cookie`, `authorization`, `secret`, `apiKey`…) et troncature de profondeur ; les erreurs inattendues des actions (`action_error`), les blocages d'authentification (`auth_rate_limited`), les exécutions cron et les purges sont journalisés sans exposer de secret.
- **RBAC** : matrice centralisée dans `src/lib/rbac.ts`, vérifiée côté serveur dans chaque Server Action et route API. `SALES` peut gérer les pièces jointes (`attachments.write`) mais pas les paiements, la TVA, la comptabilité ni les paramètres.

## Validation

- Schémas Zod partagés dans `src/lib/validation/schemas.ts` ; messages = clés i18n `validation.*`.
- **Identifiants marocains** centralisés dans `src/lib/identifiers.ts` et utilisés par les schémas Zod (`iceSchema`, `requiredIceSchema`, `optionalIfSchema`, `optionalCnssSchema`, `ribSchema`) : ICE 15 chiffres, IF 6 à 10 chiffres, CNSS 5 à 15 chiffres, RIB 24 chiffres avec clé modulo 97 ; espaces normalisés avant contrôle. Formats indicatifs à confirmer (`docs/A_VERIFIER.md`).
- Schémas v1.1 : `withholdingSettingsSchema` (retenue activée ⇒ taux > 0 requis), `withholdingRemitSchema`, `retentionSettingsSchema`, `fiscalYearSchema`, `deleteCompanySchema` (nom exact de la société).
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

## v1.1 — production & conformité

- **Retenue à la source paramétrable** (`withholdingEnabled=false` par défaut, `withholdingRateBps`, `withholdingThresholdCents=0`, désactivée dans le seed) : calcul sur le **total HT** des seules `PURCHASE_INVOICE` via `computeWithholdingCents` (`money.ts`, HALF_UP, seuil inclusif `>=`), recalculé au brouillon et à la validation, persisté dans `Document.withholdingCents`. Comptabilisation : débit charge/TVA, crédit fournisseur `4411` sur `TTC − retenue`, crédit `4421` (`WITHHOLDING_PAYABLE`) sur la retenue. Soldes, statuts, DTO, PDF et détail affichent la retenue et le net à payer (`TTC − retenue − payé − crédité`). Reversement manuel `remitWithholding` (OWNER/ADMIN/ACCOUNTANT) : contrôle du solde, écriture banque (`BQ`) ou caisse (`CA`) par débit `4421`/crédit compte banque/caisse, audit `PAYMENT`.
- **Clôture d'exercice** (`FiscalYear` unique par `(companyId, year)`) : `closeFiscalYear` (permission `accounting.write`) refuse les exercices futurs, déjà clôturés ou antérieurs à un exercice clos (`fiscalYearOrder`), puis génère dans une transaction : l'écriture `CL` au 31/12 qui solde les classes 6 et 7 vers le compte de résultat `RESULT_CARRYFORWARD` (`1201` indicatif), l'écriture `AN` au 01/01 N+1 des soldes de bilan (classes 1 à 5), la ligne `FiscalYear` (`CLOSED`, `closedById`, `openingEntryId`, ligne N+1 `OPEN`) et l'audit `CLOSE_FISCAL_YEAR`. Le verrouillage est contrôlé par `assertFiscalYearOpen` dans la création/modification/validation/conversion de documents, les paiements, les reversements de retenue et `postEntry`. Le grand livre et la balance repartent du dernier journal `AN` antérieur à la borne (soldes d'ouverture repris des à-nouveaux).
- **Rétention et purge** : `attachmentRetentionDays`/`archiveRetentionDays` par société (0 = illimité par défaut), modifiables via Paramètres (OWNER/ADMIN) ; `purgeExpiredStorage` appelé par le cron supprime les fichiers et lignes `Attachment` expirés, supprime les archives e-facture expirées en remettant `archivedPath` à null, conserve le journal `EInvoiceLog` et écrit un audit `PURGE`.
- **Guide des mentions légales** : `src/lib/legal-mentions.ts` retourne par forme juridique (`LEGAL_FORMS`) la liste des points de contrôle et la note de vigilance (clés i18n `settings.legalGuide.*`, parité fr/ar/en testée) ; aucun texte légal n'est imposé, les champs `legalMentions`/`invoiceFooterNote` restent libres.
- **Suppression définitive de société** (`deleteCompany`, OWNER uniquement, `company.delete`) : confirmation par le **nom exact** de la société (sinon `validation.companyNameMismatch`), purge transactionnelle des données métier puis de la société, suppression des fichiers de stockage (pièces jointes et archives), écriture dans `PlatformAuditLog` (survit à la suppression) et suppression du cookie de société. Les triggers d'immuabilité/équilibre/suppression d'écriture n'autorisent la suppression que pour la société concernée grâce à `set_config('macompta.allow_company_delete', companyId, true)` dans la transaction (migration `20261219000100_v1_1_company_delete_guards`). Les autres sociétés ne sont pas affectées (testé). **Déviation** : la règle d'AGENTS.md « chaque table métier porte `companyId` » admet `PlatformAuditLog` (journal plateforme global, volontairement hors société) ; les données supprimées ne sont plus auditables dans `AuditLog` (lui aussi supprimé), seule la trace plateforme demeure.
- **Migrations v1.1** : `20261219000000_v1_1_production_compliance` (enums/colonnes/tables/index + backfill comptes `4421`/`1201` et règles `WITHHOLDING_PAYABLE`/`RESULT_CARRYFORWARD` pour les sociétés existantes) et `20261219000100_v1_1_company_delete_guards` (gardes PostgreSQL de suppression d'une société). Total : 5 migrations.
- **Sauvegarde** : `scripts/backup.sh` (bash strict, verrou `flock`) sauvegarde base (dump custom vérifié par `pg_restore -l`) et stockage (archive vérifiée), calcule `SHA256SUMS`, chiffre optionnellement (`age`/`gpg`) et purge par ancienneté (`BACKUP_RETENTION_DAYS`) ; modes `docker` (volumes Compose) et `local`. Documentation dans `docs/BACKUP.md`.

## Tests

- Vitest : `fileParallelism: false` (base de test unique réinitialisée par `resetDb()`), alias `@`, JSX automatique. Les variables d'environnement explicites priment sur les fichiers `.env` (nécessaire en CI). `.env.test` pointe par défaut sur `macompta_test` (port 55432).
- 194 tests : 100 unitaires (money 16, amount-to-words 40, dates 8, i18n 5, csv 6, rib 6, identifiants 5, logger 3, rate-limit 3, en-têtes de sécurité 3, retenue/mentions 5) et 94 d'intégration sur PostgreSQL réel (tenant 7, documents 14, paiements 15, TVA 13, comptabilité 17, e-facture 8, divers 11, v1.1 retenue/clôture/rétention/suppression/identifiants/rate-limit PostgreSQL 9).
- Playwright épinglé à `@playwright/test@1.49.1` (compatible Node 18.19 du poste de développement et navigateur Chromium en cache). Next 15.5 déclare un peer optionnel `@playwright/test ^1.51.1`, d'où `legacy-peer-deps=true` dans `.npmrc` pour que `npm ci` fonctionne à l'identique en local, en Docker et en CI.
- 13 tests E2E couvrant les parcours principaux : authentification (4), documents + PDF (2), tiers (2), paiements (2), TVA (2), paramètres v1.1 (1 : onglets retenue, rétention et exercices, enregistrement et rechargement).

## Déploiement & Docker

- `output: 'standalone'` pour une image d'exécution minimale (Node 20 Alpine).
- Le seed étant écrit en TypeScript et important les services `src/lib`, il est **pré-compilé en un bundle CJS** (`seed.js`) par esbuild dans l'étape `builder` (externes : `@prisma/client`, `argon2`, `nodemailer`). L'image finale contient `seed.js`, les migrations, le client Prisma et les polices nécessaires.
- Au démarrage du conteneur `app` : `prisma migrate deploy`, puis `node seed.js` si `SEED_DEMO=true` (idempotent), puis `node server.js`. Le service `scheduler` (Alpine) appelle `/api/cron/run` toutes les 5 minutes avec `x-cron-secret`.

## Déviations assumées

- **Suppression de société** : implémentée en v1.1 pour le `OWNER` uniquement, avec confirmation du nom, garde PostgreSQL ciblée, suppression des fichiers et journal plateforme `PlatformAuditLog` (voir section v1.1).
- **Navigation client et `loading.tsx`** : le fichier `src/app/[locale]/loading.tsx` a été supprimé. Sur Next.js 15.5, un `<Link>` cliqué pendant l'hydratation juste sous une frontière `<Suspense>` de `loading.tsx` peut laisser une transition suspendue définitivement (RSC 200, DOM et URL inchangés, sans erreur — bug Next.js #98305, reproduit localement à ~20–30 % sur les onglets Paramètres et les liens de listes). Sans `loading.tsx`, la navigation client est fiable ; la CSP restrictive sans `'unsafe-eval'` en production reste donc en place.

## Points à vérifier

Toutes les valeurs légales ou fiscales incertaines sont regroupées dans [A_VERIFIER.md](A_VERIFIER.md) et signalées par `TODO(A_VERIFIER)` dans le code (`defaults.ts`, `amount-to-words.ts`, `einvoice.ts`, `seed.ts`, `legal-mentions.ts`, `fiscalYears.ts`).
