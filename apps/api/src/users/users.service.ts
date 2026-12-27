import { Injectable } from '@nestjs/common';
import { EntityManager, IsNull } from 'typeorm';

import { User } from './entities/user.entity.js';

export interface CreateUserData {
  email: string;
  email_verified_at?: Date | null;
  terms_accepted_at: Date;
  terms_version: string;
  privacy_accepted_at: Date;
  privacy_version: string;
}

@Injectable()
export class UsersService {
  async create(manager: EntityManager, data: CreateUserData): Promise<User> {
    const repository = manager.getRepository(User);

    const user = repository.create({
      ...data,
      email_verified_at: data.email_verified_at ?? null,
    });

    return repository.save(user);
  }

  async markEmailVerified(
    manager: EntityManager,
    userId: string,
    verifiedAt: Date,
  ): Promise<void> {
    const result = await manager.getRepository(User).update(
      {
        id: userId,
        email_verified_at: IsNull(),
      },
      {
        email_verified_at: verifiedAt,
      },
    );

    if (result.affected !== 1) {
      throw new Error('User email could not be verified.');
    }
  }

  async findByEmailForUpdate(
    manager: EntityManager,
    email: string,
  ): Promise<User | null> {
    return manager
      .getRepository(User)
      .createQueryBuilder('user')
      .setLock('pessimistic_write')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findForLogin(
    manager: EntityManager,
    email: string,
  ): Promise<User | null> {
    return manager
      .getRepository(User)
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.profile', 'profile')
      .leftJoinAndSelect('user.password_credential', 'credential')
      .addSelect('credential.password_hash')
      .where('user.email = :email', { email })
      .getOne();
  }
}
