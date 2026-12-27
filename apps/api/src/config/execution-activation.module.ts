import { DynamicModule, Module } from '@nestjs/common';

import {
  EXECUTION_STARTUP_AUTHORIZATION,
  ExecutionActivationPolicy,
  type ExecutionStartupAuthorization,
} from './execution-activation.policy.js';

@Module({})
export class ExecutionActivationModule {
  static forRoot(
    authorization: ExecutionStartupAuthorization,
  ): DynamicModule {
    return {
      module: ExecutionActivationModule,
      global: true,
      providers: [
        {
          provide: EXECUTION_STARTUP_AUTHORIZATION,
          useValue: authorization,
        },
        {
          provide: ExecutionActivationPolicy,
          inject: [EXECUTION_STARTUP_AUTHORIZATION],
          useFactory: (value: ExecutionStartupAuthorization) =>
            new ExecutionActivationPolicy(value),
        },
      ],
      exports: [ExecutionActivationPolicy],
    };
  }
}
