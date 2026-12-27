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

export enum AuthEventType {
  REGISTERED = 'REGISTERED',
  LOGIN_SUCCESS = 'LOGIN_SUCCESS',
  LOGIN_FAILED = 'LOGIN_FAILED',
  LOGOUT = 'LOGOUT',
  LOGOUT_ALL = 'LOGOUT_ALL',
  EMAIL_VERIFIED = 'EMAIL_VERIFIED',
  PASSWORD_RESET_REQUESTED = 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED = 'PASSWORD_RESET_COMPLETED',
  IDENTITY_LINKED = 'IDENTITY_LINKED',
  IDENTITY_UNLINKED = 'IDENTITY_UNLINKED',
  SESSION_REVOKED = 'SESSION_REVOKED',
}

@Entity('auth_events')
@Index('idx_auth_events_user_created', ['user_id', 'created_at'])
export class AuthEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'uuid',
    nullable: true,
  })
  user_id: string | null;

  @ManyToOne(() => User, (user) => user.auth_events, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User> | null;

  @Column({
    type: 'varchar',
    length: 40,
  })
  event_type: AuthEventType;

  @Column({
    type: 'varchar',
    length: 45,
    nullable: true,
  })
  ip_address: string | null;

  @Column({
    type: 'text',
    nullable: true,
  })
  user_agent: string | null;

  @Column({
    type: 'jsonb',
    nullable: true,
  })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  created_at: Date;
}
