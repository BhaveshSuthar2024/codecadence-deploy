import { Global, Module, type DynamicModule } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProtectedRuntimeService } from './protected-runtime.service.js';
import type { RuntimeConfiguration } from './runtime-configuration.js';
import { ExecutionControlController } from './execution-control.controller.js';

@Global()
@Module({})
export class ProtectedRuntimeModule {
  static forRoot(snapshot: RuntimeConfiguration): DynamicModule {
    return {
      module: ProtectedRuntimeModule,
      controllers: snapshot.role === 'API' ? [ExecutionControlController] : [],
      providers: [
        {
          provide: ProtectedRuntimeService,
          inject: [DataSource],
          useFactory: (database: DataSource) =>
            new ProtectedRuntimeService(snapshot, database),
        },
      ],
      exports: [ProtectedRuntimeService],
    };
  }
}
