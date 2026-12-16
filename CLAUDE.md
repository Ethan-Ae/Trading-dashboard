# OneRtrade — Consignes pour Claude

## 🛑 RÈGLE N°1 — AUCUN TRADE NI CAPTURE NE DOIT JAMAIS ÊTRE PERDU

- Aucun trade et aucune capture d'écran ne doit jamais être perdu, quelle que soit
  la modification demandée.
- **Migrations additives uniquement** : ajouter des tables, colonnes ou index ;
  jamais de `DROP`, `TRUNCATE`, `DELETE`, ni d'`ALTER` qui supprime, renomme ou
  réécrit des données existantes.
- **La référence n'est pas un chiffre fixe : elle se mesure à chaque fois.**
  - **Avant** chaque migration ou opération touchant aux données : mesurer le nombre
    de trades et le volume total des captures (`octet_length`), et noter ces valeurs.
  - **Après** : refaire exactement la même mesure. Les valeurs doivent être
    **identiques** à celles mesurées juste avant.
  - Si elles diffèrent : **s'arrêter immédiatement et prévenir l'utilisateur**,
    sans rien tenter d'autre.
- Repère daté, à titre indicatif uniquement (ce n'est **pas** un seuil) :
  763 trades / 319414683 octets (`octet_length`) au 15.12.2026.

## 📋 Plan validé avant de coder

- Toujours présenter un plan (fichiers touchés, migration éventuelle, comportement)
  et **attendre l'OK explicite de l'utilisateur avant d'écrire du code**.

## 🧪 Tests en prod : compte admin ou compte client

- **Changement d'affichage visible par tous** (mise en page, libellés, graphiques,
  traduction…) : un test avec le **compte admin** de l'utilisateur suffit. Ne pas lui
  demander de se connecter en client.
- **Changement qui touche à la visibilité** (données réservées à l'admin, licences,
  accès payant / Premium, essai) : tester **aussi** avec un compte client (non admin),
  et ce n'est que dans ce cas qu'on demande à l'utilisateur de se connecter en client.

## 📁 Dossier de travail

- Travailler **uniquement dans `~/Projects/Trading-dashboard`**, **jamais** dans le
  dossier OneDrive (`~/Library/CloudStorage/OneDrive-Personnel/OneRtrade/OneRtrade`),
  ni pour lire, ni pour modifier, ni pour committer.

## ⚠️ RÈGLE ABSOLUE — NE JAMAIS SUPPRIMER LES DONNÉES DES UTILISATEURS

Quand on me demande de **modifier** quoi que ce soit, je ne dois **JAMAIS** supprimer,
écraser ou altérer les données des utilisateurs (tables Supabase `trades`,
`user_preferences`, `subscriptions`, ou les comptes Auth).

- Aucune modification de code ne doit déclencher d'effacement de données utilisateur.
- Pour l'i18n : les **valeurs stockées en base restent en français** (matching /
  persistance) ; on traduit uniquement l'**affichage** (`tVal()` / `L()`).
- Les seules suppressions autorisées sont celles **explicitement déclenchées par
  l'utilisateur lui-même** depuis l'UI (ex. « Tout supprimer », « Supprimer mon
  compte ») — jamais comme effet de bord d'une autre modification.
- En cas de doute sur l'impact d'un changement sur les données : **demander avant**.

## Contexte du projet

- App = **un seul fichier** `index.html` (gros `<script>` inline). Plus endpoints
  serverless dans `api/` (`create-checkout.js`, `stripe-webhook.js`, `delete-account.js`).
- État JS : `let` à portée module (PAS sur `window`) ; les `function` hoistées sont
  appelables depuis les `onclick` inline.
- **Supabase** (auth + données) · **Stripe** (paiements) · déployé sur **Vercel**
  (`onertrade.ch` / `www.onertrade.ch`).
- 📁 **Dossier de travail : `~/Projects/Trading-dashboard` uniquement** (clone git de
  `github.com/Ethan-Ae/Trading-dashboard`). **Jamais** l'ancien dossier OneDrive
  (`~/Library/CloudStorage/OneDrive-Personnel/OneRtrade/OneRtrade`) : sa synchro a
  déjà corrompu des objets git. Chemins, commandes (`pbcopy`, git, scripts) et
  commits pointent toujours vers `~/Projects/Trading-dashboard`.
- Avant chaque commit, vérifier l'intégrité (`wc -l index.html`, marqueurs
  `renderQuarterly`/`lp-hero`/`RESULT_OPTIONS`) puis **commit + push rapidement**
  après chaque travail.
- **Node est installé** localement (`/usr/local/bin/node`, v24) : utilisable pour des
  scripts de vérification. L'app se valide via la preview (serveur statique Python,
  port 5173) ; les endpoints `api/` ne tournent pas en local (pas de credentials).

## i18n & devise

- Bilingue FR/EN : `STRINGS={fr,en}`, `t(key)`, `applyTranslations()`, `setLang()`,
  helpers `L(fr,en)` et `tVal(valeurStockéeFR)`.
- **Site public (non connecté) = toujours anglais** (`currentLang='en'` au démarrage,
  on ne lit PAS le localStorage). Le français vient **uniquement** de la préférence
  du compte après connexion (`loadUserPreferences` → `setLang`).
- **Devise liée à la langue** : FR → EUR, EN → USD (`currencyForLang`). Pas de choix
  de devise indépendant. Les clients français restent en EUR.
