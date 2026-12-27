import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { AuthEvent, AuthEventType } from './entities/auth-event.entity.js';

export interface CreateAuthEventData {
  user_id: string | null;
  event_type: AuthEventType;
  ip_address?: string | null;
  user_agent?: string | null;
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class AuditService {
  async record(
    manager: EntityManager,
    data: CreateAuthEventData,
  ): Promise<AuthEvent> {
    const repository = manager.getRepository(AuthEvent);

    const event = repository.create({
      ...data,
      ip_address: data.ip_address ?? null,
      user_agent: data.user_agent ?? null,
      metadata: data.metadata ?? null,
    });

    return repository.save(event);
  }
}
