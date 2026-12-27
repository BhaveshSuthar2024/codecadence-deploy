import type { MigrationInterface, QueryRunner } from 'typeorm';
export class SubmissionJudgePersistenceGuards1794663000000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    if (!r.isTransactionActive)
      throw new Error('Judging guards require a migration transaction.');
    await r.query(
      'LOCK TABLE submission_judge_attempts IN ACCESS EXCLUSIVE MODE',
    );
    await r.query(`DO $$ BEGIN
      IF EXISTS(SELECT 1 FROM submission_judge_attempts WHERE provider_submission_reference IS NOT NULL GROUP BY provider_submission_reference HAVING count(*)>1) THEN
        RAISE EXCEPTION 'Existing duplicate provider references prevent judging guards.' USING ERRCODE='23505';
      END IF; END; $$`);
    await r.query(`ALTER TABLE submission_judge_attempts
      ADD COLUMN result_fingerprint varchar(64), ADD COLUMN intent_authorized_at timestamptz,
      ADD CONSTRAINT chk_submission_attempt_result_fingerprint CHECK(result_fingerprint IS NULL OR (result_fingerprint ~ '^[0-9a-f]{64}$' AND state IN ('TERMINAL_CONFIRMED','PERMANENT_FAILURE'))),
      ADD CONSTRAINT chk_submission_attempt_intent_time CHECK(intent_authorized_at IS NULL OR state <> 'PREPARED')`);
    await r.query(
      `CREATE UNIQUE INDEX uq_submission_attempt_provider_reference_domain ON submission_judge_attempts(provider_submission_reference) WHERE provider_submission_reference IS NOT NULL`,
    );
    await r.query(`CREATE FUNCTION guard_submission_attempt_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE transitioned boolean;
      BEGIN
      IF TG_OP='INSERT' THEN
        transitioned := true;
      ELSE
        transitioned := NEW.state IS DISTINCT FROM OLD.state;
        IF NEW.submission_id IS DISTINCT FROM OLD.submission_id OR NEW.ordinal IS DISTINCT FROM OLD.ordinal OR NEW.attempt_number IS DISTINCT FROM OLD.attempt_number THEN RAISE EXCEPTION 'Attempt identity is immutable.' USING ERRCODE='23514'; END IF;
        IF OLD.provider_submission_reference IS NOT NULL AND NEW.provider_submission_reference IS DISTINCT FROM OLD.provider_submission_reference THEN RAISE EXCEPTION 'Provider reference is immutable.' USING ERRCODE='23514'; END IF;
        IF NEW.provider_attempt_id IS DISTINCT FROM OLD.provider_attempt_id THEN RAISE EXCEPTION 'Provider attempt identity is immutable.' USING ERRCODE='23514'; END IF;
        IF OLD.intent_authorized_at IS NOT NULL AND (NEW.intent_authorized_at IS DISTINCT FROM OLD.intent_authorized_at OR NEW.worker_claim_token IS DISTINCT FROM OLD.worker_claim_token OR NEW.worker_claim_version IS DISTINCT FROM OLD.worker_claim_version) THEN RAISE EXCEPTION 'Authorized sender evidence is immutable.' USING ERRCODE='23514'; END IF;
        IF OLD.intent_authorized_at IS NULL AND NEW.intent_authorized_at IS NOT NULL AND NOT(OLD.state='PREPARED' AND NEW.state='POTENTIALLY_ACCEPTED') THEN RAISE EXCEPTION 'Intent timestamp requires fresh authorization.' USING ERRCODE='23514'; END IF;
        IF OLD.result_fingerprint IS NOT NULL AND NEW.result_fingerprint IS DISTINCT FROM OLD.result_fingerprint THEN RAISE EXCEPTION 'Result fingerprint is immutable.' USING ERRCODE='23514'; END IF;
        IF OLD.result_fingerprint IS NULL AND OLD.state IN ('TERMINAL_CONFIRMED','PERMANENT_FAILURE') AND NEW.result_fingerprint IS NOT NULL THEN RAISE EXCEPTION 'Historical results cannot be backfilled.' USING ERRCODE='23514'; END IF;
      END IF;
      IF transitioned THEN
        IF NEW.state IN ('POTENTIALLY_ACCEPTED','AMBIGUOUS','REFERENCE_PERSISTED','TERMINAL_CONFIRMED') AND NEW.intent_authorized_at IS NULL THEN RAISE EXCEPTION 'Authorized attempt requires intent time.' USING ERRCODE='23514'; END IF;
        IF NEW.state='PERMANENT_FAILURE' AND NEW.failure_code IS DISTINCT FROM 'NOT_SENT_RETRY_RETIRED' AND NEW.result_fingerprint IS NULL THEN RAISE EXCEPTION 'System result requires fingerprint.' USING ERRCODE='23514'; END IF;
        IF NEW.state='PERMANENT_FAILURE' AND NEW.failure_code='NOT_SENT_RETRY_RETIRED' THEN
          IF TG_OP='INSERT' THEN
            RAISE EXCEPTION 'Retirement requires confirmed non-transmission.' USING ERRCODE='23514';
          ELSIF OLD.state<>'NOT_SENT' OR OLD.failure_code IS DISTINCT FROM 'TRANSPORT_CONFIRMED_NOT_SENT' THEN
            RAISE EXCEPTION 'Retirement requires confirmed non-transmission.' USING ERRCODE='23514';
          END IF;
        END IF;
        IF NEW.state='TERMINAL_CONFIRMED' AND NEW.result_fingerprint IS NULL THEN RAISE EXCEPTION 'Terminal result requires fingerprint.' USING ERRCODE='23514'; END IF;
      END IF;
      RETURN NEW; END; $$`);
    await r.query(
      'CREATE TRIGGER trg_submission_attempt_evidence BEFORE INSERT OR UPDATE ON submission_judge_attempts FOR EACH ROW EXECUTE FUNCTION guard_submission_attempt_evidence()',
    );
  }
  async down(r: QueryRunner): Promise<void> {
    if (!r.isTransactionActive)
      throw new Error('Judging guard rollback requires a transaction.');
    await r.query(
      'LOCK TABLE submission_judge_attempts IN ACCESS EXCLUSIVE MODE',
    );
    await r.query(
      `DO $$ BEGIN IF EXISTS(SELECT 1 FROM submission_judge_attempts WHERE result_fingerprint IS NOT NULL OR intent_authorized_at IS NOT NULL) THEN RAISE EXCEPTION 'Judging evidence prevents rollback.' USING ERRCODE='23514'; END IF; END; $$`,
    );
    await r.query(
      'DROP TRIGGER trg_submission_attempt_evidence ON submission_judge_attempts',
    );
    await r.query('DROP FUNCTION guard_submission_attempt_evidence()');
    await r.query('DROP INDEX uq_submission_attempt_provider_reference_domain');
    await r.query(
      'ALTER TABLE submission_judge_attempts DROP CONSTRAINT chk_submission_attempt_result_fingerprint, DROP CONSTRAINT chk_submission_attempt_intent_time, DROP COLUMN result_fingerprint, DROP COLUMN intent_authorized_at',
    );
  }
}
