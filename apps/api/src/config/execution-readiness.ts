import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ExecutionStartupAuthorization } from './execution-activation.policy.js';

export interface ExecutionReadinessEvidence {
  version: 1;
  role: 'api' | 'worker';
  pid: number;
  launchId: string;
  mode: 'PROTECTED_INTEGRATION_VERIFIED';
  manifestSha256: string;
}

export async function writeExecutionReadiness(
  role: 'api' | 'worker',
  authorization: ExecutionStartupAuthorization,
  directory: string,
  launchId: string,
  manifestPath: string,
): Promise<void> {
  if (authorization.mode !== 'PROTECTED_INTEGRATION_VERIFIED')
    throw new Error('Readiness evidence requires verified integration authorization.');
  const manifest = await readFile(manifestPath);
  const evidence: ExecutionReadinessEvidence = {
    version: 1,
    role,
    pid: process.pid,
    launchId,
    mode: authorization.mode,
    manifestSha256: createHash('sha256').update(manifest).digest('hex'),
  };
  await mkdir(directory, { recursive: true });
  const target = join(directory, `${role}.ready.json`);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(evidence), { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, target);
}
