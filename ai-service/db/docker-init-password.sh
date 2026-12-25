#!/bin/sh
# Runs once, when the localdb volume is first created: gives the API's login role its password.
[ -n "$RS_API_PASSWORD" ] || { echo "set RS_API_PASSWORD in .env before the first start" >&2; exit 1; }
psql -v ON_ERROR_STOP=1 -v pw="$RS_API_PASSWORD" -U postgres -d "$POSTGRES_DB" <<'SQL'
alter role rs_api password :'pw';
SQL
