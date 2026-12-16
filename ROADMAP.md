# Vision

Terminal macro FX en français (Karva, karvatrade.com, actuellement onertrade.ch) + journal de trading.
Clients : traders retail.
Priorité : données fiables, lisibles en 5 secondes, en français d'abord.

# Décisions prises

- **Licences :**
  - TradingView : demande envoyée.
  - Polymarket : admin only, demande envoyée.
  - Dukascopy : widget admin only, demande envoyée.
  - Myfxbook : refus commercial → lien externe seulement, demande de licence payante en cours.
  - **Aucune donnée sous licence non accordée ne doit être visible par un client.**
- **Dynamique macro :** admin only (`macro_dynamics_public=false`) tant que je ne l'ouvre pas.
- **Pas de trades de banques** (données inexistantes publiquement).
- **Le sentiment retail n'entre jamais dans le score macro.**
- **Simplicité :** % long/short, flèches, phrases ; chiffres bruts dans des volets « Détails ».

# Feuille de route

1. **Clarté :** COT en % (fait), Dynamique macro lisible (en cours), fil d'actu (widget TradingView).
2. **Données :** saisonnalité (taux BCE), sentiment du risque (indicateur maison, données libres), macro par pays enrichie, BoC calendrier 403, RBA/BoJ sources officielles, sparklines 2 ans.
3. **Karva :** DA + globe interactif + refonte des pages, migration domaine.

# Comment on travaille

- Tu présentes un plan court, j'approuve, tu codes, tu testes en preview (sessions simulées), tu pousses.
- Avant chaque plan, relis-toi en critique : règle n°1 (données), visibilité/licences, libellés qui pourraient induire en erreur, robustesse (une source cassée ne bloque pas les autres).
- Ne me fais pas tester en prod, sauf sécurité/licences (et demande d'abord).
- Explique simplement, en français, sans jargon.
