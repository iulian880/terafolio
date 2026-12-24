#!/bin/sh
# Rulează o singură dată, la inițializarea unui volum gol.
# Creează rolul aplicației, supus RLS. Migrațiile rulează ca „postgres” și acordă drepturile pe tabele.
set -eu

if [ -z "${TERAFOLIO_APP_PASSWORD:-}" ]; then
  echo "TERAFOLIO_APP_PASSWORD lipsește" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 -v app_password="$TERAFOLIO_APP_PASSWORD" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE terafolio_app WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'app_password';
GRANT USAGE ON SCHEMA public TO terafolio_app;
SQL
