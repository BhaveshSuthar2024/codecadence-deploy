import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialAuthSchema1793706065838 implements MigrationInterface {
  name = 'InitialAuthSchema1793706065838';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Required PostgreSQL extensions
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "citext"`);

    // Profiles
    await queryRunner.query(
      `CREATE TABLE "profiles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "username" citext,
        "display_name" character varying(100),
        "avatar_url" text,
        "bio" character varying(300),
        "timezone" character varying(100) NOT NULL DEFAULT 'Asia/Kolkata',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_d1ea35db5be7c08520d70dc03f8" UNIQUE ("username"),
        CONSTRAINT "REL_9e432b7df0d182f8d292902d1a" UNIQUE ("user_id"),
        CONSTRAINT "PK_8e520eb4da7dc01d0e190447c8e" PRIMARY KEY ("id")
      )`,
    );

    // Password credentials
    await queryRunner.query(
      `CREATE TABLE "password_credentials" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "password_hash" character varying(255) NOT NULL,
        "password_changed_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "REL_9b6358b8110bfd9267608e85e0" UNIQUE ("user_id"),
        CONSTRAINT "PK_c7302926c19b0b92389e3d3b27a" PRIMARY KEY ("id")
      )`,
    );

    // External authentication identities
    await queryRunner.query(
      `CREATE TABLE "auth_identities" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "provider" character varying(30) NOT NULL,
        "provider_user_id" character varying(255) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_auth_identity_user_provider" UNIQUE ("user_id", "provider"),
        CONSTRAINT "uq_auth_identity_provider_user" UNIQUE ("provider", "provider_user_id"),
        CONSTRAINT "PK_63a29aebcddd09448dbeee4666b" PRIMARY KEY ("id")
      )`,
    );

    // Sessions
    await queryRunner.query(
      `CREATE TABLE "sessions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE,
        "last_seen_at" TIMESTAMP WITH TIME ZONE,
        "user_agent" text,
        "ip_address" character varying(45),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_3238ef96f18b355b671619111bc" PRIMARY KEY ("id")
      )`,
    );

    await queryRunner.query(
      `CREATE INDEX "idx_sessions_expires_at" ON "sessions" ("expires_at")`,
    );

    await queryRunner.query(
      `CREATE INDEX "idx_sessions_user_id" ON "sessions" ("user_id")`,
    );

    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_sessions_token_hash" ON "sessions" ("token_hash")`,
    );

    // Authentication tokens
    await queryRunner.query(
      `CREATE TABLE "auth_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "type" character varying(30) NOT NULL,
        "email" citext,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "consumed_at" TIMESTAMP WITH TIME ZONE,
        "invalidated_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_41e9ddfbb32da18c4e85e45c2fd" PRIMARY KEY ("id")
      )`,
    );

    // Only one active verification or password-reset token per user and type
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_active_single_auth_token"
      ON "auth_tokens" ("user_id", "type")
      WHERE "consumed_at" IS NULL
        AND "invalidated_at" IS NULL
        AND "type" IN ('EMAIL_VERIFICATION', 'PASSWORD_RESET')
    `);

    await queryRunner.query(
      `CREATE INDEX "idx_auth_tokens_expires_at" ON "auth_tokens" ("expires_at")`,
    );

    await queryRunner.query(
      `CREATE INDEX "idx_auth_tokens_user_id" ON "auth_tokens" ("user_id")`,
    );

    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_auth_tokens_token_hash" ON "auth_tokens" ("token_hash")`,
    );

    // Authentication audit events
    await queryRunner.query(
      `CREATE TABLE "auth_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid,
        "event_type" character varying(40) NOT NULL,
        "ip_address" character varying(45),
        "user_agent" text,
        "metadata" jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ab929cc6084ffb3fd795bd983c0" PRIMARY KEY ("id")
      )`,
    );

    await queryRunner.query(
      `CREATE INDEX "idx_auth_events_user_created" ON "auth_events" ("user_id", "created_at")`,
    );

    // Users
    await queryRunner.query(
      `CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "email" citext NOT NULL,
        "email_verified_at" TIMESTAMP WITH TIME ZONE,
        "status" character varying(20) NOT NULL DEFAULT 'ACTIVE',
        "terms_accepted_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "terms_version" character varying(30) NOT NULL,
        "privacy_accepted_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "privacy_version" character varying(30) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"),
        CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id")
      )`,
    );

    // Foreign keys
    await queryRunner.query(
      `ALTER TABLE "profiles"
       ADD CONSTRAINT "FK_9e432b7df0d182f8d292902d1a2"
       FOREIGN KEY ("user_id") REFERENCES "users"("id")
       ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "password_credentials"
       ADD CONSTRAINT "FK_9b6358b8110bfd9267608e85e0d"
       FOREIGN KEY ("user_id") REFERENCES "users"("id")
       ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "auth_identities"
       ADD CONSTRAINT "FK_c06a980d83c42611d27a294e55c"
       FOREIGN KEY ("user_id") REFERENCES "users"("id")
       ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "sessions"
       ADD CONSTRAINT "FK_085d540d9f418cfbdc7bd55bb19"
       FOREIGN KEY ("user_id") REFERENCES "users"("id")
       ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "auth_tokens"
       ADD CONSTRAINT "FK_9691367d446cd8b18f462c191b3"
       FOREIGN KEY ("user_id") REFERENCES "users"("id")
       ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "auth_events"
       ADD CONSTRAINT "FK_d27703f0a3d79ba424741807cb4"
       FOREIGN KEY ("user_id") REFERENCES "users"("id")
       ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove foreign keys
    await queryRunner.query(
      `ALTER TABLE "auth_events" DROP CONSTRAINT "FK_d27703f0a3d79ba424741807cb4"`,
    );

    await queryRunner.query(
      `ALTER TABLE "auth_tokens" DROP CONSTRAINT "FK_9691367d446cd8b18f462c191b3"`,
    );

    await queryRunner.query(
      `ALTER TABLE "sessions" DROP CONSTRAINT "FK_085d540d9f418cfbdc7bd55bb19"`,
    );

    await queryRunner.query(
      `ALTER TABLE "auth_identities" DROP CONSTRAINT "FK_c06a980d83c42611d27a294e55c"`,
    );

    await queryRunner.query(
      `ALTER TABLE "password_credentials" DROP CONSTRAINT "FK_9b6358b8110bfd9267608e85e0d"`,
    );

    await queryRunner.query(
      `ALTER TABLE "profiles" DROP CONSTRAINT "FK_9e432b7df0d182f8d292902d1a2"`,
    );

    // Drop dependent tables (their indexes are dropped automatically)
    await queryRunner.query(`DROP TABLE "auth_events"`);
    await queryRunner.query(`DROP TABLE "auth_tokens"`);
    await queryRunner.query(`DROP TABLE "sessions"`);
    await queryRunner.query(`DROP TABLE "auth_identities"`);
    await queryRunner.query(`DROP TABLE "password_credentials"`);
    await queryRunner.query(`DROP TABLE "profiles"`);

    // Drop parent table last
    await queryRunner.query(`DROP TABLE "users"`);
  }
}
