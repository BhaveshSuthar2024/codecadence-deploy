import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum ProblemTagType {
  TOPIC = 'TOPIC',
  PATTERN = 'PATTERN',
  COMPANY = 'COMPANY',
  COLLECTION = 'COLLECTION',
}

@Entity('problem_tags')
@Index('uq_problem_tags_slug', ['slug'], { unique: true })
@Index('idx_problem_tags_filterable_type', ['tag_type', 'is_filterable'])
@Check(
  'chk_problem_tags_type',
  `"tag_type" IN ('TOPIC', 'PATTERN', 'COMPANY', 'COLLECTION')`,
)
export class ProblemTag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  slug: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 30 })
  tag_type: ProblemTagType;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: false })
  is_filterable: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
