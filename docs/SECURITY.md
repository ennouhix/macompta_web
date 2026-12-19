# Revue de sécurité

Revue du code applicatif, des Server Actions, des routes API, de l'authentification, de l'isolation des données et de la configuration de déploiement, mise à jour pour la livraison **`v1.1.0`** (socle production + conformité).

## Synthèse des contrôles en place

### Authentification et sessions

- Auth.js v5 avec fournisseur _Credentials_ ; mots de passe hachés en **argon2id** (19 MiB, t=2, p=1).
- Sessions **JWT** signées avec `AUTH_SECRET`, durée 8 h, cookies `httpOnly`, `SameSite=Lax` (et `Secure` en HTTPS).
- Protection contre l'énumération d'e-mails à la connexion : message générique et coût constant (vérification argon2 factice) pour les comptes inexistants.
- **Rate limiting** des échecs de connexion : 10 tentatives / 300 s par couple IP + e-mail (paramétrable `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_SEC`), stockage **PostgreSQL partagé par défaut** (`RATE_LIMIT_STORE=postgres`, table `RateLimitBucket`, UPSERT atomique et fenêtre glissante — fonctionne en multi-instances). Le stockage `memory` reste disponible pour les tests/dépannage. Les compteurs expirés sont purgés à chaque passage du cron (`pruneRateLimits`). Les blocages sont journalisés (`auth_rate_limited`) sans exposer de secret.
- Réinitialisation de mot de passe : jeton aléatoire 256 bits, seul le hash SHA-256 est stocké, expiration 1 heure, usage unique, comparaison à temps constant. La réponse de « mot de passe oublié » ne révèle pas l'existence du compte.
- `trustHost: true` est nécessaire derrière le proxy de déploiement ; `AUTH_URL` doit être correctement configuré en production.

### Autorisation et isolation multi-sociétés

- Chaque Server Action et route API appelle `getCurrentTenant(permission)` / `requireTenant(companyId, permission)` : session vérifiée, appartenance (`Membership`) re-vérifiée en base, rôle contrôlé par `can(role, permission)`.
- La société courante (cookie `macompta_company`) n'est jamais acceptée sans vérification d'appartenance en base.
- Toutes les requêtes métier passent par `forCompany(companyId)` (extension Prisma ajoutant `companyId` aux lectures, mises à jour, suppressions et agrégats). `FiscalYear` est intégré à `TENANT_MODELS`. Des tests d'intégration dédiés (`tests/integration/tenant.test.ts`) vérifient l'isolation.
- La matrice de permissions est centralisée dans `src/lib/rbac.ts` ; les contrôles d'accès UI ne remplacent jamais les contrôles serveur.
- **Suppression définitive d'une société** : réservée au rôle `OWNER` (`company.delete`), confirmée par la saisie exacte du nom de la société (contrôle serveur), exécutée dans une transaction avec purge des données métier, suppression des fichiers de stockage (pièces jointes + archives e-facture) et trace dans `PlatformAuditLog` (table globale qui survit à la suppression). Les triggers PostgreSQL d'immuabilité et de suppression d'écritures ne lèvent leur garde que pour la société ciblée via `set_config('macompta.allow_company_delete', companyId, true)` dans la transaction ; toute autre suppression directe reste bloquée (testé).

### Validation et entrées

- Toutes les entrées serveur (formulaires, Server Actions, paramètres d'URL) sont validées par des schémas Zod stricts (`src/lib/validation/schemas.ts`) ; les erreurs sont renvoyées sous forme de clés i18n, sans fuite de détails internes.
- Identifiants marocains contrôlés dans `src/lib/identifiers.ts` (ICE 15 chiffres, IF 6–10 chiffres, CNSS 5–15 chiffres, RIB 24 chiffres avec clé modulo 97) ; espaces normalisés, formats indicatifs à confirmer (`docs/A_VERIFIER.md`).
- Requêtes SQL via Prisma (requêtes paramétrées) ; les rares requêtes brutes sont limitées aux migrations/triggers, au rate limiting et aux utilitaires de test.
- Téléversement de pièces jointes : liste blanche de types MIME, taille maximale 5 Mo, nom de fichier assaini, clé de stockage générée aléatoirement (pas de traversée de chemin), accès filtré par société et contrôle RBAC (`attachments.write`).
- Rétention : durées configurables par société (0 = illimité par défaut) ; la purge cron supprime fichiers et lignes/archives expirées avec audit `PURGE`, sans jamais toucher aux documents comptables ni au journal e-facturation.

### Intégrité, comptabilité et audit

- Immutabilité des documents validés garantie par des triggers PostgreSQL (interdiction UPDATE/DELETE sur documents non brouillon et leurs lignes, sauf suppression transactionnelle ciblée d'une société) ; suppression d'écriture comptable interdite (trigger dédié) ; équilibre débit/crédit vérifié par contrainte différée.
- **Clôture d'exercice** : `closeFiscalYear` refuse les exercices futurs, déjà clôturés ou hors ordre chronologique, génère les écritures équilibrées `CL` (31/12, classes 6/7 → compte de résultat paramétrable) et `AN` (01/01 N+1, classes 1 à 5), puis verrouille l'exercice (`assertFiscalYearOpen`) pour toute création/modification/validation de document, paiement, reversement de retenue et écriture manuelle. Audit `CLOSE_FISCAL_YEAR`.
- **Retenue à la source** : désactivée par défaut ; calcul sur le total HT des factures d'achat au brouillon et revalidé à la validation (arrondi HALF_UP), comptabilisée sur le compte `4421`, déduite du net à payer ; reversement contrôlé par le solde disponible et audité (`PAYMENT`).
- `AuditLog` alimenté pour toute création, modification, validation, suppression de document comptable et opérations sensibles (qui, quoi, quand, société, utilisateur) ; la suppression d'une société est tracée dans `PlatformAuditLog` (non supprimable via l'isolation tenant).
- Le journal d'audit est consultable uniquement par OWNER/ADMIN.

### Sécurité web

- En-têtes de sécurité centralisés dans `src/lib/security-headers.ts` et appliqués à toutes les routes (`next.config.ts`) : `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'self' blob:`, `base-uri 'self'`, `form-action 'self'`, `'unsafe-eval'` **uniquement en développement**), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`. `X-Powered-By` désactivé. `Strict-Transport-Security` (`max-age=31536000; includeSubDomains`) activé par défaut en production (`ENABLE_HSTS=true/false` pour forcer).
- **CSRF** : les Server Actions Next.js vérifient l'en-tête `Origin` par rapport à `Host` ; les cookies sont `SameSite=Lax` ; Auth.js gère son jeton CSRF. Aucune route API personnalisée de mutation n'existe en dehors des Server Actions et d'Auth.js. `/api/cron/run` exige le secret partagé `x-cron-secret` (ou paramètre `secret`) et refuse si `CRON_SECRET` est absent.
- Routes de téléchargement (PDF, exports, pièces jointes, archives e-facture) : authentification + contrôle de société systématiques. Un visiteur non authentifié reçoit 401/redirection (testé en E2E).
- Échappement HTML des contenus interpolés dans les e-mails (`escapeHtml` pour le nom et le lien de réinitialisation). React échappe par défaut les contenus rendus.
- **Journalisation structurée JSON** (`src/lib/logger.ts`) : lignes horodatées, expurgation des clés sensibles (`password`, `token`, `secret`, `cookie`, `authorization`, `apiKey`, `smtpPassword`…), troncature de profondeur ; utilisée pour les erreurs d'actions (`action_error`), les blocages d'authentification, le cron (`cron_run`, `cron_run_failed`) et les purges (`retention_purge`).
- Aucun secret dans le dépôt : `.env` est ignoré, `.env.example` ne contient que des valeurs d'exemple. `.env.test` ne contient que des secrets de test locaux.
- Aucun appel réseau réel vers la DGI ni vers des API externes dans le code de facturation électronique (`MockProvider` uniquement).

### Chaîne d'approvisionnement, déploiement et sauvegarde

- Dépendances verrouillées par `package-lock.json` ; `npm ci` utilisé en CI et dans l'image Docker.
- Image Docker multi-étapes, utilisateur non-root `nextjs`, `NODE_ENV=production`, healthcheck.
- CI GitHub Actions : lint, typecheck, tests unitaires + intégration (PostgreSQL 16 réel), build, E2E Playwright.
- **Sauvegarde** : `scripts/backup.sh` sauvegarde la base (dump custom vérifié par `pg_restore -l`) et le volume de stockage (archive vérifiée), génère `SHA256SUMS`, chiffre optionnellement (`age`/`gpg`) et purge selon la rétention. Procédure de restauration et bonnes pratiques dans [BACKUP.md](BACKUP.md).

## Points d'attention et recommandations de production

1. **TLS** : la terminaison TLS reste assurée par un reverse proxy HTTPS ; l'application émet HSTS en production par défaut (adapter `ENABLE_HSTS` uniquement si le déploiement n'est pas encore prêt pour HSTS).
2. **Secrets** : définir des valeurs fortes et uniques pour `AUTH_SECRET` (≥ 32 octets aléatoires), `CRON_SECRET`, le mot de passe PostgreSQL et les identifiants SMTP. Ne pas utiliser les valeurs par défaut de `docker-compose.yml`.
3. **Seed de démonstration** : positionner `SEED_DEMO=false` en production (le compte `demo@macompta.ma` et son mot de passe connu ne doivent pas exister). Créer un compte administrateur réel et changer les identifiants.
4. **Rate limiting et IP client** : le stockage PostgreSQL partagé couvre le multi-instances ; s'assurer que l'IP client provient d'un en-tête de proxy fiable (`x-forwarded-for`) et que le reverse proxy écrase les en-têtes fournis par le client. Pour un très fort trafic, un stockage Redis dédié peut être envisagé.
5. **CSP** : `script-src` conserve `'unsafe-inline'` (scripts d'amorçage Next.js sans nonces) ; `'unsafe-eval'` est retiré en production. La navigation client a été fiabilisée en supprimant `loading.tsx` (bug Next.js 15.5 des transitions suspendues pendant l'hydratation, voir `docs/DECISIONS.md`). Envisager des nonces CSP lors d'une évolution du build.
6. **Sauvegardes** : chiffrées (`BACKUP_AGE_RECIPIENT`/`BACKUP_GPG_RECIPIENT`), copiées hors site et testées régulièrement (voir [BACKUP.md](BACKUP.md)). Protéger le volume `STORAGE_DIR` et limiter les accès au volume PostgreSQL.
7. **Journalisation** : les logs JSON structurés sont émis sur stdout/stderr ; les collecter (Docker/systemd/plateforme) et superviser `/api/health`, les erreurs `action_error` et les événements `auth_rate_limited`.
8. **Mises à jour** : surveiller les avis de sécurité de Next.js, Auth.js (version bêta), Prisma, argon2 et des dépendances ; mettre à jour le peer `@playwright/test` lorsque le poste de développement passe à Node 20+.
9. **Valeurs légales et conformité** : retenue à la source, durées de rétention, mentions légales par forme, clôture d'exercice, formats d'identifiants et archivage probant restent à valider — voir [A_VERIFIER.md](A_VERIFIER.md).
10. **Données personnelles** : vérifier la conformité déclarative (loi 09-08 / RGPD) pour les données clients, la durée de conservation et les droits d'accès/suppression.

## Vérifications exécutées

- `npm run lint` (0 erreur, 0 avertissement), `npm run typecheck` (0 erreur), `npm run build` (succès).
- 194 tests Vitest (100 unitaires + 94 d'intégration sur PostgreSQL réel) dont isolation multi-sociétés, immuabilité, équilibre comptable, rétention/purge, clôture d'exercice, retenue à la source, suppression de société, rate limiting PostgreSQL et identifiants.
- 13 tests Playwright (E2E) contre la stack Docker rebuildée sur base fraîche, dont accès non authentifiés refusés, validation des formulaires, connexion, RTL et paramètres v1.1.
- Script `scripts/backup.sh` exécuté sur la stack Docker (dump + archive vérifiés, empreintes SHA-256 contrôlées) et `bash -n` validé.
- Inspection des routes API : toutes les routes de données exigent une session et un contrôle de société/permission ; seule `/api/health` est publique et ne renvoie aucune donnée sensible.
- Vérification de l'absence d'appels externes DGI et de secrets dans le code source.
