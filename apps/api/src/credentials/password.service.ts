import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

@Injectable()
export class PasswordService {
  private readonly options: argon2.HashOptions = {
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MiB
    timeCost: 2,
    parallelism: 1,
  };

  async hash(password: string): Promise<string> {
    return argon2.hash(password, this.options);
  }

  async verify(passwordHash: string, plainPassword: string): Promise<boolean> {
    return argon2.verify(passwordHash, plainPassword);
  }

  needsRehash(passwordHash: string): boolean {
    return argon2.needsRehash(passwordHash, this.options);
  }

  private readonly dummyHashPromise = argon2.hash(
    'codecadence-dummy-password',
    this.options,
  );

  async verifyDummy(plainPassword: string): Promise<void> {
    await argon2.verify(await this.dummyHashPromise, plainPassword);
  }
}
