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

@Entity('sessions')
@Index('uq_sessions_token_hash', ['token_hash'], { unique: true })
@Index('idx_sessions_user_id', ['user_id'])
@Index('idx_sessions_expires_at', ['expires_at'])
export class Session {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'uuid',
  })
  user_id: string;

  @ManyToOne(() => User, (user) => user.sessions, {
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
    type: 'timestamptz',
  })
  expires_at: Date;

  @Column({
    type: 'timestamptz',
    nullable: true,
  })
  revoked_at: Date | null;

  @Column({
    type: 'timestamptz',
    nullable: true,
  })
  last_seen_at: Date | null;

  @Column({
    type: 'text',
    nullable: true,
  })
  user_agent: string | null;

  @Column({
    type: 'varchar',
    length: 45,
    nullable: true,
  })
  ip_address: string | null;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  created_at: Date;
}
