export interface IBootRecoveryLayoutEvent {
  nativeEvent: {
    layout: {
      width: number;
      height: number;
    };
  };
}

export interface IUseIOSBootRecoveryMainUILayoutParams {
  source: string;
  enabled?: boolean;
  canReport?: boolean;
}

export function useIOSBootRecoveryMainUILayout(
  _params: IUseIOSBootRecoveryMainUILayoutParams,
): ((event: IBootRecoveryLayoutEvent) => void) | undefined {
  return undefined;
}
