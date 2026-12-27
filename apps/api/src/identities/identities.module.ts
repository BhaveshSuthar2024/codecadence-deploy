import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthIdentity } from './entities/auth-identity.entity.js';
import { IdentitiesService } from './identities.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([AuthIdentity])],
  providers: [IdentitiesService],
  exports: [IdentitiesService],
})
export class IdentitiesModule {}
