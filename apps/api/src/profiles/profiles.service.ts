import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { Profile } from './entities/profile.entity.js';

export interface CompleteOnboardingData {
  display_name: string;
  bio: string | null;
  experience_level: string;
  primary_language: string;
  additional_languages: string[];
  coding_goals: string[];
}

export interface CreateProfileData {
  user_id: string;
  username: string;
  display_name: string;
}

@Injectable()
export class ProfilesService {
  async create(
    manager: EntityManager,
    data: CreateProfileData,
  ): Promise<Profile> {
    const repository = manager.getRepository(Profile);

    const profile = repository.create({
      ...data,
      avatar_url: null,
      bio: null,
      timezone: 'Asia/Kolkata',
      experience_level: null,
      primary_language: null,
      additional_languages: [],
      coding_goals: [],
      onboarding_completed_at: null,
    });

    return repository.save(profile);
  }

  async completeOnboarding(
    manager: EntityManager,
    userId: string,
    data: CompleteOnboardingData,
  ): Promise<Profile> {
    const repository = manager.getRepository(Profile);
    const profile = await repository.findOne({
      where: { user_id: userId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!profile) {
      throw new NotFoundException('Profile not found.');
    }

    if (profile.onboarding_completed_at) {
      return profile;
    }

    Object.assign(profile, data, {
      onboarding_completed_at: new Date(),
    });

    return repository.save(profile);
  }

  async usernameExists(
    manager: EntityManager,
    username: string,
  ): Promise<boolean> {
    const profile = await manager.getRepository(Profile).findOne({
      where: { username },
      select: { id: true },
    });

    return profile !== null;
  }
}
