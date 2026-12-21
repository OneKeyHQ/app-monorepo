export interface IBootRecoveryLayoutEvent {
  nativeEvent: {
    layout: {
      width: number;
      height: number;
    };
  };
}

export interface IBootRecoveryFocusNavigation {
  isFocused?: () => boolean;
  addListener?: (type: 'focus' | 'blur', callback: () => void) => () => void;
}

export interface IUseIOSBootRecoveryMainUILayoutParams {
  source: string;
  enabled?: boolean;
  canReport?: boolean;
  navigation?: IBootRecoveryFocusNavigation;
}

export function useIOSBootRecoveryMainUILayout(
  _params: IUseIOSBootRecoveryMainUILayoutParams,
): ((event: IBootRecoveryLayoutEvent) => void) | undefined {
  return undefined;
}
