import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';

import { User } from '../../users/entities/user.entity.js';

export enum AuthTokenType {
  EMAIL_VERIFICATION = 'EMAIL_VERIFICATION',
  PASSWORD_RESET = 'PASSWORD_RESET',
  EMAIL_CHANGE = 'EMAIL_CHANGE',
}

@Entity('auth_tokens')
@Index('uq_active_single_auth_token', ['user_id', 'type'], {
  unique: true,
  where:
    `"consumed_at" IS NULL AND "invalidated_at" IS NULL AND ` +
    `"type" IN ('EMAIL_VERIFICATION', 'PASSWORD_RESET')`,
})
@Index('uq_auth_tokens_token_hash', ['token_hash'], { unique: true })
@Index('idx_auth_tokens_user_id', ['user_id'])
@Index('idx_auth_tokens_expires_at', ['expires_at'])
export class AuthToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'uuid',
  })
  user_id: string;

  @ManyToOne(() => User, (user) => user.auth_tokens, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({
    type: 'varchar',
    length: 64,
    select: false,
  })
  token_hash: string;

  @Column({
    type: 'varchar',
    length: 30,
  })
  type: AuthTokenType;

  @Column({
    type: 'citext',
    nullable: true,
  })
  email: string | null;

  @Column({
    type: 'timestamptz',
  })
  expires_at: Date;

  @Column({
    type: 'timestamptz',
    nullable: true,
  })
  consumed_at: Date | null;

  @Column({
    type: 'timestamptz',
    nullable: true,
  })
  invalidated_at: Date | null;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  created_at: Date;
}
