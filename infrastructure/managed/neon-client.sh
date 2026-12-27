#!/bin/sh
# Mounted into the PostgreSQL client image; no shell-command strings or secret argv.
set -eu
test "$DB_HOST" = "$NEON_EXPECTED_HOST"
test "$DB_NAME" = "$NEON_EXPECTED_DATABASE"
test "$DB_USERNAME" = "$NEON_EXPECTED_ROLE"
test "$DB_TLS_MODE" = VERIFY_FULL
case "$DB_HOST" in *-pooler.*) exit 1 ;; *.neon.tech) ;; *) exit 1 ;; esac
export PGHOST="$DB_HOST" PGPORT="$DB_PORT" PGDATABASE="$DB_NAME"
export PGUSER="$DB_USERNAME" PGPASSWORD="$DB_PASSWORD"
export PGSSLMODE=verify-full PGSSLROOTCERT=system
case "${1:-}" in
  dump) exec pg_dump -Fc -f /backups/backup.dump ;;
  grants) exec psql -X -v ON_ERROR_STOP=1 -f /ops/neon-grants.sql ;;
  *) echo 'Unsupported Neon client operation.' >&2; exit 1 ;;
esac
