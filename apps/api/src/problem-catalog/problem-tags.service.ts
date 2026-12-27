import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ProblemTag, ProblemTagType } from './entities/problem-tag.entity.js';

@Injectable()
export class ProblemTagsService {
  constructor(
    @InjectRepository(ProblemTag)
    private readonly tagsRepository: Repository<ProblemTag>,
  ) {}

  findFilterable(tagType?: ProblemTagType): Promise<ProblemTag[]> {
    return this.tagsRepository.find({
      where: {
        is_filterable: true,
        ...(tagType ? { tag_type: tagType } : {}),
      },
      order: { name: 'ASC' },
    });
  }
}
