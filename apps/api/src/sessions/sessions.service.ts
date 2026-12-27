import { Injectable } from '@nestjs/common';
import { EntityManager, IsNull, MoreThan } from 'typeorm';
import { UserStatus } from '../users/entities/user.entity.js';
import { Session } from './entities/session.entity.js';

export interface CreateSessionData {
  user_id: string;
  token_hash: string;
  expires_at: Date;
  user_agent?: string | null;
  ip_address?: string | null;
}

@Injectable()
export class SessionsService {
  async create(
    manager: EntityManager,
    data: CreateSessionData,
  ): Promise<Session> {
    const repository = manager.getRepository(Session);

    const session = repository.create({
      ...data,
      revoked_at: null,
      last_seen_at: new Date(),
      user_agent: data.user_agent ?? null,
      ip_address: data.ip_address ?? null,
    });

    return repository.save(session);
  }

  async findActiveByTokenHash(
    manager: EntityManager,
    tokenHash: string,
    now: Date,
  ): Promise<Session | null> {
    return manager
      .getRepository(Session)
      .createQueryBuilder('session')
      .addSelect('session.token_hash')
      .leftJoinAndSelect('session.user', 'user')
      .leftJoinAndSelect('user.profile', 'profile')
      .where('session.token_hash = :tokenHash', { tokenHash })
      .andWhere('session.revoked_at IS NULL')
      .andWhere('session.expires_at > :now', { now })
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('user.email_verified_at IS NOT NULL')
      .getOne();
  }

  async revokeCurrentSession(
    manager: EntityManager,
    sessionId: string,
    userId: string,
    revokedAt: Date,
  ): Promise<boolean> {
    const result = await manager.getRepository(Session).update(
      {
        id: sessionId,
        user_id: userId,
        revoked_at: IsNull(),
      },
      {
        revoked_at: revokedAt,
      },
    );

    return result.affected === 1;
  }

  async revokeAllUserSessions(
    manager: EntityManager,
    userId: string,
    revokedAt: Date,
  ): Promise<number> {
    const result = await manager.getRepository(Session).update(
      {
        user_id: userId,
        revoked_at: IsNull(),
      },
      {
        revoked_at: revokedAt,
      },
    );

    return result.affected ?? 0;
  }

  async findActiveUserSessions(
    manager: EntityManager,
    userId: string,
    now: Date,
  ) {
    return manager.getRepository(Session).find({
      where: {
        user_id: userId,
        revoked_at: IsNull(),
        expires_at: MoreThan(now),
      },
      order: {
        last_seen_at: 'DESC',
        created_at: 'DESC',
      },
      select: {
        id: true,
        user_id: true,
        expires_at: true,
        last_seen_at: true,
        user_agent: true,
        ip_address: true,
        created_at: true,
      },
    });
  }

  async revokeSession(
    manager: EntityManager,
    sessionId: string,
    userId: string,
    revokedAt: Date,
  ): Promise<boolean> {
    const result = await manager.getRepository(Session).update(
      {
        id: sessionId,
        user_id: userId,
        revoked_at: IsNull(),
        expires_at: MoreThan(revokedAt),
      },
      {
        revoked_at: revokedAt,
      },
    );

    return result.affected === 1;
  }
}
