import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { PasswordCredential } from './entities/password-credential.entity.js';

export interface CreateCredentialData {
  user_id: string;
  password_hash: string;
}

@Injectable()
export class CredentialsService {
  async create(
    manager: EntityManager,
    data: CreateCredentialData,
  ): Promise<PasswordCredential> {
    const repository = manager.getRepository(PasswordCredential);

    const credential = repository.create({
      ...data,
      password_changed_at: new Date(),
    });

    return repository.save(credential);
  }

  async updatePassword(
    manager: EntityManager,
    userId: string,
    passwordHash: string,
    changedAt: Date,
  ): Promise<void> {
    const result = await manager.getRepository(PasswordCredential).update(
      { user_id: userId },
      {
        password_hash: passwordHash,
        password_changed_at: changedAt,
        updated_at: changedAt,
      },
    );

    if (result.affected !== 1) {
      throw new Error('Password credential could not be updated.');
    }
  }

  async exists(manager: EntityManager, userId: string): Promise<boolean> {
    const credential = await manager.getRepository(PasswordCredential).findOne({
      where: { user_id: userId },
      select: { id: true },
    });

    return credential !== null;
  }
}
