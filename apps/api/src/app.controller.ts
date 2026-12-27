import { Controller, Get, Optional } from '@nestjs/common';
import { ProtectedRuntimeService } from './config/protected-runtime.service.js';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
  @Get('health/runtime')
  runtimeReadiness() {
    return (
      this.runtime?.readiness() ?? {
        state: 'DISABLED',
        admission: { run: false, submit: false },
      }
    );
  }
}
