import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Language } from './entities/language.entity.js';

export interface WorkspaceLanguage {
  id: number;
  name: string;
  slug: string;
}

@Injectable()
export class LanguagesService {
  constructor(
    @InjectRepository(Language)
    private readonly languagesRepository: Repository<Language>,
  ) {}

  async findEnabled(): Promise<WorkspaceLanguage[]> {
    const languages = await this.languagesRepository.find({
      where: { is_enabled: true },
      select: { id: true, name: true, slug: true },
      order: { sort_order: 'ASC', name: 'ASC' },
    });
    return languages.map(({ id, name, slug }) => ({ id, name, slug }));
  }

  findEnabledById(id: number): Promise<Language | null> {
    return this.languagesRepository.findOne({
      where: { id, is_enabled: true },
      select: { id: true },
    });
  }
}
