#!/bin/sh
# Rulează o singură dată, la inițializarea unui volum gol.
# Creează rolul aplicației, supus RLS. Migrațiile rulează ca „postgres” și acordă drepturile pe tabele.
set -eu

if [ -z "${DC_APP_PASSWORD:-}" ]; then
  echo "DC_APP_PASSWORD lipsește" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 -v app_password="$DC_APP_PASSWORD" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE dc_app WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'app_password';
GRANT USAGE ON SCHEMA public TO dc_app;
SQL
