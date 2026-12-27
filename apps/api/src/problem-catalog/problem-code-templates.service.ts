import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ProblemCodeTemplate } from './entities/problem-code-template.entity.js';
import {
  Problem,
  ProblemPublicationStatus,
} from './entities/problem.entity.js';

export interface WorkspaceCodeTemplate {
  language: {
    id: number;
    name: string;
    slug: string;
  };
  starterCode: string;
}

@Injectable()
export class ProblemCodeTemplatesService {
  constructor(
    @InjectRepository(Problem)
    private readonly problemsRepository: Repository<Problem>,
    @InjectRepository(ProblemCodeTemplate)
    private readonly templatesRepository: Repository<ProblemCodeTemplate>,
  ) {}

  async findForPublishedProblem(
    slug: string,
  ): Promise<WorkspaceCodeTemplate[]> {
    const problem = await this.problemsRepository.findOne({
      select: { id: true },
      where: {
        slug,
        publication_status: ProblemPublicationStatus.PUBLISHED,
      },
    });

    if (!problem) {
      throw new NotFoundException('Published problem not found.');
    }

    const templates = await this.templatesRepository.find({
      where: {
        problem_id: problem.id,
        language: { is_enabled: true },
      },
      relations: { language: true },
      order: { language: { sort_order: 'ASC', name: 'ASC' } },
    });

    return templates.map((template) => ({
      language: {
        id: template.language.id,
        name: template.language.name,
        slug: template.language.slug,
      },
      starterCode: template.starter_code,
    }));
  }

  findForProblemAndLanguage(
    problemId: string,
    languageId: number,
  ): Promise<ProblemCodeTemplate | null> {
    return this.templatesRepository.findOne({
      where: { problem_id: problemId, language_id: languageId },
    });
  }
}
