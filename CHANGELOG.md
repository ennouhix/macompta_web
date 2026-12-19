# Journal des modifications

Toutes les modifications notables de MaCompta Web sont consignées dans ce fichier.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le versionnage sémantique.

## [1.1.0] — 2026-12-19

Socle de production et conformité fiscale/comptable (groupes 1 et 2).

### Ajouté — Socle production

- **Rate limiting partagé PostgreSQL par défaut** (`RateLimitBucket`, UPSERT atomique, fenêtre glissante, purge des compteurs expirés via le cron) avec fallback mémoire (`RATE_LIMIT_STORE=memory`) pour tests/dépannage ; événements de blocage journalisés.
- **En-têtes de sécurité centralisés** (`src/lib/security-headers.ts`, branché dans `next.config.ts`) : **HSTS** activé par défaut en production (`ENABLE_HSTS` pour forcer), CSP sans `'unsafe-eval'` en production, CSP/`unsafe-eval` conservé en développement.
- **Journalisation JSON structurée** (`src/lib/logger.ts`) horodatée avec expurgation des clés sensibles et troncature de profondeur ; erreurs d'actions et exécutions cron journalisées.
- **Script de sauvegarde** `scripts/backup.sh` : dump PostgreSQL et archive du stockage vérifiés, empreintes SHA-256, chiffrement optionnel `age`/`gpg`, rétention, verrouillage anti-concurrence, modes Docker Compose et local ; documentation sauvegarde/restauration mise à jour.
- **Suppression définitive de société** (OWNER uniquement, `company.delete`) : confirmation par le nom exact, purge transactionnelle des données, suppression des fichiers de stockage, journal plateforme `PlatformAuditLog` (conservé après suppression), gardes PostgreSQL ciblées par transaction. Zone dangereuse dans Paramètres → Société.
- **Rétention et archivage** : durées configurables par société pour les pièces jointes et les archives e-facturation (0 = illimité par défaut), purge planifiée via `/api/cron/run` avec audit `PURGE`.
- **Identifiants marocains renforcés** (`src/lib/identifiers.ts`) : ICE 15 chiffres, IF 6 à 10 chiffres, CNSS 5 à 15 chiffres, RIB 24 chiffres avec clé modulo 97 ; schémas Zod partagés mis à jour (`optionalIfSchema`, `optionalCnssSchema`, etc.).

### Ajouté — Conformité fiscale et comptable

- **Retenue à la source paramétrable** par société (désactivée par défaut et dans le seed) : activation, taux (%), seuil HT ; calcul arrondi HALF_UP sur le total HT des factures d'achat, persistance dans `Document.withholdingCents`, compte `4421` (`WITHHOLDING_PAYABLE`), net à payer fournisseur (`TTC − retenue`), soldes/statuts/listes de paiement/DTO/PDF/détail de document ; reversement manuel banque ou caisse (`remitWithholding`) contrôlé par le solde disponible et audité. Colonnes et règles rétro-remplies par migration.
- **Clôture d'exercice** : table `FiscalYear` (statut `OPEN`/`CLOSED`, verrouillage), clôture par exercice dans l'ordre chronologique avec écritures équilibrées `CL` au 31/12 (classes 6/7 → compte `1201` `RESULT_CARRYFORWARD`) et `AN` au 01/01 N+1 (soldes de bilan classes 1 à 5), audit `CLOSE_FISCAL_YEAR` ; verrouillage de toute création/modification/validation de document, écriture, paiement ou reversement sur un exercice clos ; grand livre et balance reprenant les soldes d'ouverture depuis les à-nouveaux ; UI Paramètres → Exercices.
- **Guide des mentions légales par forme juridique** dans Paramètres → Société (SARL, SARL AU, SA, SAS, SNC, auto-entrepreneur, association) avec champs libres et textes i18n.
- **Nouveaux comptes et journaux** : comptes `1201` « Résultat de l'exercice (indicatif) » et `4421` « Retenue à la source à payer (indicatif) », règles `WITHHOLDING_PAYABLE`/`RESULT_CARRYFORWARD`, journaux `AN` (à-nouveaux) et `CL` (clôture).
- Traductions **fr / ar / en** synchronisées pour tous les nouveaux écrans et messages ; migration `20261219000000_v1_1_production_compliance` + `20261219000100_v1_1_company_delete_guards` (5 migrations au total).
- Documentation mise à jour : points à vérifier (#3 mentions, #5 retenue, #7 rétention, #8/#9 identifiants/RIB, #10 plan comptable, #18 clôture), décisions d'architecture, revue de sécurité, guide utilisateur, sauvegarde et README.

### Corrigé

- Onglets de la page Paramètres : liens next-intl localisés sans double préfixe (`/fr/fr/settings?tab=…` corrigé en `/fr/settings?tab=…`).
- Suppression d'écriture comptable toujours interdite hors suppression explicite et transactionnelle d'une société (trigger dédié `trg_journal_entry_delete` + contrôle d'équilibre).
- **Navigation client** : suppression de `src/app/[locale]/loading.tsx` qui déclenchait le bug Next.js 15.5 #98305 (clic `<Link>` pendant l'hydratation laissant une transition suspendue sans changement d'URL ni erreur) ; guide des mentions légales corrigé (clé i18n résolue à la racine, testé en E2E).

### Sécurité

- Rate limiting partagé multi-instances, HSTS par défaut en production, CSP production sans `'unsafe-eval'`, logs JSON expurgés, suppression de société auditée au niveau plateforme et gardes PostgreSQL ciblées, sauvegarde vérifiée et chiffrable.

### Tests

- 194 tests Vitest (100 unitaires + 94 d'intégration sur PostgreSQL réel) et 13 tests E2E Playwright, lint et typecheck verts, build local et image Docker validés sur base fraîche.

### À vérifier

- Voir [docs/A_VERIFIER.md](docs/A_VERIFIER.md) : retenue à la source désactivée par défaut (taux/seuils/base à valider), rétention à 0 (durées légales), clôture d'exercice et à-nouveaux, guide des mentions légales, formats ICE/IF/CNSS/RIB, spécifications DGI non publiées.

## [1.0.0] — 2026-12-19

Première version complète : SaaS multi-entreprises de gestion commerciale et de conformité pour PME marocaines.

### Ajouté — Phase 0 : fondations

- Configuration Next.js 15 (App Router, TypeScript strict, sortie standalone), Tailwind CSS, ESLint, Prettier, Vitest, Playwright, Dockerfile multi-étapes et `docker-compose.yml` (app, PostgreSQL 16, Mailpit, scheduler).
- Schéma Prisma complet et migrations SQL versionnées avec triggers d'intégrité (immutabilité des documents validés, équilibre comptable différé, interdiction de suppression d'écritures).
- Bibliothèques transverses : `money.ts` (BigInt, arrondi HALF_UP), `tenant.ts` (extension Prisma `forCompany`), `authz.ts`, `rbac.ts`, `rate-limit.ts`, `password.ts` (argon2id), `dates.ts`, `mail.ts`, `storage.ts`, `validation/*` (Zod), `audit.ts`.
- Authentification Auth.js v5 (connexion, inscription, mot de passe oublié, réinitialisation), onboarding multi-sociétés, changement de société sécurisé.
- Internationalisation next-intl fr / ar (RTL) / en avec clés synchronisées.
- En-têtes de sécurité (CSP, X-Frame-Options, nosniff, etc.), rate limiting de connexion, page `/api/health`.

### Ajouté — Phase 1 : identité fiscale et tiers

- Gestion des sociétés (identité, identifiants ICE/IF/RC/patente/CNSS, régime TVA, conditions de paiement, pénalités, mentions légales) et des membres avec rôles.
- Tiers clients/fournisseurs : CRUD, validation ICE/IF, avertissement de doublon ICE, import CSV.
- Catalogue produits/services, comptes bancaires avec validation du RIB marocain (24 chiffres, clé mod 97).
- Paramètres société complets : taux de TVA configurables, séquences de numérotation, plan de comptes CGNC et règles comptables, rubriques TVA, plafond espèces, rappels, e-facturation.

### Ajouté — Phase 2 : documents commerciaux et PDF

- Devis, factures, avoirs, bons de commande et factures d'achat avec lignes, remises, multi-taux de TVA, calculs temps réel et validation Zod partagée.
- Numérotation transactionnelle continue par société/type/exercice avec préfixe configurable (`FA/2026/0001`).
- Workflow brouillon → validé, immuabilité des documents validés, conversion devis → facture, avoirs plafonnés au restant de la facture d'origine.
- PDF facture FR/AR (RTL) avec en-tête complet, ICE client, récapitulatif TVA par taux, RIB, conditions de paiement/retard, mention d'exonération et montant en toutes lettres (`amountToWordsFr`, `amountToWordsAr`, 40 tests).
- Envoi de documents par e-mail, pièces jointes (types autorisés, 5 Mo max) et journal d'audit.

### Ajouté — Phase 3 : TVA et rapports

- Rapports de TVA mensuels et trimestriels, régimes débits et encaissements (paiements alloués), TVA facturée par taux, TVA récupérable immobilisations/charges, TVA due ou crédit.
- Exports PDF, CSV et XLSX des rapports de TVA, de la balance âgée et des journaux ventes/achats.
- Rubriques de déclaration configurables, contrôle de cohérence comptes TVA ↔ rapport TVA.

### Ajouté — Phase 4 : encaissements, chèques et effets

- Paiements entrants/sortants alloués à plusieurs factures (partiel, trop-perçu), modes espèces, chèque, effet, virement, carte.
- Chèques et effets avec workflow historisé `DRAFT → PORTFOLIO → DEPOSITED → COLLECTED` / `UNPAID` / `CANCELLED`, événements, frais bancaires, réouverture des factures impayées.
- Échéancier (liste + calendrier), bordereau de remise en banque PDF FR/AR/EN, rappels d'échéance in-app et e-mail configurables.
- Plafond des paiements en espèces paramétrable (avertissement ou blocage, période jour/mois/aucune), tâche cron `/api/cron/run` protégée par secret.

### Ajouté — Phase 5 : comptabilité CGNC

- Écritures comptables équilibrées générées automatiquement à la validation des factures, avoirs et paiements via des règles configurables par société.
- Grand livre, balance, journaux, contrôle d'équilibre et tests garantissant l'équilibre de toute écriture.

### Ajouté — Phase 6 : facturation électronique (simulation)

- Interface `EInvoiceProvider`, `MockProvider` (acceptation, rejet, erreur réseau), registre de fournisseurs.
- File d'envoi avec journal `PENDING/SENT/ACCEPTED/REJECTED/ERROR`, tentatives, backoff exponentiel plafonné, clé d'idempotence, archivage des payloads/réponses, tableau de bord des rejets et taux de succès, relance manuelle.
- Paramètres test/production par société. **Aucun appel réel à la DGI.**

### Ajouté — Phase 7 : tableau de bord, finitions et livraison

- Tableau de bord (CA, encaissements, créances/échéances, TVA estimée, retards, alertes de conformité), recherche globale, notifications, paramètres complets, pages d'erreur/chargement/états vides, squelettes.
- Seed de démonstration idempotent : société fictive « Atlas Négoce SARL », 10 clients, 10 fournisseurs, 20 factures tous taux, avoir, devis, 6 factures d'achat, 5 chèques, 5 effets, paiement espèces au-dessus du seuil, rapport TVA, envois e-facture simulés.
- Documentation : README, guide utilisateur par rôle, décisions d'architecture, points à vérifier, sauvegarde/restauration, revue de sécurité, changelog.
- CI GitHub Actions (lint, typecheck, tests, build, E2E), hook husky `pre-commit` avec lint-staged.
- Empaquetage Docker : bundle du seed compilé par esbuild, démarrage avec migrations et seed automatique idempotent, copie des polices PDF et des polices standard pdfkit.

### Corrigé

- Navigation après Server Action : remplacement des redirections client `router.push`/`redirect()` sujettes à annulation de requête RSC par Next 15 par des navigations navigateur fiables (`window.location.assign`) et prise en charge de `redirectToIdPrefix` dans `ActionForm`.
- Blocage des transitions `useTransition` dans les formulaires clients (`ActionForm`, formulaires documents/paiements/instruments/e-facture/import).
- PDF en sortie standalone : externalisation de `pdfkit` et inclusion de ses polices standard.
- Exports TVA/PDF : suppression de la double application du signe des avoirs (montants déjà négatifs dans les instantanés).
- Filtrage des requêtes d'actions serveur avec `runAction` et remontée correcte des erreurs `NEXT_REDIRECT`.

### Sécurité

- Isolation multi-sociétés testée, RBAC serveur sur chaque action, validation Zod, limitation de débit, en-têtes de sécurité, aucun secret dans le dépôt, accès authentifié aux PDF/exports/pièces jointes/archives.
- Détails et recommandations de production dans [docs/SECURITY.md](docs/SECURITY.md).

### À vérifier

- Valeurs légales et spécifications externes (taux de TVA, rubriques, mentions légales, plafond espèces, calendrier/spécifications e-facturation DGI, retenue à la source, conservation des documents, CGNC, RIB/ICE/IF) : voir [docs/A_VERIFIER.md](docs/A_VERIFIER.md).
