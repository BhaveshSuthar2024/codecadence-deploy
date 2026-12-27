import {
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
} from 'typeorm';

@Entity('languages')
@Index('uq_languages_slug', ['slug'], { unique: true })
@Index('uq_languages_judge_language_id', ['judge_language_id'], {
  unique: true,
})
export class Language {
  @PrimaryGeneratedColumn('identity', { type: 'smallint' })
  id: number;

  @Column({ type: 'varchar', length: 30 })
  slug: string;

  @Column({ type: 'varchar', length: 60 })
  name: string;

  @Column({ type: 'varchar', length: 30 })
  version: string;

  @Column({ type: 'integer' })
  judge_language_id: number;

  @Column({ type: 'boolean', default: true })
  is_enabled: boolean;

  @Column({ type: 'smallint', default: 0 })
  sort_order: number;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
