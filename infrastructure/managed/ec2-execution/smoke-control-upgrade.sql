-- Explicit owner-only forward upgrade of control schema V1. Never startup DDL.
-- Run only after the existing identity preflight, with execution CLOSED/drained.
-- Fail the operator process on any SQL error, including a target mismatch.
\set ON_ERROR_STOP on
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
  DO $$ BEGIN RAISE EXCEPTION 'SMOKE_UPGRADE_TARGET_MISMATCH'; END $$;
\endif
SET LOCAL ROLE cc_control_owner;
-- Serialize the closed/drained precondition with every existing control writer.
LOCK TABLE cc_execution_control.epochs, cc_execution_control.flights IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cc_execution_control.epochs WHERE state<>'CLOSED')
 OR EXISTS(SELECT 1 FROM cc_execution_control.flights WHERE state<>'SETTLED')
 THEN RAISE EXCEPTION 'SMOKE_UPGRADE_REQUIRES_CLOSED_DRAINED'; END IF;
END $$;
CREATE TABLE cc_execution_control.smoke_authorizations (
 epoch uuid PRIMARY KEY REFERENCES cc_execution_control.epochs(epoch),
 policy_sha256 text NOT NULL CHECK(policy_sha256 ~ '^[a-f0-9]{64}$'),
 user_id uuid NOT NULL,
 launch_id text NOT NULL,
 run_launch uuid NOT NULL,
 submit_launch uuid NOT NULL,
 activation_id uuid NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE TABLE cc_execution_control.smoke_commands (
 epoch uuid NOT NULL REFERENCES cc_execution_control.epochs(epoch),
 nonce uuid NOT NULL, PRIMARY KEY(epoch,nonce)
);
CREATE TABLE cc_execution_control.smoke_slots (
 epoch uuid NOT NULL REFERENCES cc_execution_control.epochs(epoch),
 action text NOT NULL CHECK(action IN ('RUN','SUBMIT')),
 flight_id uuid REFERENCES cc_execution_control.flights(id),
 key_sha256 bytea CHECK(octet_length(key_sha256)=32),
 work_id uuid,
 activation_id uuid,
 PRIMARY KEY(epoch,action),
 CHECK((flight_id IS NULL)=(key_sha256 IS NULL)),
 CHECK(work_id IS NULL OR flight_id IS NOT NULL),
 CHECK((flight_id IS NULL)=(activation_id IS NULL)),
 FOREIGN KEY(epoch,activation_id) REFERENCES cc_execution_control.smoke_commands(epoch,nonce),
 UNIQUE(work_id)
);
CREATE FUNCTION cc_execution_control.smoke_activate(
 p_epoch uuid,p_scope text,p_policy text,p_user uuid,p_launch text,
 p_nonce uuid,p_expires timestamptz,p_closure bigint,p_run_launch uuid,p_submit_launch uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e cc_execution_control.epochs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM cc_execution_control.epochs WHERE epoch=p_epoch FOR UPDATE;
 IF e.scope_sha256 IS DISTINCT FROM p_scope OR e.state<>'CLOSED'
 OR e.closure_version IS DISTINCT FROM p_closure OR p_user IS NULL
 OR p_launch IS NULL OR length(p_launch)<1 OR p_policy !~ '^[a-f0-9]{64}$'
 OR p_run_launch IS NULL OR p_submit_launch IS NULL
 OR p_expires IS NULL OR p_expires<=clock_timestamp()
 OR p_expires>clock_timestamp()+interval '20 seconds'
 OR EXISTS(SELECT 1 FROM cc_execution_control.epochs WHERE state='OPEN')
 OR EXISTS(SELECT 1 FROM cc_execution_control.flights WHERE state<>'SETTLED')
 THEN RAISE EXCEPTION 'SMOKE_ACTIVATION_REJECTED'; END IF;
 -- Immutable identity and durable spent slots survive close, reactivation and restart.
 IF EXISTS(SELECT 1 FROM cc_execution_control.smoke_authorizations
 WHERE epoch=p_epoch AND (policy_sha256 IS DISTINCT FROM p_policy OR user_id IS DISTINCT FROM p_user
 OR run_launch IS DISTINCT FROM p_run_launch OR submit_launch IS DISTINCT FROM p_submit_launch))
 THEN RAISE EXCEPTION 'SMOKE_SCOPE_IMMUTABLE'; END IF;
 INSERT INTO cc_execution_control.smoke_commands VALUES(p_epoch,p_nonce);
 INSERT INTO cc_execution_control.smoke_authorizations
 VALUES(p_epoch,p_policy,p_user,p_launch,p_run_launch,p_submit_launch,p_nonce,p_expires)
 ON CONFLICT(epoch) DO UPDATE SET launch_id=EXCLUDED.launch_id,
 activation_id=EXCLUDED.activation_id,expires_at=EXCLUDED.expires_at;
 INSERT INTO cc_execution_control.smoke_slots(epoch,action)
 VALUES(p_epoch,'RUN'),(p_epoch,'SUBMIT') ON CONFLICT DO NOTHING;
 UPDATE cc_execution_control.epochs SET state='OPEN' WHERE epoch=p_epoch;
END $$;
-- Bind an exact work ID while the authenticated admission flight is live. Workers
-- independently check the immutable binding; expiry/closure do not abandon work.
CREATE FUNCTION cc_execution_control.smoke_work(
 p_epoch uuid,p_scope text,p_action text,p_work uuid,p_user uuid,p_key text,
 p_flight uuid,p_token uuid,p_worker_launch uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s cc_execution_control.smoke_slots%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cc_execution_control.epochs WHERE epoch=p_epoch AND scope_sha256=p_scope)
 THEN RAISE EXCEPTION 'CONTROL_IDENTITY_MISMATCH'; END IF;
 -- Preserve existing ordinary protected recovery; V1 has no smoke authority.
 IF NOT EXISTS(SELECT 1 FROM cc_execution_control.smoke_authorizations WHERE epoch=p_epoch)
 THEN RETURN p_flight IS NULL AND p_token IS NULL; END IF;
 IF p_work IS NULL OR p_user IS NULL OR p_key IS NULL OR p_action NOT IN ('RUN','SUBMIT')
 OR NOT EXISTS(SELECT 1 FROM cc_execution_control.smoke_authorizations WHERE epoch=p_epoch AND user_id=p_user)
 THEN RETURN false; END IF;
 IF p_flight IS NULL AND p_token IS NULL AND NOT EXISTS(
   SELECT 1 FROM cc_execution_control.smoke_authorizations WHERE epoch=p_epoch
   AND CASE WHEN p_action='RUN' THEN run_launch ELSE submit_launch END=p_worker_launch)
 THEN RETURN false; END IF;
 SELECT * INTO s FROM cc_execution_control.smoke_slots
 WHERE epoch=p_epoch AND action=p_action FOR UPDATE;
 IF NOT FOUND OR s.flight_id IS NULL OR s.key_sha256 IS DISTINCT FROM sha256(convert_to(p_key,'UTF8'))
 THEN RETURN false; END IF;
 IF p_flight IS NOT NULL OR p_token IS NOT NULL THEN
   IF s.flight_id IS DISTINCT FROM p_flight OR NOT EXISTS(
     SELECT 1 FROM cc_execution_control.flights WHERE id=p_flight AND epoch=p_epoch
     AND action=p_action AND state='ACTIVE' AND token_hash=sha256(convert_to(p_token::text,'UTF8')))
   THEN RETURN false; END IF;
   IF s.work_id IS NULL THEN
     UPDATE cc_execution_control.smoke_slots SET work_id=p_work WHERE epoch=p_epoch AND action=p_action;
     RETURN true;
   END IF;
 END IF;
 RETURN s.work_id IS NOT DISTINCT FROM p_work;
END $$;
CREATE FUNCTION cc_execution_control.smoke_enter(
 p_epoch uuid,p_scope text,p_id uuid,p_token uuid,p_action text,
 p_user uuid,p_launch text,p_activation uuid,p_key text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e cc_execution_control.epochs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM cc_execution_control.epochs WHERE epoch=p_epoch FOR UPDATE;
 IF e.scope_sha256 IS DISTINCT FROM p_scope OR e.state<>'OPEN'
 OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9._~-]{1,128}$'
 OR NOT EXISTS(SELECT 1 FROM cc_execution_control.smoke_authorizations a
 WHERE a.epoch=p_epoch AND a.user_id=p_user AND a.launch_id=p_launch
 AND a.activation_id=p_activation AND a.expires_at>clock_timestamp())
 OR EXISTS(SELECT 1 FROM cc_execution_control.flights WHERE state='UNCERTAIN')
 THEN RAISE EXCEPTION 'SMOKE_ADMISSION_CLOSED'; END IF;
 IF EXISTS(SELECT 1 FROM cc_execution_control.smoke_slots s
 JOIN cc_execution_control.flights f ON f.id=s.flight_id
 WHERE s.epoch=p_epoch AND s.action=p_action AND f.state='ACTIVE'
 AND s.key_sha256=sha256(convert_to(p_key,'UTF8')))
 THEN RAISE EXCEPTION 'SMOKE_REQUEST_IN_PROGRESS'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cc_execution_control.smoke_slots
 WHERE epoch=p_epoch AND action=p_action AND flight_id IS NULL)
 THEN RAISE EXCEPTION 'SMOKE_BUDGET_EXHAUSTED'; END IF;
 INSERT INTO cc_execution_control.flights(id,epoch,token_hash,action)
 VALUES(p_id,p_epoch,sha256(convert_to(p_token::text,'UTF8')),p_action);
 UPDATE cc_execution_control.smoke_slots SET flight_id=p_id,
 key_sha256=sha256(convert_to(p_key,'UTF8')),activation_id=p_activation WHERE epoch=p_epoch AND action=p_action;
END $$;
CREATE OR REPLACE FUNCTION cc_execution_control.finish(p_epoch uuid,p_id uuid,p_token uuid,p_uncertain boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_uncertain IS NULL THEN RAISE EXCEPTION 'ADMISSION_FINISH_FENCED'; END IF;
 UPDATE cc_execution_control.flights SET state=CASE WHEN p_uncertain THEN 'UNCERTAIN' ELSE 'SETTLED' END,finished_at=clock_timestamp()
 WHERE id=p_id AND epoch=p_epoch AND state='ACTIVE' AND token_hash=sha256(convert_to(p_token::text,'UTF8'));
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMISSION_FINISH_FENCED'; END IF;
 IF p_uncertain AND EXISTS(SELECT 1 FROM cc_execution_control.smoke_authorizations WHERE epoch=p_epoch) THEN
   PERFORM cc_execution_control.close(p_epoch,e.scope_sha256) FROM cc_execution_control.epochs e WHERE e.epoch=p_epoch;
 END IF;
END $$;
CREATE FUNCTION cc_execution_control.smoke_status(p_epoch uuid,p_scope text)
 RETURNS TABLE(action text,spent boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cc_execution_control.epochs WHERE epoch=p_epoch AND scope_sha256=p_scope)
 THEN RAISE EXCEPTION 'CONTROL_IDENTITY_MISMATCH'; END IF;
 RETURN QUERY SELECT s.action,s.flight_id IS NOT NULL FROM cc_execution_control.smoke_slots s
 WHERE s.epoch=p_epoch ORDER BY s.action;
END $$;
-- Legacy enter cannot bypass account/budget checks on a smoke epoch.
CREATE OR REPLACE FUNCTION cc_execution_control.enter(p_epoch uuid,p_scope text,p_id uuid,p_token uuid,p_action text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e cc_execution_control.epochs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT e FROM cc_execution_control.epochs WHERE epoch=p_epoch FOR UPDATE;
 IF e.scope_sha256 IS DISTINCT FROM p_scope OR e.state<>'OPEN'
 OR EXISTS(SELECT 1 FROM cc_execution_control.smoke_authorizations WHERE epoch=p_epoch)
 THEN RAISE EXCEPTION 'ADMISSION_CLOSED'; END IF;
 INSERT INTO cc_execution_control.flights(id,epoch,token_hash,action)
 VALUES(p_id,p_epoch,sha256(convert_to(p_token::text,'UTF8')),p_action);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cc_execution_control FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cc_execution_control.smoke_activate(uuid,text,text,uuid,text,uuid,timestamptz,bigint,uuid,uuid),
 cc_execution_control.smoke_enter(uuid,text,uuid,uuid,text,uuid,text,uuid,text),
 cc_execution_control.smoke_work(uuid,text,text,uuid,uuid,text,uuid,uuid,uuid),
 cc_execution_control.smoke_status(uuid,text) TO cc_app;
RESET ROLE;
COMMIT;
