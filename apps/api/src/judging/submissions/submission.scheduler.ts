import {
  Injectable,
  Logger,
  Optional,
  type OnApplicationBootstrap,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import { SubmissionDispatchService } from './submission-dispatch.service.js';
import { SubmissionReconciliationService } from './submission-reconciliation.service.js';
import { createSubmissionStartupConfig } from './submission-startup.config.js';

/** A single serial loop per API process; services retain durable cross-process claims. */
@Injectable()
export class SubmissionScheduler
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private stopped = false;
  private started = false;
  private nextDispatch = 0;
  private nextRecovery = 0;
  private lastWarning = 0;
  private settings: ReturnType<typeof createSubmissionStartupConfig>;
  constructor(
    config: ConfigService,
    private readonly dispatch: SubmissionDispatchService,
    private readonly recovery: SubmissionReconciliationService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {
    this.settings = createSubmissionStartupConfig(config);
  }
  async onApplicationBootstrap() {
    if (this.started) return;
    this.started = true;
    if (this.runtime) {
      if (this.settings.dispatch)
        await this.runtime.startWhenAuthorized('SUBMIT_DISPATCH', () =>
          this.schedule(0),
        );
      if (this.settings.reconciliation)
        await this.runtime.startWhenAuthorized('SUBMIT_RECOVER', () =>
          this.schedule(0),
        );
    } else if (this.settings.dispatch || this.settings.reconciliation) {
      if (process.env.NODE_ENV !== 'test')
        throw new Error('Submission scheduler authorization is unavailable.');
      this.schedule(0);
    }
  }
  private schedule(delay: number) {
    if (this.stopped || this.timer || this.running) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.stopped) return;
      this.running = this.cycle().finally(() => {
        this.running = undefined;
        this.schedule(
          Math.min(
            this.settings.dispatch ? this.settings.dispatchIntervalMs : 60000,
            this.settings.reconciliation
              ? this.settings.reconciliationIntervalMs
              : 60000,
          ),
        );
      });
    }, delay);
    this.timer.unref();
  }
  private async cycle() {
    for (const [enabled, due, run, advance] of [
      [
        this.settings.dispatch,
        this.nextDispatch,
        () => this.dispatch.dispatchOnce(),
        () => {
          this.nextDispatch = Date.now() + this.settings.dispatchIntervalMs;
        },
      ],
      [
        this.settings.reconciliation,
        this.nextRecovery,
        () => this.recovery.reconcileOnce(),
        () => {
          this.nextRecovery =
            Date.now() + this.settings.reconciliationIntervalMs;
        },
      ],
    ] as const) {
      if (this.stopped) return;
      if (!enabled || Date.now() < due) continue;
      try {
        await run();
      } catch {
        if (Date.now() - this.lastWarning >= 30000) {
          this.lastWarning = Date.now();
          new Logger('SubmissionScheduler').warn(
            'Submission background cycle could not complete; recovery will retry.',
          );
        }
      } finally {
        advance();
      }
    }
  }
  async beforeApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.dispatch.stop();
    this.recovery.stop();
    if (!this.running) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.running,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 30000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
