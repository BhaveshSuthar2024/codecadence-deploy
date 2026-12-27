import type { CookieOptions } from 'express';

export function getSessionCookieName(): string {
  return process.env.NODE_ENV === 'production'
    ? '__Host-codecadence_session'
    : 'codecadence_session';
}

export function getSessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
}
