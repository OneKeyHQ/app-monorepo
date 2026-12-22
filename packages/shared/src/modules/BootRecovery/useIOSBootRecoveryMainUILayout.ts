import type { MutableRefObject } from 'react';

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

export interface IBootRecoveryInteractiveOperationController {
  beginInteractiveOperation: (params: { maxDurationMs: number }) => () => void;
}

export interface IUseIOSBootRecoveryMainUILayoutParams {
  source: string;
  enabled?: boolean;
  canReport?: boolean;
  navigation?: IBootRecoveryFocusNavigation;
  operationControllerRef?: MutableRefObject<IBootRecoveryInteractiveOperationController | null>;
}

export function useIOSBootRecoveryMainUILayout(
  _params: IUseIOSBootRecoveryMainUILayoutParams,
): ((event: IBootRecoveryLayoutEvent) => void) | undefined {
  return undefined;
}
