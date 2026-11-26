import type { MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';

/**
 * Cross-origin access to the API for native clients (the Android app runs on `https://localhost`).
 * Only listed origins are allowed, and never with credentials: cookie sessions stay same-origin,
 * so a cross-origin caller must present a bearer token it obtained by logging in.
 */
export function apiCors(allowedOrigins: readonly string[]): MiddlewareHandler {
  const allowed = new Set(allowedOrigins);
  return cors({
    origin: (origin) => (allowed.has(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowHeaders: ['Authorization', 'Content-Type', 'X-Requested-With', 'If-None-Match'],
    exposeHeaders: ['ETag', 'Content-Length'],
    maxAge: 600,
  });
}
