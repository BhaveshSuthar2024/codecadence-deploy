import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';

import { User } from '../../users/entities/user.entity.js';

@Entity('profiles')
export class Profile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  user_id: string;

  @OneToOne(() => User, (user) => user.profile, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({
    type: 'citext',
    unique: true,
    nullable: true,
  })
  username: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  display_name: string | null;

  @Column({
    type: 'text',
    nullable: true,
  })
  avatar_url: string | null;

  @Column({
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  bio: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  location: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  github_url: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  linkedin_url: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  website_url: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    default: 'Asia/Kolkata',
  })
  timezone: string;

  @Column({
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  experience_level: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  primary_language: string | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  additional_languages: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  coding_goals: string[];

  @Column({ type: 'timestamptz', nullable: true })
  onboarding_completed_at: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
