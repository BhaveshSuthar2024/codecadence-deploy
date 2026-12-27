import {
  Injectable,
  Logger,
  Optional,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ExecutionReconciliationService } from './execution-reconciliation.service.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';

@Injectable()
export class ExecutionReconciliationScheduler
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(ExecutionReconciliationScheduler.name);
  private readonly stop = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;

  constructor(
    private readonly config: ConfigService,
    private readonly reconciliation: ExecutionReconciliationService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.runtime) {
      await this.runtime.startWhenAuthorized('RUN_RECOVER', () =>
        this.schedule(),
      );
      return;
    }
    const enabled = this.activation
      ? this.activation.isProtected
      : this.config.get<string>('NODE_ENV') === 'test' &&
        this.config.get<boolean>(
          'EXECUTION_PROTECTED_ENQUEUE_ENABLED',
          false,
        ) === true;
    if (!enabled) return;
    this.schedule();
  }

  private schedule(): void {
    if (this.stop.signal.aborted || this.timer || this.running) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        if (this.stop.signal.aborted) return;
        this.running = this.reconciliation
          .runBatch(this.stop.signal)
          .catch(() =>
            this.logger.warn('Execution reconciliation scan did not complete.'),
          )
          .finally(() => {
            this.running = undefined;
            this.schedule();
          });
      },
      this.config.get<number>('EXECUTION_RECONCILIATION_INTERVAL_MS', 5000),
    );
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stop.abort();
    clearTimeout(this.timer);
    // The active lanes stop admitting new work. An unresponsive database or
    // client must not keep the application alive indefinitely.
    if (!this.running) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.running,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 15000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
