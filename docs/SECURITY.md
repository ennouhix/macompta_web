# Revue de sécurité

Revue effectuée avant la livraison `v1.0.0`, portant sur le code applicatif, les Server Actions, les routes API, l'authentification, l'isolation des données et la configuration de déploiement.

## Synthèse des contrôles en place

### Authentification et sessions

- Auth.js v5 avec fournisseur _Credentials_ ; mots de passe hachés en **argon2id** (19 MiB, t=2, p=1).
- Sessions **JWT** signées avec `AUTH_SECRET`, durée 8 h, cookies `httpOnly`, `SameSite=Lax` (et `Secure` en HTTPS).
- Protection contre l'énumération d'e-mails à la connexion : message générique et coût constant (vérification argon2 factice) pour les comptes inexistants.
- **Rate limiting** des échecs de connexion : 10 tentatives / 300 s par couple IP + e-mail (paramétrable `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_SEC`), stockage mémoire. Limite : non partagé entre instances (voir recommandations).
- Réinitialisation de mot de passe : jeton aléatoire 256 bits, seul le hash SHA-256 est stocké, expiration 1 heure, usage unique, comparaison à temps constant. La réponse de « mot de passe oublié » ne révèle pas l'existence du compte.
- `trustHost: true` est nécessaire derrière le proxy de déploiement ; `AUTH_URL` doit être correctement configuré en production.

### Autorisation et isolation multi-sociétés

- Chaque Server Action et route API appelle `getCurrentTenant(permission)` / `requireTenant(companyId, permission)` : session vérifiée, appartenance (`Membership`) re-vérifiée en base, rôle contrôlé par `can(role, permission)`.
- La société courante (cookie `macompta_company`) n'est jamais acceptée sans vérification d'appartenance en base.
- Toutes les requêtes métier passent par `forCompany(companyId)` (extension Prisma ajoutant `companyId` aux lectures/mises à jour/suppressions/agrégats), limitant les risques d'accès croisé. Des tests d'intégration dédiés (`tests/integration/tenant.test.ts`) vérifient l'isolation.
- La matrice de permissions est centralisée dans `src/lib/rbac.ts` ; les contrôles d'accès UI ne remplacent jamais les contrôles serveur.

### Validation et entrées

- Toutes les entrées serveur (formulaires, Server Actions, paramètres d'URL) sont validées par des schémas Zod stricts (`src/lib/validation/schemas.ts`) ; les erreurs sont renvoyées sous forme de clés i18n, sans fuite de détails internes.
- Requêtes SQL via Prisma (requêtes paramétrées) ; les rares requêtes brutes sont limitées aux migrations/triggers et aux utilitaires de test.
- Téléversement de pièces jointes : liste blanche de types MIME, taille maximale 5 Mo, nom de fichier assaini, clé de stockage générée aléatoirement (pas de traversée de chemin), accès filtré par société et contrôle RBAC (`attachments.write`).

### Intégrité et audit

- Immutabilité des documents validés garantie par des triggers PostgreSQL (interdiction UPDATE/DELETE sur documents non brouillon et leurs lignes) ; suppression d'écriture comptable interdite ; équilibre débit/crédit vérifié par contrainte différée.
- `AuditLog` alimenté pour toute création, modification, validation, suppression de document comptable et opérations sensibles (qui, quoi, quand, société, utilisateur).
- Le journal d'audit est consultable uniquement par OWNER/ADMIN.

### Sécurité web

- En-têtes de sécurité appliqués à toutes les routes (`next.config.ts`) : `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'self' blob:`, `base-uri 'self'`, `form-action 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`. `X-Powered-By` désactivé.
- **CSRF** : les Server Actions Next.js vérifient l'en-tête `Origin` par rapport à `Host` ; les cookies sont `SameSite=Lax` ; Auth.js gère son jeton CSRF. Aucune route API personnalisée de mutation n'existe en dehors des Server Actions et d'Auth.js. `/api/cron/run` exige le secret partagé `x-cron-secret` (ou paramètre `secret`) et refuse si `CRON_SECRET` est absent.
- Routes de téléchargement (PDF, exports, pièces jointes, archives e-facture) : authentification + contrôle de société systématiques. Un visiteur non authentifié reçoit 401/redirection (testé en E2E).
- Échappement HTML des contenus interpolés dans les e-mails (`escapeHtml` pour le nom et le lien de réinitialisation). React échappe par défaut les contenus rendus.
- Aucun secret dans le dépôt : `.env` est ignoré, `.env.example` ne contient que des valeurs d'exemple. `.env.test` ne contient que des secrets de test locaux.
- Aucun appel réseau réel vers la DGI ni vers des API externes dans le code de facturation électronique (`MockProvider` uniquement).

### Chaîne d'approvisionnement et déploiement

- Dépendances verrouillées par `package-lock.json` ; `npm ci` utilisé en CI et dans l'image Docker.
- Image Docker multi-étapes, utilisateur non-root `nextjs`, `NODE_ENV=production`, healthcheck.
- CI GitHub Actions : lint, typecheck, tests unitaires + intégration (PostgreSQL 16 réel), build, E2E Playwright.

## Points d'attention et recommandations de production

1. **TLS / HSTS** : déployer derrière un reverse proxy HTTPS et ajouter `Strict-Transport-Security: max-age=31536000; includeSubDomains` au niveau du proxy (non ajouté inconditionnellement par l'application pour ne pas bloquer le développement local en HTTP).
2. **Secrets** : définir des valeurs fortes et uniques pour `AUTH_SECRET` (≥ 32 octets aléatoires), `CRON_SECRET`, le mot de passe PostgreSQL et les identifiants SMTP. Ne pas utiliser les valeurs par défaut de `docker-compose.yml`.
3. **Seed de démonstration** : positionner `SEED_DEMO=false` en production (le compte `demo@macompta.ma` et son mot de passe connu ne doivent pas exister). Créer un compte administrateur réel et changer les identifiants.
4. **Rate limiting** : le stockage en mémoire est suffisant pour une instance unique. Pour un déploiement multi-instances ou derrière un répartiteur, déplacer le compteur dans Redis/PostgreSQL et s'assurer que l'IP client provient d'un en-tête de proxy fiable (`x-forwarded-for`).
5. **CSP** : `script-src` autorise `'unsafe-inline'` et `'unsafe-eval'` (nécessaires au fonctionnement de Next.js dans cette configuration). Envisager des nonces/hashes et retirer `'unsafe-eval'` en production si le build le permet.
6. **Sauvegardes** : chiffrées, hors site, testées régulièrement (voir [BACKUP.md](BACKUP.md)). Protéger le volume `STORAGE_DIR` et limiter les accès au volume PostgreSQL.
7. **Journalisation** : les erreurs serveur ne sont pas journalisées de façon centralisée ; ajouter une collecte de logs et une supervision de `/api/health` en production.
8. **Mises à jour** : surveiller les avis de sécurité de Next.js, Auth.js (version bêta), Prisma, argon2 et des dépendances ; mettre à jour le peer `@playwright/test` lorsque le poste de développement passe à Node 20+.
9. **Retenue à la source, archivage probant, conformité DGI** : non couverts à ce stade — voir [A_VERIFIER.md](A_VERIFIER.md).
10. **Données personnelles** : vérifier la conformité déclarative (loi 09-08 / RGPD) pour les données clients, la durée de conservation et les droits d'accès/suppression.

## Vérifications exécutées

- `npm run lint` (0 erreur, 0 avertissement), `npm run typecheck` (0 erreur).
- 166 tests Vitest dont tests d'isolation multi-sociétés, d'immutabilité, d'équilibre comptable, de permissions et de sécurité des accès.
- 12 tests Playwright dont refus d'accès non authentifié au PDF, validation des formulaires, connexion et RTL.
- Inspection des routes API : toutes les routes de données exigent une session et un contrôle de société/permission ; seule `/api/health` est publique et ne renvoie aucune donnée sensible.
- Vérification de l'absence d'appels externes DGI et de secrets dans le code source.
