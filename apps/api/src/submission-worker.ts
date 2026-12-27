import { NestFactory } from '@nestjs/core';
import { loadBootstrapConfiguration } from './config/runtime-bootstrap.configuration.js';
import { createSubmissionWorkerConfig } from './judging/submissions/submission-worker.config.js';
import { createSubmissionWorkerRuntimeConfig } from './judging/submissions/submission-worker-runtime.config.js';
import { SubmissionWorkerModule } from './judging/submissions/submission-worker.module.js';
import { ProtectedRuntimeService } from './config/protected-runtime.service.js';

const configuration = await loadBootstrapConfiguration('SUBMISSION_WORKER');
if (configuration.stage41)
  throw new Error(
    'Stage 4.1 Run Code authorization cannot start a submission worker.',
  );
const config = {
  get: (key: string, fallback: unknown) =>
    configuration.environment[key] ?? fallback,
};
const runtime = createSubmissionWorkerRuntimeConfig(
  config,
  createSubmissionWorkerConfig(config),
);
if (runtime.enabled) {
  const app = await NestFactory.createApplicationContext(
    SubmissionWorkerModule.forRuntime(runtime, undefined, configuration),
  );
  app.enableShutdownHooks();
  console.info(
    JSON.stringify({
      type: 'CODECADENCE_RUNTIME_READINESS',
      ...app.get(ProtectedRuntimeService).readiness(),
    }),
  );
}
