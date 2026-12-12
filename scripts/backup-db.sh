#!/usr/bin/env bash
# =============================================================================
# OneRtrade — Sauvegarde complète de la base Supabase (schéma + données)
# =============================================================================
# Usage :
#   export SUPABASE_DB_URL='postgresql://postgres.xxxx:MOT_DE_PASSE@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'
#   ./scripts/backup-db.sh
#
# - La connection string est lue UNIQUEMENT depuis la variable d'environnement
#   SUPABASE_DB_URL (jamais écrite en dur ici).
# - Le fichier est écrit dans backups/onertrade-AAAA-MM-JJ_HHhMMmSS.dump
#   (format « custom » de pg_dump, compressé, restaurable avec pg_restore).
# - backups/, *.sql et *.dump sont dans .gitignore : ces fichiers contiennent
#   les données des clients et ne doivent JAMAIS être poussés sur GitHub.
# - Ce script ne fait QUE LIRE la base : il ne modifie ni ne supprime rien.
# =============================================================================
set -euo pipefail

# Les fichiers créés ne sont lisibles que par toi (données clients).
umask 077

# --- 1. Vérifications --------------------------------------------------------
if ! command -v pg_dump >/dev/null 2>&1 || ! command -v psql >/dev/null 2>&1; then
  cat >&2 <<'EOF'
❌ pg_dump / psql introuvables.

Sur Mac, installe les outils clients PostgreSQL avec Homebrew :

    brew install libpq
    echo 'export PATH="$(brew --prefix libpq)/bin:$PATH"' >> ~/.zshrc
    source ~/.zshrc

(libpq est « keg-only » : il faut l'ajouter au PATH comme ci-dessus.)
Puis vérifie avec :  pg_dump --version
EOF
  exit 1
fi

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  cat >&2 <<'EOF'
❌ La variable d'environnement SUPABASE_DB_URL n'est pas définie.

Récupère la connection string dans Supabase :
  Dashboard → bouton « Connect » → onglet « Connection string » → « Session pooler »
  (ou « Direct connection »), puis remplace [YOUR-PASSWORD] par le mot de passe
  de la base. Ensuite, dans le terminal :

    export SUPABASE_DB_URL='postgresql://postgres.xxxx:MOT_DE_PASSE@....pooler.supabase.com:5432/postgres'
    ./scripts/backup-db.sh

⚠️ Ne la mets jamais dans un fichier versionné.
EOF
  exit 1
fi

# --- 2. Préparation ----------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="$REPO_ROOT/backups"
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date +%Y-%m-%d_%Hh%Mm%S)"
OUT_FILE="$BACKUP_DIR/onertrade-$TIMESTAMP.dump"

# Avertissement si la version de pg_dump est plus ancienne que le serveur
# (pg_dump refuse de sauvegarder un serveur plus récent que lui).
CLIENT_MAJOR="$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
if ! SERVER_MAJOR="$(psql "$SUPABASE_DB_URL" -X -A -t -v ON_ERROR_STOP=1 \
  -c "SHOW server_version_num;" | tr -d '[:space:]')" || [ -z "$SERVER_MAJOR" ]; then
  echo "❌ Connexion à la base impossible : vérifie SUPABASE_DB_URL (mot de passe," >&2
  echo "   hôte, port) et ta connexion internet." >&2
  exit 1
fi
SERVER_MAJOR="$((SERVER_MAJOR / 10000))"
echo "ℹ️  pg_dump v$CLIENT_MAJOR — serveur Supabase PostgreSQL v$SERVER_MAJOR"
if [ "$CLIENT_MAJOR" -lt "$SERVER_MAJOR" ]; then
  echo "❌ Ton pg_dump (v$CLIENT_MAJOR) est plus ancien que le serveur (v$SERVER_MAJOR)." >&2
  echo "   Mets-le à jour :  brew upgrade libpq" >&2
  exit 1
fi

# --- 3. Sauvegarde -----------------------------------------------------------
echo "⏳ Sauvegarde en cours → $OUT_FILE"
# -Fc : format custom compressé (restauration sélective possible avec pg_restore)
# Sans --schema : TOUS les schémas (public = trades/user_preferences/subscriptions,
# auth = comptes utilisateurs, storage, …), schéma + données, toutes colonnes
# (y compris trades.screenshots).
if ! pg_dump "$SUPABASE_DB_URL" \
      --format=custom \
      --compress=9 \
      --no-password \
      --verbose \
      --file="$OUT_FILE" 2> "$OUT_FILE.log"; then
  echo "❌ pg_dump a échoué. Dernières lignes du journal :" >&2
  tail -n 20 "$OUT_FILE.log" >&2
  rm -f "$OUT_FILE"
  exit 1
fi
rm -f "$OUT_FILE.log"

# --- 4. Vérification ---------------------------------------------------------
TRADE_COUNT="$(psql "$SUPABASE_DB_URL" -X -A -t -v ON_ERROR_STOP=1 \
  -c "SELECT count(*) FROM public.trades;" | tr -d '[:space:]')"
TRADES_WITH_SCREENSHOTS="$(psql "$SUPABASE_DB_URL" -X -A -t \
  -c "SELECT count(*) FROM public.trades WHERE screenshots IS NOT NULL;" 2>/dev/null | tr -d '[:space:]' || true)"
USER_COUNT="$(psql "$SUPABASE_DB_URL" -X -A -t \
  -c "SELECT count(*) FROM auth.users;" 2>/dev/null | tr -d '[:space:]' || true)"

FILE_SIZE_HUMAN="$(du -h "$OUT_FILE" | cut -f1)"
FILE_SIZE_BYTES="$(wc -c < "$OUT_FILE" | tr -d '[:space:]')"

# Vérifie que la table trades et ses données sont bien présentes dans le dump
if pg_restore --list "$OUT_FILE" | grep -q "TABLE DATA public trades "; then
  DUMP_CHECK="✅ données de public.trades présentes dans le fichier"
else
  DUMP_CHECK="⚠️  données de public.trades NON trouvées dans le fichier — vérifie !"
fi

echo ""
echo "================= Sauvegarde terminée ================="
echo "📁 Fichier         : $OUT_FILE"
echo "📦 Taille          : $FILE_SIZE_HUMAN ($FILE_SIZE_BYTES octets)"
echo "📊 Trades en base  : $TRADE_COUNT"
[ -n "$TRADES_WITH_SCREENSHOTS" ] && echo "🖼️  dont avec screenshots : $TRADES_WITH_SCREENSHOTS"
[ -n "$USER_COUNT" ] && echo "👤 Comptes (auth)  : $USER_COUNT"
echo "🔎 Contrôle        : $DUMP_CHECK"
echo "======================================================="
echo "⚠️  Ce fichier contient les données des clients : ne le partage pas et"
echo "    garde une copie hors du dossier synchronisé (disque externe chiffré…)."
