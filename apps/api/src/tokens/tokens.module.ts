import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthToken } from './entities/auth-token.entity.js';
import { TokensService } from './tokens.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([AuthToken])],
  providers: [TokensService],
  exports: [TokensService],
})
export class TokensModule {}
