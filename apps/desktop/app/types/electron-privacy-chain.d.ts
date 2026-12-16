declare module '@onekeyfe/electron-privacy-chain' {
  export type PrivacyChainInvokeResult = {
    ok: boolean;
    jsonResult?: string;
    binaryResult?: Buffer;
    errorJson?: string;
  };

  export function isSupportedPlatform(): boolean;
  export function resolveBinaryPath(): string;
  export function configure(
    dataDir: string,
    optionsJson?: string,
  ): PrivacyChainInvokeResult;
  export function invokeSync(
    domain: string,
    method: string,
    argsJson?: string,
    binaryInputs?: Uint8Array[],
  ): PrivacyChainInvokeResult;
  export function invokeAsync(
    domain: string,
    method: string,
    argsJson?: string,
    binaryInputs?: Uint8Array[],
    priority?: string,
  ): Promise<PrivacyChainInvokeResult>;
  export function cancelAll(target?: string): Promise<void>;
  export function resetRuntime(target?: string): Promise<void>;
  export function setPowerPolicy(policyJson?: string): PrivacyChainInvokeResult;
  export function handleMemoryWarning(): void;
}
