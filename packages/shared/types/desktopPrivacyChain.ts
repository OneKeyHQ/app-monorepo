export const desktopPrivacyChainChannel = {
  connectPort: 'privacy-chain/connect-port',
  portReady: 'privacy-chain/port-ready',
  serviceExited: 'privacy-chain/service-exited',
} as const;

export type IPrivacyChainDomain =
  | 'zcash-runtime'
  | 'zcash-keys'
  | 'monero-runtime';

export type IPrivacyChainResetTarget =
  | 'zcash-runtime'
  | 'monero-runtime'
  | 'all';

export type IPrivacyChainPriority = 'background' | 'utility' | 'userInitiated';

export type IPrivacyChainConfigureOptions = {
  proxyUrl?: string | null;
  maxProvingThreads?: number;
};

export type IPrivacyChainPowerPolicy = {
  proxyUrl?: string | null;
  maxProvingThreads?: number;
  scanThrottleMs?: number;
  paused?: boolean;
};

export type IPrivacyChainNativeResult = {
  ok: boolean;
  jsonResult?: string;
  binaryResult?: ArrayBuffer | Uint8Array;
  errorJson?: string;
};

/**
 * Typed async bridge exposed on `window.desktopApi.privacyChain` via preload
 * (backed by a private `MessageChannelMain` port to the `privacyChain` Electron
 * `utilityProcess` loading `@onekeyfe/electron-privacy-chain`).
 */
export type IDesktopPrivacyChainApi = {
  configure(
    dataDir: string,
    optionsJson: string,
  ): Promise<IPrivacyChainNativeResult>;
  invokeAsync(
    domain: IPrivacyChainDomain,
    method: string,
    argsJson: string,
    binaryInputs: Uint8Array[],
    priority: IPrivacyChainPriority,
  ): Promise<IPrivacyChainNativeResult>;
  cancelAll(target: IPrivacyChainResetTarget): Promise<void>;
  resetRuntime(target: IPrivacyChainResetTarget): Promise<void>;
  setPowerPolicy(policyJson: string): Promise<IPrivacyChainNativeResult>;
};
