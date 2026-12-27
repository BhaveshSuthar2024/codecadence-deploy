import { Module } from '@nestjs/common';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

import { UsersModule } from '../users/users.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { CredentialsModule } from '../credentials/credentials.module.js';
import { TokensModule } from '../tokens/tokens.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { MailModule } from '../mail/mail.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import { GoogleIdentityService } from './google-identity.service.js';
import { IdentitiesModule } from '../identities/identities.module.js';

@Module({
  imports: [
    UsersModule,
    ProfilesModule,
    CredentialsModule,
    TokensModule,
    AuditModule,
    MailModule,
    SessionsModule,
    IdentitiesModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, SessionAuthGuard, CsrfGuard, GoogleIdentityService],
})
export class AuthModule {}
