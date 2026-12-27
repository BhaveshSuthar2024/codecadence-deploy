import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SubmissionSchemaFoundation1794661000000 implements MigrationInterface {
  name = 'SubmissionSchemaFoundation1794661000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE submissions
        ADD COLUMN judging_schema_version smallint NOT NULL DEFAULT 0,
        ADD COLUMN cpu_time_limit_ms_snapshot integer,
        ADD COLUMN wall_time_limit_ms_snapshot integer,
        ADD COLUMN memory_limit_mb_snapshot integer,
        ADD COLUMN provider_language_id_snapshot integer,
        ADD COLUMN output_comparison_snapshot varchar(30),
        ADD COLUMN judge_mode_snapshot varchar(30),
        ADD COLUMN snapshot_size_bytes integer,
        ADD COLUMN worker_claim_token uuid,
        ADD COLUMN worker_claim_version bigint NOT NULL DEFAULT 0,
        ADD COLUMN lease_expires_at timestamptz,
        ADD COLUMN current_test_ordinal integer,
        ADD COLUMN processing_deadline_at timestamptz,
        ADD COLUMN idempotency_key uuid,
        ADD COLUMN request_fingerprint varchar(64)
    `);

    await queryRunner.query(`
      ALTER TABLE submissions
        ALTER COLUMN judging_schema_version SET DEFAULT 1
    `);

    await queryRunner.query(`
      ALTER TABLE submissions
        DROP CONSTRAINT chk_submissions_verdict,
        ADD CONSTRAINT chk_submissions_verdict CHECK (
          verdict IS NULL OR verdict IN (
            'ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED',
            'MEMORY_LIMIT_EXCEEDED', 'OUTPUT_LIMIT_EXCEEDED',
            'RUNTIME_ERROR', 'COMPILE_ERROR', 'INTERNAL_ERROR',
            'INFRASTRUCTURE_ERROR'
          )
        ),
        ADD CONSTRAINT chk_submissions_judging_schema_version CHECK (
          judging_schema_version IN (0, 1)
        ),
        ADD CONSTRAINT chk_submissions_worker_claim_version CHECK (
          worker_claim_version >= 0
        ),
        ADD CONSTRAINT chk_submissions_v1_counts CHECK (
          judging_schema_version = 0 OR (
            total_test_count IS NOT NULL
            AND passed_test_count IS NOT NULL
            AND total_test_count > 0
            AND passed_test_count BETWEEN 0 AND total_test_count
          )
        ),
        ADD CONSTRAINT chk_submissions_v1_accepted_counts CHECK (
          judging_schema_version = 0
          OR verdict <> 'ACCEPTED'
          OR (
            total_test_count > 0
            AND passed_test_count = total_test_count
          )
        ),
        ADD CONSTRAINT chk_submissions_v1_snapshots CHECK (
          judging_schema_version = 0 OR (
            cpu_time_limit_ms_snapshot IS NOT NULL
            AND wall_time_limit_ms_snapshot IS NOT NULL
            AND memory_limit_mb_snapshot IS NOT NULL
            AND provider_language_id_snapshot IS NOT NULL
            AND output_comparison_snapshot IS NOT NULL
            AND judge_mode_snapshot IS NOT NULL
            AND snapshot_size_bytes IS NOT NULL
            AND cpu_time_limit_ms_snapshot > 0
            AND wall_time_limit_ms_snapshot >= cpu_time_limit_ms_snapshot
            AND memory_limit_mb_snapshot > 0
            AND provider_language_id_snapshot > 0
            AND output_comparison_snapshot IN ('EXACT', 'TRIM_WHITESPACE')
            AND judge_mode_snapshot = 'STDIO'
            AND snapshot_size_bytes >= 0
          )
        ),
        ADD CONSTRAINT chk_submissions_claim_consistency CHECK (
          judging_schema_version = 0 OR (
            (status = 'QUEUED'
              AND worker_claim_token IS NULL
              AND lease_expires_at IS NULL)
            OR
            (status = 'RUNNING'
              AND worker_claim_token IS NOT NULL
              AND lease_expires_at IS NOT NULL
              AND worker_claim_version > 0)
            OR
            (status = 'COMPLETED'
              AND worker_claim_token IS NULL
              AND lease_expires_at IS NULL)
          )
        ),
        ADD CONSTRAINT chk_submissions_v1_terminal_timestamps CHECK (
          judging_schema_version = 0 OR (
            (status = 'COMPLETED'
              AND verdict IS NOT NULL
              AND judged_at IS NOT NULL)
            OR
            (status IN ('QUEUED', 'RUNNING')
              AND verdict IS NULL
              AND judged_at IS NULL)
          )
        ),
        ADD CONSTRAINT chk_submissions_v1_current_test CHECK (
          judging_schema_version = 0
          OR current_test_ordinal IS NULL
          OR (
            current_test_ordinal >= 0
            AND current_test_ordinal < total_test_count
          )
        ),
        ADD CONSTRAINT chk_submissions_v1_deadline CHECK (
          judging_schema_version = 0
          OR (
            processing_deadline_at IS NOT NULL
            AND processing_deadline_at > created_at
          )
        ),
        ADD CONSTRAINT chk_submissions_v1_idempotency CHECK (
          judging_schema_version = 0
          OR (
            idempotency_key IS NOT NULL
            AND request_fingerprint IS NOT NULL
            AND request_fingerprint ~ '^[0-9a-f]{64}$'
          )
        ),
        ADD CONSTRAINT chk_submissions_idempotency_pair CHECK (
          (idempotency_key IS NULL) = (request_fingerprint IS NULL)
        ),
        ADD CONSTRAINT chk_submissions_v1_snapshot_size CHECK (
          judging_schema_version = 0
          OR snapshot_size_bytes IS NOT NULL
        )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_submissions_user_idempotency
      ON submissions (user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL
    `);

    await queryRunner.query(`
      ALTER TABLE submission_test_results
        ADD COLUMN snapshot_size_bytes integer GENERATED ALWAYS AS (
          octet_length("input_snapshot") + octet_length("expected_output_snapshot")
        ) STORED,
        DROP CONSTRAINT chk_submission_test_results_verdict,
        ADD CONSTRAINT chk_submission_test_results_verdict CHECK (
          verdict IN (
            'ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED',
            'MEMORY_LIMIT_EXCEEDED', 'OUTPUT_LIMIT_EXCEEDED',
            'RUNTIME_ERROR', 'COMPILE_ERROR', 'INTERNAL_ERROR',
            'INFRASTRUCTURE_ERROR', 'NOT_RUN'
          )
        ),
        ADD CONSTRAINT chk_submission_test_results_snapshot_size CHECK (
          snapshot_size_bytes >= 0
        ),
        ADD CONSTRAINT chk_submission_test_results_not_run CHECK (
          verdict <> 'NOT_RUN'
          OR (actual_output IS NULL AND runtime_ms IS NULL AND memory_kb IS NULL)
        ) NOT VALID,
        ADD CONSTRAINT chk_submission_test_results_accepted_output CHECK (
          verdict <> 'ACCEPTED' OR actual_output IS NOT NULL
        ) NOT VALID
    `);

    await queryRunner.query(`
      CREATE TABLE submission_judge_attempts (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        submission_id uuid NOT NULL,
        ordinal integer NOT NULL,
        attempt_number smallint NOT NULL,
        state varchar(32) NOT NULL,
        provider_submission_reference varchar(128),
        provider_attempt_id uuid NOT NULL,
        worker_claim_token uuid NOT NULL,
        worker_claim_version bigint NOT NULL,
        started_at timestamptz NOT NULL,
        submitted_at timestamptz,
        completed_at timestamptz,
        last_heartbeat_at timestamptz NOT NULL,
        failure_code varchar(80),
        failure_message text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_submission_judge_attempts PRIMARY KEY (id),
        CONSTRAINT chk_submission_judge_attempts_ordinal CHECK (ordinal >= 0),
        CONSTRAINT chk_submission_judge_attempts_number CHECK (attempt_number > 0),
        CONSTRAINT chk_submission_judge_attempts_claim_version CHECK (worker_claim_version > 0),
        CONSTRAINT chk_submission_judge_attempts_state CHECK (
          state IN (
            'PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED',
            'REFERENCE_PERSISTED', 'TERMINAL_CONFIRMED',
            'AMBIGUOUS', 'PERMANENT_FAILURE'
          )
        ),
        CONSTRAINT chk_submission_judge_attempts_reference CHECK (
          (state IN ('PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED')
            AND provider_submission_reference IS NULL)
          OR
          (state IN ('REFERENCE_PERSISTED', 'TERMINAL_CONFIRMED')
            AND provider_submission_reference IS NOT NULL)
          OR state IN ('AMBIGUOUS', 'PERMANENT_FAILURE')
        ),
        CONSTRAINT chk_submission_judge_attempts_completed_at CHECK (
          (state = 'TERMINAL_CONFIRMED') = (completed_at IS NOT NULL)
        ),
        CONSTRAINT chk_submission_judge_attempts_submitted_at CHECK (
          (state IN ('REFERENCE_PERSISTED', 'TERMINAL_CONFIRMED')
            AND submitted_at IS NOT NULL)
          OR
          (state IN ('PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED')
            AND submitted_at IS NULL)
          OR state IN ('AMBIGUOUS', 'PERMANENT_FAILURE')
        ),
        CONSTRAINT fk_submission_judge_attempts_test_result
          FOREIGN KEY (submission_id, ordinal)
          REFERENCES submission_test_results (submission_id, ordinal)
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_submission_schema_version_transition()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF NEW.judging_schema_version IS NULL
           OR NEW.judging_schema_version NOT IN (0, 1) THEN
          RAISE EXCEPTION
            'Submission schema version must be 0 for legacy rows or 1 for new rows.'
            USING ERRCODE = '23514';
        END IF;

        IF TG_OP = 'INSERT' AND NEW.judging_schema_version <> 1 THEN
          RAISE EXCEPTION
            'New submissions must use schema version 1.'
            USING ERRCODE = '23514';
        END IF;

        IF TG_OP = 'UPDATE'
           AND OLD.judging_schema_version = 1
           AND NEW.judging_schema_version = 0 THEN
          RAISE EXCEPTION
            'Submission schema version cannot be downgraded from 1 to 0.'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_submissions_prevent_schema_version_transition
      BEFORE INSERT OR UPDATE OF judging_schema_version ON submissions
      FOR EACH ROW
      EXECUTE FUNCTION prevent_submission_schema_version_transition()
    `);

    await queryRunner.query(`
      CREATE INDEX idx_submission_judge_attempts_submission_ordinal
      ON submission_judge_attempts (submission_id, ordinal, attempt_number)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_submission_judge_attempt_identity
      ON submission_judge_attempts (submission_id, ordinal, attempt_number)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_submission_judge_attempts_recovery
      ON submission_judge_attempts (last_heartbeat_at)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_submission_judge_attempts_provider_reference
      ON submission_judge_attempts (submission_id, ordinal, provider_submission_reference)
      WHERE provider_submission_reference IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_submission_judge_attempts_active
      ON submission_judge_attempts (submission_id, ordinal)
      WHERE state IN (
        'PREPARED', 'NOT_SENT', 'POTENTIALLY_ACCEPTED',
        'REFERENCE_PERSISTED', 'AMBIGUOUS'
      )
    `);

    await queryRunner.query(`
      CREATE TABLE submission_dispatch_outbox (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        submission_id uuid NOT NULL,
        job_id uuid NOT NULL,
        state varchar(32) NOT NULL,
        claim_token uuid,
        claim_version bigint NOT NULL DEFAULT 0,
        lease_expires_at timestamptz,
        dispatch_attempts integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        dispatched_at timestamptz,
        abandoned_at timestamptz,
        last_error_code varchar(80),
        last_error_message text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_submission_dispatch_outbox PRIMARY KEY (id),
        CONSTRAINT fk_submission_dispatch_outbox_submission
          FOREIGN KEY (submission_id) REFERENCES submissions (id) ON DELETE CASCADE,
        CONSTRAINT chk_submission_dispatch_outbox_state CHECK (
          state IN ('PENDING', 'CLAIMED', 'DISPATCHED', 'RETRY_WAIT', 'ABANDONED')
        ),
        CONSTRAINT chk_submission_dispatch_outbox_job_identity CHECK (
          job_id = submission_id
        ),
        CONSTRAINT chk_submission_dispatch_outbox_claim CHECK (
          (state = 'CLAIMED'
            AND claim_token IS NOT NULL
            AND lease_expires_at IS NOT NULL
            AND claim_version > 0)
          OR
          (state <> 'CLAIMED'
            AND claim_token IS NULL
            AND lease_expires_at IS NULL)
        ),
        CONSTRAINT chk_submission_dispatch_outbox_attempts CHECK (dispatch_attempts >= 0),
        CONSTRAINT chk_submission_dispatch_outbox_terminal_timestamps CHECK (
          (state = 'DISPATCHED') = (dispatched_at IS NOT NULL)
          AND (state = 'ABANDONED') = (abandoned_at IS NOT NULL)
        )
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_submission_dispatch_outbox_submission
      ON submission_dispatch_outbox (submission_id)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_submission_dispatch_outbox_job
      ON submission_dispatch_outbox (job_id)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_submission_dispatch_outbox_pending
      ON submission_dispatch_outbox (next_attempt_at, created_at)
      WHERE state IN ('PENDING', 'RETRY_WAIT')
    `);
    await queryRunner.query(`
      CREATE INDEX idx_submission_dispatch_outbox_expired
      ON submission_dispatch_outbox (lease_expires_at)
      WHERE state = 'CLAIMED' AND lease_expires_at IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count: versionedSubmissions }] = await queryRunner.query(`
      SELECT COUNT(*)::text AS count
      FROM submissions
      WHERE judging_schema_version = 1
         OR idempotency_key IS NOT NULL
         OR request_fingerprint IS NOT NULL
    `);
    const [{ count: outputLimitResults }] = await queryRunner.query(`
      SELECT COUNT(*)::text AS count
      FROM submission_test_results
      WHERE verdict = 'OUTPUT_LIMIT_EXCEEDED'
    `);
    const [{ count: attempts }] = await queryRunner.query(
      'SELECT COUNT(*)::text AS count FROM submission_judge_attempts',
    );
    const [{ count: outboxRows }] = await queryRunner.query(
      'SELECT COUNT(*)::text AS count FROM submission_dispatch_outbox',
    );
    if (
      versionedSubmissions !== '0' ||
      outputLimitResults !== '0' ||
      attempts !== '0' ||
      outboxRows !== '0'
    ) {
      throw new Error(
        'Submission schema rollback is unsafe while Stage 3.1 data exists.',
      );
    }

    await queryRunner.query(
      'DROP TRIGGER trg_submissions_prevent_schema_version_transition ON submissions',
    );
    await queryRunner.query(
      'DROP FUNCTION prevent_submission_schema_version_transition()',
    );

    await queryRunner.query(
      'DROP INDEX idx_submission_dispatch_outbox_expired',
    );
    await queryRunner.query(
      'DROP INDEX idx_submission_dispatch_outbox_pending',
    );
    await queryRunner.query('DROP INDEX uq_submission_dispatch_outbox_job');
    await queryRunner.query(
      'DROP INDEX uq_submission_dispatch_outbox_submission',
    );
    await queryRunner.query('DROP TABLE submission_dispatch_outbox');

    await queryRunner.query('DROP INDEX uq_submission_judge_attempts_active');
    await queryRunner.query('DROP INDEX uq_submission_judge_attempt_identity');
    await queryRunner.query(
      'DROP INDEX uq_submission_judge_attempts_provider_reference',
    );
    await queryRunner.query(
      'DROP INDEX idx_submission_judge_attempts_recovery',
    );
    await queryRunner.query(
      'DROP INDEX idx_submission_judge_attempts_submission_ordinal',
    );
    await queryRunner.query('DROP TABLE submission_judge_attempts');

    await queryRunner.query(`
      ALTER TABLE submission_test_results
        DROP CONSTRAINT chk_submission_test_results_accepted_output,
        DROP CONSTRAINT chk_submission_test_results_not_run,
        DROP CONSTRAINT chk_submission_test_results_snapshot_size,
        DROP CONSTRAINT chk_submission_test_results_verdict,
        DROP COLUMN snapshot_size_bytes,
        ADD CONSTRAINT chk_submission_test_results_verdict CHECK (
          verdict IN (
            'ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED',
            'MEMORY_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILE_ERROR',
            'INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR', 'NOT_RUN'
          )
        )
    `);

    await queryRunner.query('DROP INDEX uq_submissions_user_idempotency');
    await queryRunner.query(`
      ALTER TABLE submissions
        DROP CONSTRAINT chk_submissions_idempotency_pair,
        DROP CONSTRAINT chk_submissions_v1_idempotency,
        DROP CONSTRAINT chk_submissions_v1_deadline,
        DROP CONSTRAINT chk_submissions_v1_accepted_counts,
        DROP CONSTRAINT chk_submissions_v1_snapshot_size,
        DROP CONSTRAINT chk_submissions_v1_current_test,
        DROP CONSTRAINT chk_submissions_v1_terminal_timestamps,
        DROP CONSTRAINT chk_submissions_claim_consistency,
        DROP CONSTRAINT chk_submissions_v1_snapshots,
        DROP CONSTRAINT chk_submissions_v1_counts,
        DROP CONSTRAINT chk_submissions_worker_claim_version,
        DROP CONSTRAINT chk_submissions_judging_schema_version,
        DROP CONSTRAINT chk_submissions_verdict,
        DROP COLUMN request_fingerprint,
        DROP COLUMN idempotency_key,
        DROP COLUMN processing_deadline_at,
        DROP COLUMN current_test_ordinal,
        DROP COLUMN lease_expires_at,
        DROP COLUMN worker_claim_version,
        DROP COLUMN worker_claim_token,
        DROP COLUMN snapshot_size_bytes,
        DROP COLUMN judge_mode_snapshot,
        DROP COLUMN output_comparison_snapshot,
        DROP COLUMN provider_language_id_snapshot,
        DROP COLUMN memory_limit_mb_snapshot,
        DROP COLUMN wall_time_limit_ms_snapshot,
        DROP COLUMN cpu_time_limit_ms_snapshot,
        DROP COLUMN judging_schema_version,
        ADD CONSTRAINT chk_submissions_verdict CHECK (
          verdict IS NULL OR verdict IN (
            'ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED',
            'MEMORY_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILE_ERROR',
            'INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR'
          )
        )
    `);
  }
}
