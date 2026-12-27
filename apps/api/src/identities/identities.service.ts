import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { AuthIdentity, AuthProvider } from './entities/auth-identity.entity.js';

export interface CreateIdentityData {
  user_id: string;
  provider: AuthProvider;
  provider_user_id: string;
}

@Injectable()
export class IdentitiesService {
  async findByProviderUserId(
    manager: EntityManager,
    provider: AuthProvider,
    providerUserId: string,
  ): Promise<AuthIdentity | null> {
    return manager
      .getRepository(AuthIdentity)
      .createQueryBuilder('identity')
      .innerJoinAndSelect('identity.user', 'user')
      .leftJoinAndSelect('user.profile', 'profile')
      .where('identity.provider = :provider', { provider })
      .andWhere('identity.provider_user_id = :providerUserId', {
        providerUserId,
      })
      .getOne();
  }

  async findByUserIdAndProvider(
    manager: EntityManager,
    userId: string,
    provider: AuthProvider,
  ): Promise<AuthIdentity | null> {
    return manager.getRepository(AuthIdentity).findOne({
      where: {
        user_id: userId,
        provider,
      },
    });
  }

  async create(
    manager: EntityManager,
    data: CreateIdentityData,
  ): Promise<AuthIdentity> {
    const repository = manager.getRepository(AuthIdentity);

    const identity = repository.create(data);

    return repository.save(identity);
  }
}
