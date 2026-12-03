import type { ITotpHardwareErrorInfo } from './ServiceHardwareTotpManager';

export class HardwareTotpError extends Error {
  readonly info: ITotpHardwareErrorInfo;

  constructor(info: ITotpHardwareErrorInfo) {
    super(info.message);
    this.name = 'HardwareTotpError';
    this.info = info;
  }
}
