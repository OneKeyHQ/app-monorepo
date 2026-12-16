declare module '@onekeyfe/react-native-privacy-chain' {
  export type PrivacyChainResult = {
    ok: boolean;
    jsonResult?: string;
    binaryResult?: ArrayBuffer;
    errorJson?: string;
  };

  export type ReactNativePrivacyChain = {
    configure(dataDir: string, optionsJson: string): PrivacyChainResult;
    invokeSync(
      domain: string,
      method: string,
      argsJson: string,
      binaryInputs: ArrayBuffer[],
    ): PrivacyChainResult;
    invokeAsync(
      domain: string,
      method: string,
      argsJson: string,
      binaryInputs: ArrayBuffer[],
      priority: string,
    ): Promise<PrivacyChainResult>;
    cancelAll(target: string): Promise<void>;
    resetRuntime(target: string): Promise<void>;
    setPowerPolicy(policyJson: string): PrivacyChainResult;
    getDefaultDataDir(): string;
    getSystemProxyUrl(): string | undefined;
  };

  export function getReactNativePrivacyChain(): ReactNativePrivacyChain;
  export function isPrivacyChainNativeAvailable(): boolean;
}
