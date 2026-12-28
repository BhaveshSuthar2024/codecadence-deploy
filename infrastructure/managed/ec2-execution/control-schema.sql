-- Explicit owner-only setup after the existing Neon identity preflight.
-- No application startup DDL, existing-role changes, admission opening or quotas.
-- psql -X -v ON_ERROR_STOP=1; supply expected_database_oid privately in the environment.
BEGIN;
SET LOCAL lock_timeout='3000';
SET LOCAL statement_timeout='10000';
\getenv expected_database_oid NEON_EXPECTED_DATABASE_OID
\getenv expected_database NEON_EXPECTED_DATABASE
\getenv expected_role NEON_EXPECTED_ROLE
SELECT (SELECT oid::text FROM pg_database WHERE datname=current_database())=:'expected_database_oid'
 AND current_database()=:'expected_database' AND current_user=:'expected_role'
 AND current_setting('server_version_num')::int BETWEEN 160000 AND 169999 AS target_ok \gset
\if :target_ok
\else
  \quit 1
\endif

CREATE ROLE cc_receipt_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT cc_receipt_owner TO CURRENT_USER;
CREATE SCHEMA cc_verification AUTHORIZATION cc_receipt_owner;
SET LOCAL ROLE cc_receipt_owner;
REVOKE ALL ON SCHEMA cc_verification FROM PUBLIC;
RESET ROLE;
GRANT SELECT (id,name,timestamp) ON public.migrations TO cc_receipt_owner;
GRANT USAGE ON SCHEMA public TO cc_receipt_owner;
SET LOCAL ROLE cc_receipt_owner;
CREATE FUNCTION cc_verification.migration_receipts()
 RETURNS TABLE(name text,"timestamp" bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
 AS $$ SELECT m.name::text,m.timestamp::bigint FROM public.migrations m ORDER BY m.timestamp,m.id $$;
REVOKE ALL ON FUNCTION cc_verification.migration_receipts() FROM PUBLIC;
GRANT USAGE ON SCHEMA cc_verification TO cc_app;
GRANT EXECUTE ON FUNCTION cc_verification.migration_receipts() TO cc_app;
RESET ROLE;

CREATE ROLE cc_control_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT cc_control_owner TO CURRENT_USER;
CREATE SCHEMA cc_execution_control AUTHORIZATION cc_control_owner;
SET LOCAL ROLE cc_control_owner;
REVOKE ALL ON SCHEMA cc_execution_control FROM PUBLIC;
CREATE TABLE cc_execution_control.epochs (
 epoch uuid PRIMARY KEY, scope_sha256 text NOT NULL CHECK(scope_sha256 ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'CLOSED' CHECK(state IN ('CLOSED','OPEN')),
 closure_version bigint NOT NULL DEFAULT 0 CHECK(closure_version>=0),
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE cc_execution_control.flights (
 id uuid PRIMARY KEY, epoch uuid NOT NULL REFERENCES cc_execution_control.epochs(epoch) ON DELETE RESTRICT,
 token_hash bytea NOT NULL CHECK(octet_length(token_hash)=32),
 action text NOT NULL CHECK(action IN ('RUN','SUBMIT')),
 state text NOT NULL DEFAULT 'ACTIVE' CHECK(state IN ('ACTIVE','SETTLED','UNCERTAIN')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
 CHECK((state='ACTIVE' AND finished_at IS NULL) OR (state<>'ACTIVE' AND finished_at IS NOT NULL))
);
CREATE INDEX idx_cc_control_unsettled ON cc_execution_control.flights(epoch) WHERE state<>'SETTLED';
CREATE FUNCTION cc_execution_control.enter(p_epoch uuid,p_scope text,p_id uuid,p_token uuid,p_action text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e cc_execution_control.epochs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM cc_execution_control.epochs WHERE epoch=p_epoch FOR UPDATE;
 IF e.scope_sha256 IS DISTINCT FROM p_scope OR e.state<>'OPEN' THEN RAISE EXCEPTION 'ADMISSION_CLOSED'; END IF;
 INSERT INTO cc_execution_control.flights(id,epoch,token_hash,action)
 VALUES(p_id,p_epoch,sha256(convert_to(p_token::text,'UTF8')),p_action);
END $$;
CREATE FUNCTION cc_execution_control.finish(p_epoch uuid,p_id uuid,p_token uuid,p_uncertain boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_uncertain IS NULL THEN RAISE EXCEPTION 'ADMISSION_FINISH_FENCED'; END IF;
 UPDATE cc_execution_control.flights SET state=CASE WHEN p_uncertain THEN 'UNCERTAIN' ELSE 'SETTLED' END,finished_at=clock_timestamp()
 WHERE id=p_id AND epoch=p_epoch AND state='ACTIVE' AND token_hash=sha256(convert_to(p_token::text,'UTF8'));
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMISSION_FINISH_FENCED'; END IF;
END $$;
CREATE FUNCTION cc_execution_control.close(p_epoch uuid,p_scope text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e cc_execution_control.epochs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM cc_execution_control.epochs WHERE epoch=p_epoch FOR UPDATE;
 IF e.scope_sha256 IS DISTINCT FROM p_scope THEN RAISE EXCEPTION 'CONTROL_IDENTITY_MISMATCH'; END IF;
 IF e.state<>'CLOSED' THEN
   UPDATE cc_execution_control.epochs SET state='CLOSED',closure_version=closure_version+1,closed_at=clock_timestamp() WHERE epoch=p_epoch RETURNING * INTO e;
 END IF;
 RETURN e.closure_version;
END $$;
CREATE FUNCTION cc_execution_control.observe(p_epoch uuid,p_scope text)
 RETURNS TABLE(state text,closure_version bigint,unsettled bigint)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cc_execution_control.epochs e WHERE e.epoch=p_epoch AND e.scope_sha256=p_scope) THEN RAISE EXCEPTION 'CONTROL_IDENTITY_MISMATCH'; END IF;
 RETURN QUERY SELECT e.state,e.closure_version,(SELECT count(*) FROM cc_execution_control.flights f WHERE f.state<>'SETTLED')
 FROM cc_execution_control.epochs e WHERE e.epoch=p_epoch;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cc_execution_control FROM PUBLIC;
GRANT USAGE ON SCHEMA cc_execution_control TO cc_app;
GRANT EXECUTE ON FUNCTION cc_execution_control.enter(uuid,text,uuid,uuid,text),cc_execution_control.finish(uuid,uuid,uuid,boolean),cc_execution_control.close(uuid,text),cc_execution_control.observe(uuid,text) TO cc_app;
RESET ROLE;
-- No OPEN/DELETE/expiry/repair function is granted. A crash or ambiguous outcome
-- remains unsettled; an authenticated closure cannot declare it settled.
-- Epoch creation/cutover is explicit owner work, not part of this setup.
COMMIT;
