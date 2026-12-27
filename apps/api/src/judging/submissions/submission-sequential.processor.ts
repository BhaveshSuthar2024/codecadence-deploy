import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import { SubmissionWorkerPersistence } from './submission-worker.persistence.js';
import {
  SUBMISSION_EXECUTION_PROVIDER,
  type SubmissionExecutionProvider,
} from './submission-execution-provider.js';
import type {
  SubmissionProcessingContext,
  SubmissionProcessingImplementation,
} from './submission-processing.contract.js';
import {
  AMBIGUITY_WINDOW_MS,
  type AttemptIdentity,
  type CurrentExecution,
  type JudgingResult,
  type SenderIdentity,
} from './submission-judging.contract.js';

const committed = (result: JudgingResult<unknown>) =>
  result.kind === 'CONFIRMED' || result.kind === 'EXISTING';
/** One test at a time. Every advance is recovered from PostgreSQL, never local counters. */
@Injectable()
export class SequentialSubmissionProcessor implements SubmissionProcessingImplementation {
  readonly kind = 'JUDGING' as const;
  readonly implementationId = 'sequential-stdio-v1';
  constructor(
    private readonly persistence: SubmissionWorkerPersistence,
    @Inject(SUBMISSION_EXECUTION_PROVIDER)
    private readonly provider: SubmissionExecutionProvider,
  ) {}

  async process(
    context: SubmissionProcessingContext,
  ): ReturnType<SubmissionProcessingImplementation['process']> {
    let deadline = Infinity;
    const pollFailures = new Map<string, number>();
    let pendingAttempt: string | null = null;
    let pendingStatus: 1 | 2 | null = null;
    let pendingSince = 0;
    try {
      while (!context.signal.aborted) {
        const loaded = await this.persistence.loadCurrentExecution(
          context.claim,
        );
        if (loaded.kind === 'FINALIZATION_REQUIRED') {
          const { reason, ordinal, code } = loaded.requirement;
          const saved = await this.persistence.requestFinalization(
            context.claim,
            { reason, ordinal, code },
          );
          return saved.kind === 'FINALIZATION_REQUIRED'
            ? saved
            : { kind: 'DEFERRED' };
        }
        if (loaded.kind !== 'CONFIRMED' && loaded.kind !== 'EXISTING')
          return { kind: 'DEFERRED' };
        const plan = loaded.value;
        deadline = Math.min(
          deadline,
          Date.now() +
            plan.processingDeadlineAt.getTime() -
            plan.databaseNow.getTime(),
        );
        if (Date.now() >= deadline || !(await context.confirmAuthority()))
          return { kind: 'DEFERRED' };
        const a = plan.attempt;
        if (!a) {
          if (
            !committed(
              await this.persistence.prepareAttempt(context.claim, {
                ordinal: plan.ordinal,
                preparationId: randomUUID(),
                providerAttemptId: randomUUID(),
              }),
            )
          )
            return { kind: 'DEFERRED' };
          continue;
        }
        const identity: AttemptIdentity = {
          submissionId: context.claim.submissionId,
          ordinal: plan.ordinal,
          attemptId: a.id,
          providerAttemptId: a.provider_attempt_id,
        };
        if (a.state === 'NOT_SENT') {
          const replacement = await this.persistence.retireNotSentAndPrepare(
            context.claim,
            {
              ...identity,
              preparationId: randomUUID(),
              replacementProviderAttemptId: randomUUID(),
            },
          );
          if (replacement.kind === 'ATTEMPTS_EXHAUSTED') {
            if (
              !committed(
                await this.persistence.commitSystemFailure(context.claim, {
                  ...identity,
                  code: 'TEST_ATTEMPT_BUDGET_EXHAUSTED',
                }),
              )
            )
              return { kind: 'DEFERRED' };
          } else if (!committed(replacement)) return { kind: 'DEFERRED' };
          continue;
        }
        if (a.state === 'PREPARED') {
          if (!(await this.transmit(context, plan, identity, deadline)))
            return { kind: 'DEFERRED' };
          continue;
        }
        if (a.state === 'POTENTIALLY_ACCEPTED' || a.state === 'AMBIGUOUS') {
          const observation = await this.persistence.recordAmbiguousAcceptance(
            context.claim,
            identity,
          );
          // A late, non-resumable reference remains evidence; it must not restart polling.
          const until = a.intent_authorized_at
            ? Math.min(
                a.intent_authorized_at.getTime() + AMBIGUITY_WINDOW_MS,
                plan.processingDeadlineAt.getTime(),
              )
            : null;
          if (until === null) return { kind: 'DEFERRED' };
          const expired = until <= plan.databaseNow.getTime();
          if (expired) {
            if (
              !committed(
                await this.persistence.commitSystemFailure(context.claim, {
                  ...identity,
                  code: 'ACCEPTANCE_UNRESOLVED',
                }),
              )
            )
              return { kind: 'DEFERRED' };
          } else {
            if (
              !committed(observation) &&
              !(a.state === 'AMBIGUOUS' && a.provider_submission_reference)
            )
              return { kind: 'DEFERRED' };
            await pause(
              Math.min(
                250,
                until - plan.databaseNow.getTime(),
                deadline - Date.now(),
              ),
              undefined,
              { signal: context.signal },
            );
          }
          continue;
        }
        if (
          a.state !== 'REFERENCE_PERSISTED' ||
          !a.provider_submission_reference
        )
          return { kind: 'DEFERRED' };
        const result = await this.provider.observe(
          a.provider_submission_reference,
          context.signal,
          deadline,
        );
        if (context.signal.aborted || !(await context.confirmAuthority()))
          return { kind: 'DEFERRED' };
        if (result.kind === 'TERMINAL') {
          const saved = await this.persistence.commitTerminalResult(
            context.claim,
            {
              ...identity,
              reference: a.provider_submission_reference,
              evidence: result,
            },
          );
          if (!committed(saved)) {
            if (
              saved.kind !== 'INTEGRITY_CONFLICT' ||
              saved.code !== 'TERMINAL_EVIDENCE_INVALID' ||
              !committed(
                await this.persistence.commitSystemFailure(context.claim, {
                  ...identity,
                  code: 'PROVIDER_TERMINAL_INVALID',
                }),
              )
            )
              return { kind: 'DEFERRED' };
          }
          pollFailures.delete(a.id);
        } else if (result.kind === 'NONTERMINAL') {
          pollFailures.delete(a.id);
          // Retain fast observation for ordinary short tests and state progress.
          // Only sustained pending work backs off; every poll still reloads and
          // revalidates PostgreSQL authority. Never back off near the deadline.
          if (
            pendingAttempt !== a.id ||
            pendingStatus !== result.providerStatusId
          )
            pendingSince = Date.now();
          pendingAttempt = a.id;
          pendingStatus = result.providerStatusId;
          const pendingDelayMs =
            Date.now() - pendingSince < 1000 || deadline - Date.now() <= 1000
              ? 250
              : 500;
          await pause(
            Math.min(pendingDelayMs, deadline - Date.now()),
            undefined,
            {
              signal: context.signal,
            },
          );
        } else if (result.kind === 'POLL_RETRYABLE') {
          pendingAttempt = null;
          const failures = (pollFailures.get(a.id) ?? 0) + 1;
          pollFailures.set(a.id, failures);
          if (failures >= 5) {
            if (
              !committed(
                await this.persistence.commitSystemFailure(context.claim, {
                  ...identity,
                  code: 'PROVIDER_POLL_RETRY_EXHAUSTED',
                }),
              )
            )
              return { kind: 'DEFERRED' };
          } else
            await pause(
              Math.min(2000, 250 * 2 ** (failures - 1), deadline - Date.now()),
              undefined,
              { signal: context.signal },
            );
        } else if (result.kind === 'CANCELLED') return { kind: 'DEFERRED' };
        else if (
          !committed(
            await this.persistence.commitSystemFailure(context.claim, {
              ...identity,
              code:
                result.kind === 'INVALID_RESPONSE'
                  ? 'PROVIDER_OUTPUT_INVALID'
                  : 'PROVIDER_POLL_FAILURE',
            }),
          )
        )
          return { kind: 'DEFERRED' };
      }
    } catch {
      // A thrown transport/database outcome never establishes non-transmission.
      // Durable intent/reference and the current claim remain available to recovery.
    }
    return { kind: 'DEFERRED' };
  }

  private async transmit(
    context: SubmissionProcessingContext,
    plan: CurrentExecution,
    identity: AttemptIdentity,
    deadline: number,
  ): Promise<boolean> {
    const request = this.provider.prepare(plan.execution);
    if (request.kind !== 'PREPARED')
      return committed(
        await this.persistence.commitSystemFailure(context.claim, {
          ...identity,
          code: 'PROVIDER_PREPARATION_INVALID',
        }),
      );
    const sender: SenderIdentity = {
      ...identity,
      senderToken: context.claim.token,
      senderVersion: context.claim.version,
    };
    const result = await request.transmit(
      context,
      identity.attemptId,
      deadline,
      sender,
    );
    if (result.kind === 'REFERENCE_ACQUIRED') {
      const normal = await this.persistence.persistProviderReference(
        context.claim,
        { ...sender, reference: result.reference },
      );
      if (
        committed(normal) &&
        'value' in normal &&
        normal.value.resumable &&
        !result.authorityUncertain &&
        !context.signal.aborted
      )
        return true;
      // This exception to ordinary fencing preserves exact sender evidence only.
      await this.persistence.handoffLateReference({
        ...sender,
        reference: result.reference,
      });
      return false;
    }
    if (result.kind === 'NOT_TRANSMITTED')
      return committed(
        await this.persistence.recordNotTransmitted(
          context.claim,
          result.evidence,
        ),
      );
    if (result.kind === 'AMBIGUOUS_ACCEPTANCE')
      return committed(
        await this.persistence.recordAmbiguousAcceptance(
          context.claim,
          identity,
        ),
      );
    return false;
  }
}
