import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { frontendOrigin } from '../../config/http-runtime.config.js';

@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigins: Set<string>;

  constructor(configService: ConfigService) {
    this.allowedOrigins = new Set([frontendOrigin(configService)]);
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();

    // Only validate state-changing HTTP methods.
    const safeMethods = ['GET', 'HEAD', 'OPTIONS'];

    if (safeMethods.includes(request.method.toUpperCase())) {
      return true;
    }

    const origin = request.headers.origin;

    if (!origin || !this.allowedOrigins.has(origin)) {
      throw new ForbiddenException('Invalid request origin.');
    }

    const fetchSite = request.headers['sec-fetch-site'];

    if (fetchSite === 'cross-site') {
      throw new ForbiddenException('Cross-site requests are not allowed.');
    }

    return true;
  }
}
