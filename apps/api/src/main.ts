import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { loadBootstrapConfiguration } from './config/runtime-bootstrap.configuration.js';
import {
  runExecutionStartupPreflight,
  verifyProtectedRuntimeResources,
} from './config/execution-integration-preflight.js';
import { configureRuntimeHttp } from './config/http-runtime.config.js';
import { writeExecutionReadiness } from './config/execution-readiness.js';

const configuration = await loadBootstrapConfiguration('API');
const stage41 = configuration.stage41
  ? await runExecutionStartupPreflight(configuration.raw)
  : undefined;
const app = await NestFactory.create(
  stage41
    ? AppModule.withStartupAuthorization(stage41, configuration)
    : AppModule.forRuntime(configuration),
);
try {
  app.enableShutdownHooks();
  configureRuntimeHttp(app, app.get(ConfigService));
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.use(cookieParser());
  if (stage41)
    await verifyProtectedRuntimeResources(
      app.get(DataSource),
      configuration.environment,
    );
  await app.listen(
    configuration.environment.PORT,
    configuration.environment.NODE_ENV === 'production'
      ? '0.0.0.0'
      : '127.0.0.1',
  );
  if (stage41)
    await writeExecutionReadiness(
      'api',
      stage41,
      configuration.environment.EXECUTION_INTEGRATION_READINESS_DIR,
      configuration.environment.EXECUTION_INTEGRATION_LAUNCH_ID,
      configuration.environment.EXECUTION_INTEGRATION_MANIFEST_PATH,
    );
} catch (error) {
  await app.close();
  throw error;
}
