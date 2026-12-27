import { Injectable } from '@nestjs/common';
import { EntityManager, IsNull } from 'typeorm';

import { AuthToken, AuthTokenType } from './entities/auth-token.entity.js';

export interface CreateAuthTokenData {
  user_id: string;
  token_hash: string;
  type: AuthTokenType;
  expires_at: Date;
  email?: string | null;
}

@Injectable()
export class TokensService {
  async create(
    manager: EntityManager,
    data: CreateAuthTokenData,
  ): Promise<AuthToken> {
    const repository = manager.getRepository(AuthToken);

    const token = repository.create({
      ...data,
      email: data.email ?? null,
      consumed_at: null,
      invalidated_at: null,
    });

    return repository.save(token);
  }

  async consumeEmailVerification(
    manager: EntityManager,
    tokenHash: string,
    now: Date,
  ): Promise<AuthToken | null> {
    const repository = manager.getRepository(AuthToken);

    const token = await repository
      .createQueryBuilder('token')
      .addSelect('token.token_hash')
      .setLock('pessimistic_write')
      .where('token.token_hash = :tokenHash', { tokenHash })
      .andWhere('token.type = :type', {
        type: AuthTokenType.EMAIL_VERIFICATION,
      })
      .andWhere('token.expires_at > :now', { now })
      .andWhere('token.consumed_at IS NULL')
      .andWhere('token.invalidated_at IS NULL')
      .getOne();

    if (!token) {
      return null;
    }

    token.consumed_at = now;

    return repository.save(token);
  }

  async invalidateActiveEmailVerificationTokens(
    manager: EntityManager,
    userId: string,
    invalidatedAt: Date,
  ): Promise<void> {
    await manager.getRepository(AuthToken).update(
      {
        user_id: userId,
        type: AuthTokenType.EMAIL_VERIFICATION,
        consumed_at: IsNull(),
        invalidated_at: IsNull(),
      },
      {
        invalidated_at: invalidatedAt,
      },
    );
  }

  async invalidateActivePasswordResetTokens(
    manager: EntityManager,
    userId: string,
    invalidatedAt: Date,
  ): Promise<void> {
    await manager.getRepository(AuthToken).update(
      {
        user_id: userId,
        type: AuthTokenType.PASSWORD_RESET,
        consumed_at: IsNull(),
        invalidated_at: IsNull(),
      },
      {
        invalidated_at: invalidatedAt,
      },
    );
  }

  async consumePasswordResetToken(
    manager: EntityManager,
    tokenHash: string,
    now: Date,
  ): Promise<AuthToken | null> {
    const repository = manager.getRepository(AuthToken);

    const token = await repository
      .createQueryBuilder('token')
      .addSelect('token.token_hash')
      .where('token.token_hash = :tokenHash', { tokenHash })
      .andWhere('token.type = :type', {
        type: AuthTokenType.PASSWORD_RESET,
      })
      .andWhere('token.expires_at > :now', { now })
      .andWhere('token.consumed_at IS NULL')
      .andWhere('token.invalidated_at IS NULL')
      .setLock('pessimistic_write')
      .getOne();

    if (!token) {
      return null;
    }

    token.consumed_at = now;

    return repository.save(token);
  }
}
