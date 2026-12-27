import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';
import { loadBootstrapConfiguration } from './config/runtime-bootstrap.configuration.js';
import { runExecutionStartupPreflight } from './config/execution-integration-preflight.js';
import { writeExecutionReadiness } from './config/execution-readiness.js';
import { ProtectedRuntimeService } from './config/protected-runtime.service.js';

const configuration = await loadBootstrapConfiguration('RUN_WORKER');
const stage41 = configuration.stage41
  ? await runExecutionStartupPreflight(configuration.raw)
  : undefined;
const app = await NestFactory.createApplicationContext(
  stage41
    ? WorkerModule.withStartupAuthorization(stage41, configuration)
    : WorkerModule.forRuntime(configuration),
);
app.enableShutdownHooks();
if (!stage41)
  console.info(
    JSON.stringify({
      type: 'CODECADENCE_RUNTIME_READINESS',
      ...app.get(ProtectedRuntimeService).readiness(),
    }),
  );
if (stage41)
  await writeExecutionReadiness(
    'worker',
    stage41,
    configuration.environment.EXECUTION_INTEGRATION_READINESS_DIR,
    configuration.environment.EXECUTION_INTEGRATION_LAUNCH_ID,
    configuration.environment.EXECUTION_INTEGRATION_MANIFEST_PATH,
  );
