-- Run only after identity/receipt preflight, with psql -X -v ON_ERROR_STOP=1.
-- Fresh runtime role only: existing roles fail safely; never reset an existing login.
BEGIN;
SET LOCAL statement_timeout = '30000';
SET LOCAL lock_timeout = '3000';
\getenv expected_database NEON_EXPECTED_DATABASE
\getenv expected_role NEON_EXPECTED_ROLE
\getenv expected_oid NEON_EXPECTED_DATABASE_OID
\getenv expected_count NEON_EXPECTED_MIGRATION_COUNT
SELECT current_database() = :'expected_database'
   AND current_user = :'expected_role'
   AND (SELECT oid::text FROM pg_database WHERE datname=current_database()) = :'expected_oid'
   AND current_setting('server_version_num')::int BETWEEN 160000 AND 169999
   AND NOT pg_is_in_recovery() AS identity_ok \gset
\if :identity_ok
\else
  \quit 1
\endif
SELECT pg_advisory_xact_lock(416021,1);
SELECT count(*) = :'expected_count'::int AS receipts_ok FROM public.migrations \gset
\if :receipts_ok
\else
  \quit 1
\endif
CREATE ROLE cc_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO cc_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cc_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cc_app;
REVOKE ALL ON TABLE public.migrations FROM cc_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cc_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cc_app;
SELECT format('GRANT CONNECT ON DATABASE %I TO cc_app', current_database()) \gexec
-- Interactive no-echo prompt; psql encrypts the password before ALTER ROLE.
SET LOCAL password_encryption = 'scram-sha-256';
\password cc_app
ALTER ROLE cc_app LOGIN;
COMMIT;
