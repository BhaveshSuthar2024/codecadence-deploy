import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';

import { Profile } from '../../profiles/entities/profile.entity.js';
import { PasswordCredential } from '../../credentials/entities/password-credential.entity.js';
import { AuthIdentity } from '../../identities/entities/auth-identity.entity.js';
import { Session } from '../../sessions/entities/session.entity.js';
import { AuthToken } from '../../tokens/entities/auth-token.entity.js';
import { AuthEvent } from '../../audit/entities/auth-event.entity.js';
import { Problem } from '../../problem-catalog/entities/problem.entity.js';
import { ProblemTestCase } from '../../problem-assessment/entities/problem-test-case.entity.js';
import { Submission } from '../../judging/entities/submission.entity.js';
import { UserProblemBookmark } from '../../learner-activity/entities/user-problem-bookmark.entity.js';
import { UserProblemProgress } from '../../learner-activity/entities/user-problem-progress.entity.js';

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  DEACTIVATED = 'DEACTIVATED',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'citext',
    unique: true,
    nullable: false,
  })
  email: string;

  @Column({
    type: 'timestamptz',
    nullable: true,
  })
  email_verified_at: Date | null;

  @Column({
    type: 'varchar',
    length: 20,
    default: UserStatus.ACTIVE,
  })
  status: UserStatus;

  @Column({ type: 'timestamptz' })
  terms_accepted_at: Date;

  @Column({ type: 'varchar', length: 30 })
  terms_version: string;

  @Column({ type: 'timestamptz' })
  privacy_accepted_at: Date;

  @Column({ type: 'varchar', length: 30 })
  privacy_version: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;

  @DeleteDateColumn({
    type: 'timestamptz',
    nullable: true,
  })
  deleted_at: Date | null;

  // Relationships

  @OneToOne(() => Profile, (profile) => profile.user)
  profile: Relation<Profile>;

  @OneToOne(() => PasswordCredential, (credential) => credential.user)
  password_credential: Relation<PasswordCredential>;

  @OneToMany(() => AuthIdentity, (identity) => identity.user)
  auth_identities: Relation<AuthIdentity[]>;

  @OneToMany(() => Session, (session) => session.user)
  sessions: Relation<Session[]>;

  @OneToMany(() => AuthToken, (token) => token.user)
  auth_tokens: Relation<AuthToken[]>;

  @OneToMany(() => AuthEvent, (event) => event.user)
  auth_events: Relation<AuthEvent[]>;

  @OneToMany(() => Problem, (problem) => problem.created_by)
  created_problems: Relation<Problem[]>;

  @OneToMany(() => Problem, (problem) => problem.updated_by)
  updated_problems: Relation<Problem[]>;

  @OneToMany(() => Problem, (problem) => problem.published_by)
  published_problems: Relation<Problem[]>;

  @OneToMany(() => ProblemTestCase, (testCase) => testCase.submitted_by)
  submitted_test_cases: Relation<ProblemTestCase[]>;

  @OneToMany(() => ProblemTestCase, (testCase) => testCase.removed_by)
  removed_test_cases: Relation<ProblemTestCase[]>;

  @OneToMany(() => ProblemTestCase, (testCase) => testCase.reviewed_by)
  reviewed_test_cases: Relation<ProblemTestCase[]>;

  @OneToMany(() => Submission, (submission) => submission.user)
  submissions: Relation<Submission[]>;

  @OneToMany(() => UserProblemProgress, (progress) => progress.user)
  problem_progress: Relation<UserProblemProgress[]>;

  @OneToMany(() => UserProblemBookmark, (bookmark) => bookmark.user)
  problem_bookmarks: Relation<UserProblemBookmark[]>;
}
