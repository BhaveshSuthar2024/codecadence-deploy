import {
  Body,
  Controller,
  Get,
  Post,
  Headers,
  Header,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ProtectedRuntimeService } from './protected-runtime.service.js';
import { boundedRuntimeOperation } from './runtime-resource.verifier.js';

@Controller('internal/execution-control')
export class ExecutionControlController {
  constructor(private readonly runtime: ProtectedRuntimeService) {}
  @Get('status')
  @Header('Cache-Control', 'no-store')
  status(@Headers() headers: Record<string, unknown>) {
    return this.call('status', headers, String(headers['x-cc-body'] ?? ''));
  }
  @Post('close')
  @Header('Cache-Control', 'no-store')
  close(@Headers() headers: Record<string, unknown>, @Body() body: unknown) {
    return this.call('close', headers, JSON.stringify(body));
  }
  private async call(
    action: 'status' | 'close',
    headers: Record<string, unknown>,
    body: string,
  ) {
    try {
      if (body.length > 256) throw new Error();
      return await boundedRuntimeOperation(
        this.runtime.controlRequest(action, headers, body),
        5000,
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'EXECUTION_CONTROL_UNAVAILABLE',
        message: 'Execution control unavailable.',
      });
    }
  }
}
