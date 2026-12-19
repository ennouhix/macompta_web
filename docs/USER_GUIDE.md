# Guide utilisateur par rôle

MaCompta Web est utilisable en **français**, **arabe** (interface RTL) et **anglais** via le sélecteur de langue en haut à droite. Toutes les pages sont accessibles sur mobile et au clavier.

> Compte de démonstration local : `demo@macompta.ma` / `Demo2026!` (rôle OWNER, société « Atlas Négoce SARL »).

## Notions transverses

- **Société courante** : le sélecteur en haut de l'écran permet de basculer entre les sociétés auxquelles vous appartenez. Toutes les données affichées et modifiables sont limitées à la société courante.
- **Rôles** : `OWNER` (propriétaire), `ADMIN` (administrateur), `ACCOUNTANT` (comptable), `SALES` (commercial), `READER` (lecteur). Un utilisateur peut avoir un rôle différent par société.
- **Notifications** : la cloche en haut à droite affiche les rappels d'échéance, relances et alertes ; « Tout marquer comme lu » les acquitte.
- **Recherche globale** : champ de recherche dans l'en-tête (clients, fournisseurs, documents, produits…).
- **Langue** : changer la langue recharge la page dans la locale choisie (`fr`, `ar`, `en`).

## Tous les rôles (consultation)

Tous les membres peuvent consulter les écrans autorisés par leur rôle :

- **Tableau de bord** (`/dashboard`) : chiffre d'affaires, encaissements, créances et échéances, TVA estimée, retards, alertes de conformité.
- **Tiers** : liste et fiche client/fournisseur (coordonnées, ICE, IF, RC, historique des documents).
- **Produits & services** : catalogue, prix HT, TVA associée.
- **Documents** : liste filtrable (devis, factures, avoirs, bons de commande, factures d'achat), détail avec lignes, récapitulatif TVA, pièces jointes et téléchargements PDF FR/AR.
- **Paiements et instruments** : historique des encaissements/décaissements, chèques et effets (liste, filtres, calendrier des échéances), bordereaux de remise.
- **TVA** : historique des rapports, rapports détaillés et exports PDF/CSV/XLSX.
- **États comptables** : journaux, grand livre, balance, contrôle de cohérence TVA.
- **Audit** (OWNER/ADMIN uniquement) : piste d'audit horodatée des créations/modifications/validations/suppressions.

Le rôle `READER` ne voit que les écrans de consultation et aucune action de création/modification/suppression.

---

## OWNER (propriétaire)

Le OWNER dispose de tous les droits, y compris la gestion des membres et les paramètres de la société.

### Onboarding et sociétés

1. Créez un compte via **Inscription** puis renseignez les informations de votre société (dénomination, forme juridique, capital, ICE, IF, RC, patente, CNSS, adresse, coordonnées, régime de TVA, conditions de paiement, pénalités de retard, mentions légales).
2. Les données de référence (taux de TVA, plan de comptes CGNC, règles comptables, rubriques de TVA, séquences de numérotation) sont créées automatiquement et restent modifiables dans **Paramètres**.
3. Vous pouvez créer ou rejoindre d'autres sociétés depuis l'écran **Mes sociétés**.

### Paramètres société (`/settings`)

Onglets disponibles :

- **Société** : identité, adresse, identifiants fiscaux (ICE 15 chiffres, IF 6–10 chiffres, CNSS 5–15 chiffres contrôlés ; RC et patente libres), régime TVA (débits/encaissements), délais de paiement, pénalités de retard, mentions légales, note de bas de facture. Un **guide des mentions légales** adapté à la forme juridique (SARL, SARL AU, SA, SAS, SNC, auto-entrepreneur, association) affiche les points à vérifier. La **zone dangereuse** permet au OWNER de supprimer définitivement la société après saisie exacte de son nom (irréversible, audité).
- **TVA** : taux collectés/déductibles (création, modification, activation, catégorie d'exonération, rubrique).
- **Numérotation** : préfixes, compteur et exemple par type de document et exercice.
- **Banques** : comptes bancaires avec RIB marocain (24 chiffres, clé mod 97 vérifiée), banque par défaut.
- **Plan comptable** : comptes CGNC (code, libellé, classe), création et modification (dont compte de résultat `1201` et retenue à payer `4421`, indicatifs).
- **Règles comptables** : affectation des journaux/opérations aux comptes (clients, fournisseurs, retenue à la source, résultat, TVA, ventes, achats, banque, caisse, transit chèques/effets, frais bancaires).
- **Rubriques TVA** : libellés et codes des rubriques du rapport de TVA.
- **Seuils & rappels** : ICE client obligatoire, plafond des paiements en espèces (montant, période jour/mois/aucune, mode avertir/bloquer), nombre de jours avant échéance pour les rappels.
- **Retenue à la source** (OWNER/ADMIN pour le paramétrage ; OWNER/ADMIN/ACCOUNTANT pour le reversement) : désactivée par défaut ; taux (%) et seuil HT (0 = sans seuil) paramétrables. Calculée sur le total HT des factures d'achat, déduite du net à payer fournisseur, comptabilisée au compte `4421`. Le solde à reverser et le formulaire de reversement (banque ou caisse) figurent sur le même onglet. _Valeurs à faire valider — voir docs/A_VERIFIER.md._
- **Rétention & archivage** : durée en jours pour les pièces jointes et pour les archives de facturation électronique (0 = conservation illimitée par défaut). La purge est exécutée par le cron et auditée.
- **Exercices** : liste des exercices, statut ouvert/clôturé, clôture par l'OWNER/ADMIN/ACCOUNTANT. La clôture génère l'écriture de clôture (`CL`) et les à-nouveaux (`AN`) puis verrouille l'exercice (plus aucune validation, écriture ou paiement sur l'année).
- **E-facturation** : accès à la page dédiée (onglet ou page `/einvoice`) pour l'activation, l'environnement `TEST`/`PRODUCTION`, le nombre maximum de tentatives et le délai de base du backoff.
- **Membres** : invitation/ajout de membres par e-mail avec rôle (`ADMIN`, `ACCOUNTANT`, `SALES`, `READER`), changement de rôle, retrait.

### Facturation électronique

- Activez la file depuis la page **E-facturation** (`/einvoice`) : activation, environnement `TEST`/`PRODUCTION`, tentatives maximales, délai de base du backoff. Les factures validées sont mises en file (`PENDING`).
- L'écran **E-facturation** affiche le tableau de bord (taux de succès, rejets, en attente) et le journal détaillé (tentatives, réponse brute, archive JSON téléchargeable).
- La file est traitée automatiquement via `/api/cron/run` (tâche planifiée) ou manuellement par le bouton d'exécution. Les erreurs peuvent être relancées avec backoff exponentiel plafonné.

### Audit et conformité

- Consultez **Audit** pour suivre qui a fait quoi et quand.
- Vérifiez le **Contrôle de cohérence TVA** (comptes 4451 / 3451+3452 vs rapport TVA) et les alertes de conformité du tableau de bord.

---

## ADMIN (administrateur)

Dispose des mêmes droits que le OWNER sur la gestion courante de la société.

> La suppression définitive d'une société est réservée au OWNER (Paramètres → Société, zone dangereuse) : confirmation par le nom exact de la société, audit plateforme et suppression des données et fichiers. Cette action est irréversible.

- Gère la société, les paramètres, les membres, les tiers, produits, documents, paiements, TVA, comptabilité, e-facturation et l'audit.
- Peut tout consulter et corriger les données de référence (taux, comptes, règles, rubriques, séquences).

---

## ACCOUNTANT (comptable)

Le comptable gère les aspects comptables, fiscaux et financiers ; il ne gère ni la société, ni les membres.

- **Tiers, produits et documents** : créer/modifier des brouillons, valider des documents, générer des avoirs, convertir des devis en factures.
- **Paiements & instruments** : saisir les encaissements et décaissements (espèces, virement, chèque, effet, carte), les allouer aux factures (plusieurs factures possibles, partiel, trop-perçu), suivre les chèques/effets (`PORTEFEUILLE → REMIS EN BANQUE → ENCAISSÉ` ou `IMPAYÉ`/`ANNULÉ`), gérer les impayés et frais, générer les bordereaux de remise.
- **TVA** : générer les rapports mensuels ou trimestriels (régime débits ou encaissements), les exporter en PDF/CSV/XLSX, consulter la balance âgée et les journaux ventes/achats.
- **Comptabilité** : consulter et exporter le grand livre, la balance, les journaux ; vérifier la cohérence TVA.
- **E-facturation** : consulter le journal, lancer la file, relancer les erreurs.
- **Consultation** de la société, des paramètres et du tableau de bord (sans modification de la société ni des membres).

---

## SALES (commercial)

Le commercial se concentre sur les clients et les documents commerciaux ; il n'a pas accès aux paiements, à la TVA, à la comptabilité ni aux paramètres.

- **Tiers** : créer/modifier des clients et fournisseurs, importer des tiers par CSV (modèle téléchargeable).
- **Produits** : créer/modifier les produits et services.
- **Documents commerciaux** : créer et modifier des devis, factures, avoirs, bons de commande, factures d'achat en brouillon ; valider un document (il devient **immuable**) ; convertir un devis en facture ; créer un avoir sur une facture ; annuler un document annulable ; télécharger les PDF FR/AR ; envoyer un document par e-mail ; ajouter ou supprimer des pièces jointes.
- **Consultation** : tableau de bord, listes, TVA et comptabilité en lecture seule (selon la matrice).

---

## READER (lecteur)

Accès en **lecture seule** à l'ensemble des données de la société : tableau de bord, tiers, produits, documents et PDF, paiements, instruments, TVA, comptabilité, e-facturation (journal), à l'exclusion des écrans réservés (audit, paramètres, membres). Aucune création, modification, validation, suppression ni téléversement de pièce jointe.

---

## Parcours pas à pas : facturer un client

1. **Créer le client** : _Tiers → Nouveau tiers_, saisir au minimum le nom (ICE optionnel ou obligatoire selon les paramètres ; saisir une chaîne vide pour « pas d'ICE »). Un ICE déjà utilisé déclenche un simple avertissement.
2. **Créer la facture** : _Documents → Nouveau document → Facture_, choisir le client, la date d'émission et la date d'échéance (≥ date d'émission), ajouter les lignes (désignation, unité, quantité, prix HT, remise éventuelle, taux de TVA). Le total TTC, la TVA par taux et le total en lettres se mettent à jour en direct.
3. **Enregistrer en brouillon** ou **Enregistrer et valider**. À la validation :
   - un numéro définitif est attribué (`FA/2026/0001`) ;
   - le document devient immuable (toute correction passe par un avoir) ;
   - les écritures comptables équilibrées sont générées ;
   - si l'e-facturation est activée, la facture entre dans la file d'envoi simulé.
4. **Télécharger / envoyer** : boutons PDF FR et AR, envoi par e-mail au client (si une adresse e-mail est renseignée).
5. **Encaisser** : _Paiements → Nouveau paiement_, choisir le client, le mode, le montant, allouer tout ou partie aux factures ouvertes. Pour les chèques/effets, renseigner le numéro et la date d'échéance ; suivre ensuite le statut dans _Instruments_ et imprimer le bordereau de remise.

## Parcours pas à pas : déclaration de TVA

1. _TVA → Générer un rapport_ : choisir mensuel ou trimestriel, l'année, la période (1–12 pour mensuel, 1–4 pour trimestriel) et le régime (défaut : régime de la société).
2. Le rapport détaille la TVA facturée par taux, la TVA récupérable sur immobilisations et sur charges, la TVA due ou le crédit, avec les avoirs en déduction.
3. Exporter en PDF, CSV ou XLSX depuis le rapport.
4. Consulter l'historique et, pour un comptable, le contrôle de cohérence avec les comptes de TVA.

## Sauvegarde et restauration

Voir [BACKUP.md](BACKUP.md) pour la sauvegarde PostgreSQL, le volume de stockage, le script `scripts/backup.sh` et la procédure de restauration.
