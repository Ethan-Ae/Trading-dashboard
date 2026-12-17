# Karva — plan (point 3 de la feuille de route)

> Ce document est un plan : aucun code de production n'est écrit. Les maquettes de
> `docs/karva/` sont statiques et utilisent des valeurs **fictives**.
> Pour les voir en local : config « Karva maquettes » (port 5179).

---

## 0. Ce que j'ai trouvé dans l'existant

| Sujet | Constat | Conséquence |
|---|---|---|
| Landing (`lp-*`) | Elle ne parle que du journal. L'espace Marchés n'y apparaît pas. La marque s'écrit de deux façons (« OneR Trade » et « OneRtrade »). | La nouvelle landing doit présenter le terminal **et** le journal. |
| Langue du site public | Il s'affiche en anglais, mais `<html lang="fr">`, et le `<title>`, la description et `og:` sont en français. | À corriger au moment de la bascule (SEO, lecteurs d'écran). |
| Couleurs | Ce sont celles du système d'Apple (`#ff9f0a`, `#30d158`, `#ff453a`, `#0a84ff`, fond noir) avec la police système SF. Le gris `--text3` n'a que **2,8:1** de contraste sur les cartes. | La marque n'a pas d'identité propre et ce texte est trop pâle. |
| Couleurs écrites en dur | Dans `index.html` : 161 codes hex et 62 `rgba(255,159,10…)`. Dans `terminal.css` : 8 hex et 19 rgba. Dans `terminal.js` : 18 hex. | Changer seulement les variables ne suffit pas : il faut des lots dédiés. |
| Domaine écrit en dur | `api/create-checkout.js` et `api/delete-account.js` (`SITE_URL = https://onertrade.ch`, CORS), la balise canonique, `og:url`, le JSON-LD, `sitemap.xml` et `robots.txt`. | Tout est listé dans la checklist (§4). |
| E-mails Supabase | `signUp` et `resetPasswordForEmail` ne passent pas d'URL de retour. Le lien suit donc le « Site URL » réglé dans Supabase. | Ce réglage se change le jour J, côté Supabase. |
| Données gardées seulement dans le navigateur | L'objectif R mensuel (`monthly_r_goal`), les copies de secours des notes (`monthly_notes_backup:<id>`), les anciennes notes jamais importées (`monthly_notes`), plus quelques réglages d'affichage. | Ces données **restent sur onertrade.ch** si on ne les envoie pas dans le compte avant la bascule (§4, étape 7). |
| Légal | Je n'ai trouvé ni mentions légales, ni CGV, ni politique de confidentialité, ni avertissement « pas un conseil en investissement ». Il n'y a que le volet « widgets tiers ». | À créer avant la bascule (décision §5). |
| Visibilité | Le score macro vient de la Dynamique macro (admin). Le Climat de marché et la Saisonnalité sont réservés à l'admin par défaut. Polymarket et Dukascopy sont réservés à l'admin. Les Actualités viennent de TradingView. | Le globe ne doit montrer aux clients que les taux, les réunions, le COT et les publications (§2). |

---

## 1. Direction artistique — 3 pistes

Les 3 pistes utilisent des polices **libres (licence SIL OFL)**, **hébergées sur notre propre
site** et non chargées depuis Google Fonts. On évite ainsi d'envoyer l'adresse IP des visiteurs
à Google (RGPD) et le site ne dépend pas d'un serveur extérieur. Poids : environ 120 Ko, chargés
une seule fois puis gardés en cache. Le logo de la maquette est un cercle, un méridien et un point
(une « zone »). C'est une forme générique : il faut quand même vérifier la marque (§5).

Contrastes mesurés (WCAG, texte sur le fond et sur les cartes). Toutes les couleurs de texte des
3 pistes atteignent au moins **4,5:1**.

### A · Observatoire — ✅ *choisie le 17.12.2026*
- **Ambiance :** nuit bleue, calme, « tour de contrôle ».
- **Palette :** fond `#0B1220`, cartes `#111A2B`, texte `#E8EEF7`, accent glacier `#5CC8E6`, hausse `#4CC38A`, baisse `#F07A6A`, alerte `#E8B04B`.
- **Polices :** Inter (texte et titres), JetBrains Mono (chiffres).
- **Ton :** factuel et posé. « La BoE se réunit jeudi. » plutôt que « Alerte BoE ! ».
- **Landing :** `[logo karva] Markets · Journal · Pricing [Log in] [Free trial]` → « The 8 major currencies, read in 5 seconds. » + le globe à droite (avec la mention « Sample data ») → 3 bandeaux : Central banks / Positioning / Journal.
- **Vue d'ensemble :** ligne de fraîcheur des données → à gauche le globe des 8 zones, à droite « À retenir aujourd'hui » (3 ou 4 phrases : réunions proches, publications, positionnement le plus marqué) → en dessous, les cartes Banques centrales et COT.

### B · Atlas
- **Ambiance :** papier clair, encre bleu de Prusse, façon « note de recherche ».
- **Palette :** fond `#F5F2EA`, cartes `#FFFFFF`, texte `#1B2333`, accent `#1F4E79`, hausse `#1E7B4F`, baisse `#B23B2E`, alerte `#855A0C`.
- **Polices :** Source Serif 4 (titres), Inter (texte), JetBrains Mono (chiffres).
- **Ton :** explicatif, une phrase par chiffre.
- **Landing :** même structure, avec un titre à empattements et un globe « gravure » sur papier.
- **Vue d'ensemble :** même grille. Les « À retenir » prennent un ton plus explicatif. Très lisible le jour, fatigant la nuit et en séance.

### C · Cuivre
- **Ambiance :** graphite chaud, accent cuivre. Directe et énergique.
- **Palette :** fond `#15171C`, cartes `#1D2027`, texte `#F2F1EE`, accent `#E8915A`, hausse `#5BC58C`, baisse `#EF6F6F`, alerte `#E8C25A`.
- **Polices :** Space Grotesk (titres), Inter, JetBrains Mono.
- **Ton :** direct, en tutoyant. L'orange actuel devient cuivre, donc la transition est douce pour les clients actuels.
- **Landing / Vue d'ensemble :** même grille. Le globe a un liseré cuivre.

**Ma recommandation : A.** Le mode sombre est connu des clients actuels et adapté aux longues
séances. Le globe y ressort bien. Elle se détache franchement de la palette Apple, qui n'était pas
propre à la marque. Tous les contrastes y dépassent 5:1. C reste la piste de repli si vous voulez
garder un lien visible avec l'orange.

---

## 2. Globe interactif

**À quoi il sert :** c'est la porte d'entrée de la Vue d'ensemble. En un coup d'œil, on voit les
8 zones monétaires et **où il se passe quelque chose cette semaine**. Au clic, la zone se centre
et une fiche s'ouvre, avec un lien vers la page détaillée. Le globe n'ajoute **aucune donnée** :
il montre autrement des chiffres qui existent déjà. Un tableau équivalent reste toujours affiché à côté.

| Couche | Source | Qui la voit |
|---|---|---|
| Taux directeur (JPY : « date et lien seulement ») | BIS / banques centrales | clients |
| Prochaine réunion (anneau si moins de 7 jours) | calendriers officiels | clients |
| Positionnement COT en % long | CFTC (domaine public) | clients |
| Dernière publication macro | instituts officiels (déjà visibles dans Macro par pays) | clients |
| Score macro (couleur du point) | Dynamique macro | **admin**, ou tout le monde seulement si `macro_dynamics_public` |
| Climat de marché (bandeau) | indicateur maison, données BCE | **admin**, ou tout le monde seulement si `risk_sentiment_public` |
| Polymarket, Dukascopy, TradingView, Myfxbook, Saisonnalité | — | **jamais sur le globe** |

**Où il apparaît :**
- **Vue d'ensemble** (compte connecté) : c'est la version principale.
- **Landing** (visiteur) : le visiteur n'a accès à aucune donnée (RLS). Je propose une version
  vitrine avec des **données d'exemple clairement marquées « Sample data »**. Une version réelle
  (taux BIS et dates de réunion, BIS citée) demanderait un nouvel endpoint public mis en cache :
  c'est une décision (§5).

**Technique :**
- Rendu en **SVG**, avec une projection « globe » écrite à la main (environ 4 Ko).
  **Pas de WebGL et pas de bibliothèque.** Il marche donc partout, y compris sur un vieux téléphone.
- Les contours des continents viennent de **Natural Earth 1:110m** (domaine public), simplifiés
  (30 à 50 Ko). Ils sont hébergés chez nous et chargés seulement quand le globe s'affiche.
- J'ai écarté l'option WebGL (globe.gl / three.js, licence MIT, plus de 600 Ko) : trop lourde,
  elle vide la batterie sur mobile et demande de toute façon une solution de repli.
- Le code va dans de **nouveaux fichiers** `globe.js` et `globe.css`. `terminal.js` ne reçoit
  qu'un appel d'une ligne dans le rendu de la Vue d'ensemble.

**Solutions de repli et accessibilité :**
- Si le globe plante ou si le JS est bloqué, le tableau des 8 zones s'affiche seul.
- Sur mobile (moins de 760 px), le tableau passe en premier et le globe devient une vignette.
- Avec `prefers-reduced-motion` : pas de rotation ni de pulsation. La rotation s'arrête aussi au
  survol, au focus clavier et quand l'onglet est caché.
- Chaque zone est un bouton (Tab, puis Entrée) avec une étiquette lisible par les lecteurs d'écran.
- En production, on met à jour les positions sans reconstruire le SVG, pour que le focus clavier
  ne se perde pas. La maquette, elle, redessine tout.

**Garde-fou de visibilité :**
- Le globe ne lit que les résumés **déjà filtrés par le serveur** (`cbSummary`, `cotExtremes`,
  `mdSummary().allowed`, accès de `risk.js`). Une donnée réservée à l'admin n'arrive donc jamais
  dans le navigateur d'un client.
- On ajoute dans le code une liste blanche des couches. Le champ des probabilités Polymarket du
  bloc Banques centrales n'est **jamais** lu.
- Test en preview avec une session client simulée : aucune réponse réseau ni aucun élément de la
  page ne doit contenir de score, de climat ou de probabilité.

---

## 3. Refonte des pages : ordre et petits lots

**Ce qu'il faut avant de commencer :** que la session « macro par pays enrichie » soit fusionnée,
et que vous ayez choisi la piste.

**Comment on évite les conflits sur `terminal.js` :**
1. Les lots de DA commencent par des **fichiers nouveaux** (`karva.css`, `globe.js`, `fonts/`)
   et 1 ou 2 lignes d'inclusion dans `index.html`.
2. Le nouveau thème ne s'applique que sous `html.karva`. Il est d'abord activé **pour l'admin
   seul**, puis pour tout le monde. On peut revenir en arrière instantanément.
3. **Une seule session à la fois** travaille sur `terminal.js`. Elle signale qu'elle le prend dans
   le dossier de notes partagé, part du dernier `main`, garde un petit diff, puis fait commit et push vite.
4. On restyle par le CSS (classes existantes) plutôt que par le JS. Les couleurs écrites en dur
   dans `terminal.js` sont reprises dans un lot court, quand personne d'autre n'y touche.

| Lot | Contenu | Fichiers |
|---|---|---|
| L1 | Variables de couleur et polices hébergées chez nous, sous `html.karva`, admin seul | `karva.css`, `fonts/`, 2 lignes dans `index.html` |
| L2 | Couleurs écrites en dur → variables (le CSS de `index.html`, puis `terminal.css`, puis `terminal.js`) | un fichier par sous-lot |
| L3 | Coquille : barre du haut, logo, sélecteur Marchés / Journal, pied de page, favicon | `index.html`, `karva.css` |
| L4 | Vue d'ensemble : « À retenir aujourd'hui » + globe | `globe.js`, `globe.css`, 1 ligne dans `terminal.js` |
| L5 | Banques centrales, Calendrier | CSS d'abord |
| L6 | Positionnement, Saisonnalité, Climat de marché | CSS d'abord |
| L7 | Macro par pays, Dynamique macro (admin) | CSS d'abord |
| L8 | Actualités (admin, TradingView : attribution conservée telle quelle) | CSS |
| L9 | Journal : vue d'ensemble, calendrier, liste, fiche trade, réglages. **Style seulement**, aucune logique de sauvegarde touchée | `index.html` (CSS) |
| L10 | Nouvelle landing (EN), écrans de connexion et de paiement, pages légales | `index.html`, nouvelles pages |
| L11 | Thème Karva pour tout le monde | 1 ligne |

Pour chaque lot :
- preview sur le port 5173 avec des sessions admin et client simulées ;
- captures d'écran, contrôle mobile en 375 px, mesure des contrastes ;
- en prod : vérifier les fichiers servis, que le déploiement Vercel a réussi, et que `api/` sans jeton renvoie 401.

Le **nom « Karva » dans les textes** change le jour de la bascule de domaine, pas avant : sinon
on verrait « Karva » sur onertrade.ch.

---

## 4. Migration onertrade.ch → karvatrade.com

U = à faire par vous (tableaux de bord). C = par le code (un lot approuvé à chaque fois).

### Phase A — préparer (aucun effet visible pour les clients)
1. **U** Valider `karvatrade.com`. Mettre le **renouvellement automatique de onertrade.ch** sur au moins 2 ans.
2. **U** Vercel : ajouter `karvatrade.com` et `www.karvatrade.com` au projet, **sans redirection
   pour l'instant**. Domaine principal : `www.karvatrade.com` (comme aujourd'hui avec www). Vérifier le HTTPS.
3. **U** Adresse de contact sur le nouveau domaine (DNS : MX, SPF, DKIM, DMARC).
   Garder `onertrade@outlook.com` en transfert.
4. **U** Supabase › Auth › Redirect URLs : **ajouter** `https://www.karvatrade.com/**` et
   `https://karvatrade.com/**`. On garde onertrade et on ne touche pas encore au Site URL.
5. **U + C** Stripe : **ajouter un 2e endpoint webhook** `https://www.karvatrade.com/api/stripe-webhook`
   avec les mêmes événements. Côté code, `stripe-webhook.js` accepte les 2 secrets pendant la transition.
   ⚠️ **Stripe ne suit pas les redirections.** Si on redirige le domaine avant de faire ça, les
   abonnements ne se mettent plus à jour.
6. **C** `create-checkout.js` et `delete-account.js` : l'URL de retour et le CORS sont tirés de
   l'origine de la requête, à condition qu'elle soit dans une liste blanche (les 4 domaines). Valeur par défaut : Karva.
7. **C — règle n°1** : « ce qui n'existe que dans le navigateur passe dans le compte ».
   Migration additive (`user_preferences.monthly_r_goal`, `user_preferences.monthly_notes_backup`)
   et envoi à la connexion. On vérifie aussi que l'import des anciennes notes locales se fait bien.
   On mesure trades et octets avant et après. À déployer **2 à 4 semaines avant** la bascule, pour
   que les clients actifs aient le temps de synchroniser.
8. **C** `signUp` et `resetPasswordForEmail` : passer `emailRedirectTo` = l'origine courante.
9. **U** Modèles d'e-mails Supabase (confirmation, mot de passe, changement d'e-mail) et
   expéditeur. Je fournis les textes en FR et en EN.
10. **U** Stripe : nom public, logo, couleur, site, CGV et confidentialité, **libellé sur le relevé
    bancaire**, reçus, URL de retour par défaut du portail client.
11. **U** Prévenir TradingView, Polymarket, Dukascopy et Myfxbook du nouveau nom et du nouveau
    domaine : les demandes de licence ont été faites au nom de OneRtrade et d'onertrade.ch.
12. **C** Pages légales (mentions, confidentialité, CGV) et avertissement « pas un conseil en
    investissement ». J'ai besoin de vos informations sur l'entité qui édite le site.
13. **U** Sauvegarde complète (`scripts/backup-db.sh`) la veille, avec le comptage des trades et des octets.

### Phase B — jour J (heure creuse, pas un jour de réunion Fed ou BCE)
14. **C** Commit de la marque :
    - « OneRtrade » → « Karva » dans les `STRINGS` FR et EN, le `<title>`, les meta, `og:`, le
      JSON-LD, le logo, le pied de page, `package.json` et l'image du logo ;
    - **favicon Karva** (icône d'onglet, aujourd'hui absente : `/favicon.ico` répond 404) — décision du 17.12.2026 : option B, aucun favicon avant la migration ;
    - balise canonique, `og:url`, JSON-LD, `sitemap.xml` et `robots.txt` → `https://www.karvatrade.com/` ;
    - `<html lang="en">` pour le site public.
15. **U** Supabase : Site URL → `https://www.karvatrade.com`.
16. **U** Vercel : `onertrade.ch` et `www.onertrade.ch` → **redirection permanente (301/308)** vers
    `https://www.karvatrade.com`, en conservant le chemin et les paramètres.
17. **U + C** Search Console :
    - **C** : la balise de vérification de karvatrade.com ;
    - **U** : ajouter la propriété, envoyer le sitemap, lancer l'outil « Changement d'adresse ». Faire de même sur Bing.
18. **C** Vérifications :
    - fichiers servis, déploiement Vercel réussi, `api/` sans jeton → 401 ;
    - `curl -I` sur onertrade.ch → 301 vers karvatrade.com, avec le chemin conservé ;
    - **U** : envoyer un « test webhook » au nouvel endpoint depuis Stripe ;
    - comptage des trades et des octets : il doit être identique.

### Phase C — après la bascule
19. **U** À J+30, s'il n'y a eu aucune erreur, désactiver l'ancien endpoint webhook. **C** retire le 2e secret.
20. Garder les redirections **au moins 1 an** (l'idéal : pour toujours) et garder onertrade dans
    les Redirect URLs de Supabase pendant quelques semaines.

### Ce qui peut déconnecter les utilisateurs, et la parade
- **La session de connexion est rangée dans le navigateur, par domaine.** Après la redirection,
  chacun devra **se reconnecter une fois**.
  - Aucun compte, trade ou capture n'est perdu : tout est dans Supabase, lié au compte et non au domaine.
  - Parade : un bandeau d'annonce 2 semaines avant, un e-mail (envoyé par vous) et, sur l'écran de
    connexion, « Karva = OneRtrade, mêmes identifiants ». La réinitialisation du mot de passe fonctionne.
  - Je **refuse** de faire passer la session dans l'URL : le jeton serait exposé.
- **Liens dans des e-mails déjà envoyés** (confirmation, réinitialisation) : la redirection garde
  la fin de lien `#…`, et onertrade reste autorisé chez Supabase, donc ils fonctionnent.
- **Paiement en cours au moment de la bascule** : la page de retour onertrade est redirigée, donc ça va.
- **Préférences d'affichage locales** (année active, mode de la courbe, espace ouvert) : elles
  reviennent à leur valeur par défaut. Ce n'est pas une perte de données. La langue et la devise
  viennent déjà du compte.
- **Cookies** : l'app n'en pose aucun elle-même. Les widgets tiers et Stripe Checkout gèrent les leurs : aucun impact.

---

## 5. Décisions à prendre (par vous)
1. ~~La piste de DA~~ → **A · Observatoire, choisie le 17.12.2026.**
2. Le globe sur la landing : données d'exemple marquées « Sample data » (recommandé pour démarrer)
   ou données réelles publiques (taux BIS et réunions), qui demandent un nouvel endpoint public.
3. Le score macro sur le globe reste **admin seulement** tant que `macro_dynamics_public=false` : à confirmer.
4. Le nom et le logo : vérifier que « Karva » est libre comme marque (IPI suisse, EUIPO), comme
   noms de réseaux sociaux et dans d'autres domaines (`karva.ch` ?).
5. Le domaine principal : `www.karvatrade.com` (recommandé) ou sans www.
6. L'adresse de contact et l'expéditeur des e-mails.
7. Le libellé sur le relevé bancaire Stripe (les clients doivent reconnaître le prélèvement).
8. La date de bascule et l'annonce aux clients.
9. Les informations pour les pages légales (entité, adresse).
10. Combien de temps on garde onertrade.ch (recommandé : au moins 2 ans).

## 6. Risques
- **Webhook Stripe redirigé** : les abonnements ne se mettent plus à jour. Parade : étape 5 **avant** l'étape 16.
- **Reconnexion forcée** : questions des clients. Parade : annonce et message sur l'écran de connexion.
- **Données gardées seulement dans le navigateur** : elles resteraient sur l'ancien domaine. Parade : étape 7, déployée tôt.
- **Conflits sur `terminal.js`** : parade avec les règles du §3 (un seul chantier à la fois, CSS d'abord).
- **Couleurs en dur oubliées** : un mélange d'ancien et de nouveau. Parade : lot L2 et recherche automatique des codes hex restants.
- **SEO** : baisse temporaire du référencement. Parade : redirections 301 conservées, changement d'adresse dans Search Console.
- **Licences demandées sous l'ancien nom** : parade avec l'étape 11.
- **Poids des pages** : `index.html` fait déjà 538 Ko. Budget : `karva.css` ≤ 15 Ko, globe ≤ 8 Ko,
  continents ≤ 50 Ko (chargés seulement à l'affichage), polices ≤ 150 Ko en cache.

## 7. Relecture critique
- **Règle n°1 :** aucune migration destructive. Les seules migrations sont additives (étape 7).
  On compte avant et après la bascule et on fait une sauvegarde la veille.
- **Visibilité et licences :** le globe ne lit que des données déjà autorisées par le serveur.
  Polymarket, Dukascopy, TradingView, Myfxbook et la Saisonnalité n'y sont jamais. La landing
  affiche des données d'exemple marquées comme telles.
- **Libellés trompeurs à corriger :**
  - « Tes trades sont chiffrés… Toi seul y as accès » : le serveur et le compte admin peuvent
    techniquement y accéder. Proposition : « stockés de façon sécurisée, jamais partagés ni revendus ».
  - « Données chiffrées » est ambigu : on lit « chiffrées » au sens des nombres ou au sens du chiffrement.
  - Dans les maquettes, « positionnement extrême » est devenu « le plus marqué ».
  - Ne jamais écrire « temps réel ».
- **Robustesse :** le globe est indépendant des autres cartes. Si une source est cassée, sa couche
  affiche « — » et le reste s'affiche normalement.
- **Accessibilité :** contrastes ≥ 4,5:1, tableau qui remplace le globe, navigation au clavier,
  mouvements réduits, mise en page mobile qui met la liste en premier.
- **Poids :** pas de WebGL, pas de CDN de polices, chargement seulement quand c'est affiché.
