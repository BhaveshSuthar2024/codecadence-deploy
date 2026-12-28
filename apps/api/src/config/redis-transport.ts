import type { ConfigService } from '@nestjs/config';
import { isIP } from 'node:net';
import { TLSSocket, checkServerIdentity } from 'node:tls';
import { createHash, X509Certificate } from 'node:crypto';
import type { RuntimeRedisTransport } from './runtime-contracts.js';

export function redisTransport(config: {
  EXECUTION_REDIS_TLS?: unknown;
  EXECUTION_REDIS_HOST?: unknown;
  RUNTIME_PROFILE?: unknown;
  EXECUTION_REDIS_TLS_SERVERNAME?: unknown;
  EXECUTION_REDIS_TLS_CA_PEM?: unknown;
}): RuntimeRedisTransport {
  const enabled = config.EXECUTION_REDIS_TLS ?? false;
  if (
    enabled !== true &&
    enabled !== false &&
    enabled !== 'true' &&
    enabled !== 'false'
  )
    throw new Error('EXECUTION_REDIS_TLS must be true or false.');
  if (enabled === false || enabled === 'false') {
    if (
      config.EXECUTION_REDIS_TLS_CA_PEM ||
      config.EXECUTION_REDIS_TLS_SERVERNAME
    )
      throw new Error('TLS trust requires TLS transport.');
    if (config.RUNTIME_PROFILE === 'PROTECTED_PRODUCTION')
      throw new Error('Protected production Redis requires TLS.');
    return { protocol: 'REDIS_TCP_V1' };
  }
  const host = config.EXECUTION_REDIS_HOST;
  const name = config.EXECUTION_REDIS_TLS_SERVERNAME || host;
  if (
    typeof host !== 'string' ||
    typeof name !== 'string' ||
    isIP(name) ||
    !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(name) ||
    (!isIP(host) && !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host)) ||
    (isIP(host) &&
      (!config.EXECUTION_REDIS_TLS_SERVERNAME ||
        !config.EXECUTION_REDIS_TLS_CA_PEM))
  )
    throw new Error('TLS Redis requires an exact DNS hostname.');
  return {
    protocol: 'REDIS_TLS_V1',
    servername: name,
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2',
    ...(config.EXECUTION_REDIS_TLS_CA_PEM
      ? { caSha256: redisCa(config.EXECUTION_REDIS_TLS_CA_PEM).sha256 }
      : {}),
  };
}

export function redisCa(value: unknown): { pem: string; sha256: string } {
  if (typeof value !== 'string' || value.length > 32768)
    throw new Error('Invalid Redis trust bundle.');
  const pem = value.replaceAll('\r\n', '\n').trim() + '\n';
  const certificates = pem.match(
    /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
  );
  if (
    !certificates ||
    certificates.length > 3 ||
    pem
      .replace(
        /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
        '',
      )
      .trim()
  )
    throw new Error('Invalid Redis trust bundle.');
  const seen = new Set<string>();
  for (const cert of certificates) {
    const x = new X509Certificate(cert);
    if (
      !x.ca ||
      Date.parse(x.validFrom) > Date.now() ||
      Date.parse(x.validTo) <= Date.now() ||
      seen.has(x.fingerprint256)
    )
      throw new Error('Invalid Redis CA authority.');
    seen.add(x.fingerprint256);
  }
  return { pem, sha256: createHash('sha256').update(pem).digest('hex') };
}

export function redisTlsOptions(
  config: Pick<ConfigService, 'get' | 'getOrThrow'>,
) {
  const transport = redisTransport({
    EXECUTION_REDIS_TLS: config.get('EXECUTION_REDIS_TLS', false),
    EXECUTION_REDIS_HOST: config.get('EXECUTION_REDIS_HOST'),
    RUNTIME_PROFILE: config.get('RUNTIME_PROFILE'),
    EXECUTION_REDIS_TLS_SERVERNAME: config.get(
      'EXECUTION_REDIS_TLS_SERVERNAME',
    ),
    EXECUTION_REDIS_TLS_CA_PEM: config.get('EXECUTION_REDIS_TLS_CA_PEM'),
  });
  if (transport.protocol === 'REDIS_TCP_V1') return {};
  return {
    tls: {
      servername: transport.servername,
      rejectUnauthorized: true as const,
      minVersion: 'TLSv1.2' as const,
      ...(transport.caSha256
        ? { ca: redisCa(config.get('EXECUTION_REDIS_TLS_CA_PEM')).pem }
        : {}),
    },
  };
}

export function assertRedisTransportOptions(
  options: Record<string, unknown>,
  expected: RuntimeRedisTransport,
): void {
  if (expected.protocol === 'REDIS_TCP_V1') {
    if (options.tls) throw new Error('Unexpected Redis TLS transport.');
    return;
  }
  const tls = options.tls as Record<string, unknown> | undefined;
  if (
    !tls ||
    Object.keys(tls).sort().join(',') !==
      (expected.caSha256
        ? 'ca,minVersion,rejectUnauthorized,servername'
        : 'minVersion,rejectUnauthorized,servername') ||
    tls.servername !== expected.servername ||
    tls.rejectUnauthorized !== true ||
    tls.minVersion !== 'TLSv1.2' ||
    (expected.caSha256 && redisCa(tls.ca).sha256 !== expected.caSha256)
  )
    throw new Error(
      'Redis TLS configuration does not match the verified transport.',
    );
}

export function verifiedRedisSocket(
  client: { connector?: { stream?: unknown } },
  expected: RuntimeRedisTransport,
): TLSSocket | undefined {
  if (expected.protocol === 'REDIS_TCP_V1') return undefined;
  const socket = client.connector?.stream;
  const peer =
    socket instanceof TLSSocket ? socket.getPeerCertificate() : undefined;
  if (
    !(socket instanceof TLSSocket) ||
    socket.destroyed ||
    !socket.encrypted ||
    !socket.authorized ||
    !['TLSv1.2', 'TLSv1.3'].includes(socket.getProtocol() ?? '') ||
    !Number.isFinite(Date.parse(peer?.valid_from ?? '')) ||
    !Number.isFinite(Date.parse(peer?.valid_to ?? '')) ||
    Date.parse(peer!.valid_from) > Date.now() ||
    Date.parse(peer!.valid_to) <= Date.now() ||
    checkServerIdentity(expected.servername, socket.getPeerCertificate())
  )
    throw new Error(
      'Redis TLS socket certificate/hostname verification failed.',
    );
  return socket;
}
