import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
  type Relation
} from 'typeorm';

import { User } from '../../users/entities/user.entity.js';

export enum AuthProvider {
  GOOGLE = 'GOOGLE',
}

@Entity('auth_identities')
@Unique('uq_auth_identity_provider_user', ['provider', 'provider_user_id'])
@Unique('uq_auth_identity_user_provider', ['user_id', 'provider'])
export class AuthIdentity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'uuid',
  })
  user_id: string;

  @ManyToOne(() => User, (user) => user.auth_identities, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({
    type: 'varchar',
    length: 30,
  })
  provider: AuthProvider;

  @Column({
    type: 'varchar',
    length: 255,
  })
  provider_user_id: string;

  @CreateDateColumn({
    type: 'timestamptz',
  })
  created_at: Date;

  @UpdateDateColumn({
    type: 'timestamptz',
  })
  updated_at: Date;
}
