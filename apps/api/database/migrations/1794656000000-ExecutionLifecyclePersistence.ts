import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutionLifecyclePersistence1794656000000 implements MigrationInterface {
  name = 'ExecutionLifecyclePersistence1794656000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "execution_enqueue_attempts" (
        "enqueue_attempt_id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "owner_user_id" uuid NOT NULL,
        "rate_limit_action" varchar(64) NOT NULL,
        "reservation_token" varchar(128) NOT NULL,
        "enqueue_owner_token" varchar(128) NOT NULL,
        "idempotency_key_id" uuid,
        "idempotency_key" varchar(255),
        "idempotency_generation" bigint,
        "state" varchar(16) NOT NULL DEFAULT 'OPEN',
        "closed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_execution_enqueue_attempts" PRIMARY KEY ("enqueue_attempt_id"),
        CONSTRAINT "UQ_execution_attempt_base_identity" UNIQUE ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token"),
        CONSTRAINT "UQ_execution_attempt_identity" UNIQUE ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation"),
        CONSTRAINT "chk_execution_attempt_state" CHECK ("state" IN ('OPEN', 'CLOSED')),
        CONSTRAINT "chk_execution_attempt_closed_at" CHECK (("state" = 'OPEN' AND "closed_at" IS NULL) OR ("state" = 'CLOSED' AND "closed_at" IS NOT NULL)),
        CONSTRAINT "chk_execution_attempt_idempotency_identity" CHECK (
          ("idempotency_key_id" IS NULL AND "idempotency_key" IS NULL AND "idempotency_generation" IS NULL)
          OR
          ("idempotency_key_id" IS NOT NULL AND "idempotency_key" IS NOT NULL AND "idempotency_generation" IS NOT NULL)
        )
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "execution_idempotency_keys" (
        "idempotency_key_id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "owner_user_id" uuid NOT NULL,
        "idempotency_key" varchar(255) NOT NULL,
        "current_generation" bigint,
        "current_generation_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_execution_idempotency_keys" PRIMARY KEY ("idempotency_key_id"),
        CONSTRAINT "UQ_execution_idempotency_owner_key" UNIQUE ("owner_user_id", "idempotency_key"),
        CONSTRAINT "UQ_execution_idempotency_key_identity" UNIQUE ("idempotency_key_id", "owner_user_id", "idempotency_key"),
        CONSTRAINT "chk_execution_idempotency_current_generation_identity" CHECK (("current_generation" IS NULL AND "current_generation_id" IS NULL) OR ("current_generation" IS NOT NULL AND "current_generation_id" IS NOT NULL))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "execution_idempotency_generations" (
        "idempotency_generation_id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "idempotency_key_id" uuid NOT NULL,
        "owner_user_id" uuid NOT NULL,
        "idempotency_key" varchar(255) NOT NULL,
        "idempotency_generation" bigint NOT NULL,
        "enqueue_attempt_id" uuid NOT NULL,
        "rate_limit_action" varchar(64) NOT NULL,
        "reservation_token" varchar(128) NOT NULL,
        "enqueue_owner_token" varchar(128) NOT NULL,
        "request_fingerprint" varchar(64) NOT NULL,
        "state" varchar(16) NOT NULL,
        "rejection_retry_after_at" timestamptz,
        "terminal_at" timestamptz,
        "retention_expires_at" timestamptz,
        "finalization_reason" varchar(40),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_execution_idempotency_generations" PRIMARY KEY ("idempotency_generation_id"),
        CONSTRAINT "UQ_execution_generation_identity" UNIQUE ("idempotency_generation_id", "idempotency_key_id", "owner_user_id", "idempotency_key", "idempotency_generation"),
        CONSTRAINT "UQ_execution_generation_attempt_identity" UNIQUE ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation"),
        CONSTRAINT "UQ_execution_generation_lifecycle_identity" UNIQUE ("idempotency_generation_id", "idempotency_key_id", "owner_user_id", "idempotency_key", "idempotency_generation", "enqueue_attempt_id", "reservation_token", "enqueue_owner_token", "rate_limit_action"),
        CONSTRAINT "UQ_execution_generation_number" UNIQUE ("idempotency_key_id", "idempotency_generation"),
        CONSTRAINT "chk_execution_generation_state" CHECK ("state" IN ('RESERVING', 'REJECTED', 'ACTIVE', 'TERMINAL', 'ABANDONED')),
        CONSTRAINT "chk_execution_generation_rejection" CHECK (("state" = 'REJECTED' AND "rejection_retry_after_at" IS NOT NULL) OR "state" <> 'REJECTED'),
        CONSTRAINT "chk_execution_generation_retention" CHECK (("state" IN ('TERMINAL', 'ABANDONED') AND "terminal_at" IS NOT NULL AND "retention_expires_at" IS NOT NULL AND "finalization_reason" IS NOT NULL) OR ("state" NOT IN ('TERMINAL', 'ABANDONED') AND "terminal_at" IS NULL AND "retention_expires_at" IS NULL AND "finalization_reason" IS NULL))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "execution_lifecycles" (
        "execution_id" uuid NOT NULL,
        "owner_user_id" uuid NOT NULL,
        "rate_limit_action" varchar(64) NOT NULL,
        "reservation_token" varchar(128) NOT NULL,
        "enqueue_attempt_id" uuid NOT NULL,
        "enqueue_owner_token" varchar(128) NOT NULL,
        "idempotency_key_id" uuid,
        "idempotency_key" varchar(255),
        "idempotency_generation" bigint,
        "idempotency_generation_id" uuid,
        "lifecycle_generation" bigint NOT NULL DEFAULT 1,
        "state" varchar(24) NOT NULL,
        "provider_phase" varchar(24) NOT NULL DEFAULT 'NOT_SUBMITTED',
        "worker_claim_version" bigint NOT NULL DEFAULT 0,
        "worker_claim_token" varchar(128),
        "provider_submission_reference" varchar(128),
        "submission_attempt_id" varchar(128),
        "submission_owner_claim_version" bigint,
        "submission_started_at" timestamptz,
        "result_status" varchar(32),
        "stdout" text,
        "stderr" text,
        "compilation_output" text,
        "execution_time_ms" integer,
        "memory_kb" integer,
        "failure_message" text,
        "retention_expires_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_execution_lifecycles" PRIMARY KEY ("execution_id"),
        CONSTRAINT "UQ_execution_lifecycle_base_identity" UNIQUE ("execution_id", "enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token"),
        CONSTRAINT "UQ_execution_lifecycle_attempt_identity" UNIQUE ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation"),
        CONSTRAINT "chk_execution_lifecycle_state" CHECK ("state" IN ('PENDING_ENQUEUE', 'ENQUEUED', 'CLAIMED', 'TERMINAL_PENDING', 'RECLAIMING', 'RELEASED')),
        CONSTRAINT "chk_execution_lifecycle_provider_phase" CHECK ("provider_phase" IN ('NOT_SUBMITTED', 'SUBMITTING', 'SUBMITTED', 'OUTCOME_UNKNOWN', 'TERMINAL_CONFIRMED')),
        CONSTRAINT "chk_execution_lifecycle_key_identity" CHECK (
          ("idempotency_key_id" IS NULL AND "idempotency_key" IS NULL AND "idempotency_generation" IS NULL AND "idempotency_generation_id" IS NULL)
          OR
          ("idempotency_key_id" IS NOT NULL AND "idempotency_key" IS NOT NULL AND "idempotency_generation" IS NOT NULL AND "idempotency_generation_id" IS NOT NULL)
        ),
        CONSTRAINT "chk_execution_lifecycle_worker_claim_identity" CHECK (("worker_claim_version" = 0 AND "worker_claim_token" IS NULL) OR ("worker_claim_version" > 0 AND "worker_claim_token" IS NOT NULL)),
        CONSTRAINT "chk_execution_lifecycle_retention" CHECK (("state" = 'RELEASED' AND "retention_expires_at" IS NOT NULL) OR ("state" <> 'RELEASED' AND "retention_expires_at" IS NULL)),
        CONSTRAINT "chk_execution_lifecycle_output_bounds" CHECK (("stdout" IS NULL OR length("stdout") <= 1048576) AND ("stderr" IS NULL OR length("stderr") <= 262144) AND ("compilation_output" IS NULL OR length("compilation_output") <= 262144) AND ("failure_message" IS NULL OR length("failure_message") <= 4096))
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "idx_execution_attempts_state" ON "execution_enqueue_attempts" ("state")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_execution_generations_retention" ON "execution_idempotency_generations" ("retention_expires_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_execution_lifecycles_owner_created" ON "execution_lifecycles" ("owner_user_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_execution_lifecycles_retention" ON "execution_lifecycles" ("retention_expires_at")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_execution_lifecycle_generation" ON "execution_lifecycles" ("idempotency_generation_id") WHERE "idempotency_generation_id" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "execution_enqueue_attempts" ADD CONSTRAINT "FK_execution_attempt_user" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_keys" ADD CONSTRAINT "FK_execution_key_user" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_generations" ADD CONSTRAINT "FK_execution_generation_key" FOREIGN KEY ("idempotency_key_id", "owner_user_id", "idempotency_key") REFERENCES "execution_idempotency_keys"("idempotency_key_id", "owner_user_id", "idempotency_key") ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_generations" ADD CONSTRAINT "FK_execution_generation_attempt" FOREIGN KEY ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation") REFERENCES "execution_enqueue_attempts"("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" ADD CONSTRAINT "FK_execution_lifecycle_user" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" ADD CONSTRAINT "FK_execution_lifecycle_attempt_base" FOREIGN KEY ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token") REFERENCES "execution_enqueue_attempts"("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" ADD CONSTRAINT "FK_execution_lifecycle_attempt" FOREIGN KEY ("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation") REFERENCES "execution_enqueue_attempts"("enqueue_attempt_id", "owner_user_id", "rate_limit_action", "reservation_token", "enqueue_owner_token", "idempotency_key_id", "idempotency_key", "idempotency_generation") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" ADD CONSTRAINT "FK_execution_lifecycle_generation" FOREIGN KEY ("idempotency_generation_id", "idempotency_key_id", "owner_user_id", "idempotency_key", "idempotency_generation", "enqueue_attempt_id", "reservation_token", "enqueue_owner_token", "rate_limit_action") REFERENCES "execution_idempotency_generations"("idempotency_generation_id", "idempotency_key_id", "owner_user_id", "idempotency_key", "idempotency_generation", "enqueue_attempt_id", "reservation_token", "enqueue_owner_token", "rate_limit_action") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_keys" ADD CONSTRAINT "FK_execution_key_current_generation" FOREIGN KEY ("current_generation_id", "idempotency_key_id", "owner_user_id", "idempotency_key", "current_generation") REFERENCES "execution_idempotency_generations"("idempotency_generation_id", "idempotency_key_id", "owner_user_id", "idempotency_key", "idempotency_generation") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_keys" DROP CONSTRAINT "FK_execution_key_current_generation"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" DROP CONSTRAINT "FK_execution_lifecycle_generation"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" DROP CONSTRAINT "FK_execution_lifecycle_attempt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" DROP CONSTRAINT "FK_execution_lifecycle_attempt_base"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_lifecycles" DROP CONSTRAINT "FK_execution_lifecycle_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_generations" DROP CONSTRAINT "FK_execution_generation_attempt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_generations" DROP CONSTRAINT "FK_execution_generation_key"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_idempotency_keys" DROP CONSTRAINT "FK_execution_key_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_enqueue_attempts" DROP CONSTRAINT "FK_execution_attempt_user"`,
    );
    await queryRunner.query(`DROP INDEX "uq_execution_lifecycle_generation"`);
    await queryRunner.query(`DROP TABLE "execution_lifecycles"`);
    await queryRunner.query(`DROP TABLE "execution_idempotency_generations"`);
    await queryRunner.query(`DROP TABLE "execution_idempotency_keys"`);
    await queryRunner.query(`DROP TABLE "execution_enqueue_attempts"`);
  }
}
