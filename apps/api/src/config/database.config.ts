import { ConfigService } from '@nestjs/config';
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { boundedRuntimeOperation } from './runtime-resource.verifier.js';
import { databaseTlsOptions } from './database-transport.js';

/** Bound the entire DI initialization, not only the TCP connection handshake. */
export async function initializeRuntimeDataSource(
  options?: DataSourceOptions,
): Promise<DataSource> {
  if (!options || options.type !== 'postgres')
    throw new Error('Runtime PostgreSQL options required.');
  const database = new DataSource(options);
  let abandoned = false;
  const initialization = database.initialize().then(async (initialized) => {
    if (abandoned) {
      await boundedRuntimeOperation(initialized.destroy(), 1000).catch(
        () => undefined,
      );
      throw new Error('Runtime database initialization expired.');
    }
    return initialized;
  });
  try {
    return await boundedRuntimeOperation(initialization);
  } catch {
    abandoned = true;
    if (database.isInitialized)
      await boundedRuntimeOperation(database.destroy(), 1000).catch(
        () => undefined,
      );
    throw new Error('Protected runtime database initialization failed.');
  }
}

export function createDatabaseOptions(
  configService: ConfigService,
): TypeOrmModuleOptions {
  return {
    type: 'postgres',
    ...(configService.get('RUNTIME_PROFILE', 'DISABLED') !== 'DISABLED'
      ? { connectTimeoutMS: 5000, retryAttempts: 0 }
      : {}),
    autoLoadEntities: true,
    synchronize: false,
    migrationsRun: false,
    // Runtime startup must never install extensions before identity verification.
    installExtensions: false,
    host: configService.getOrThrow<string>('DB_HOST'),
    port: configService.getOrThrow<number>('DB_PORT'),
    username: configService.getOrThrow<string>('DB_USERNAME'),
    password: configService.getOrThrow<string>('DB_PASSWORD'),
    database: configService.getOrThrow<string>('DB_NAME'),
    ssl: databaseTlsOptions(configService.get('DB_TLS_MODE')),
  };
}
