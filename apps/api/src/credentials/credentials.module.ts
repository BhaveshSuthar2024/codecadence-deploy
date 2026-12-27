import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { PasswordCredential } from './entities/password-credential.entity.js';
import { CredentialsService } from './credentials.service.js';
import { PasswordService } from './password.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([PasswordCredential])],
  providers: [CredentialsService, PasswordService],
  exports: [CredentialsService, PasswordService],
})
export class CredentialsModule {}
