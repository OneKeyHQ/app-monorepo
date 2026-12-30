import type { ReactNode } from 'react';

import type { IAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

export type ISwapAmountKeypadProps = {
  // Up while the pay amount holds the focus
  visible: boolean;
  token?: ISwapToken;
  value: string;
  editor?: IAmountEditor;
  onChange: (value: string) => void;
  // A key the amount refused
  onReject: () => void;
  disabled?: boolean;
  stagesDisabled?: boolean;
  onSelectStage?: (stage: number) => void;
};

// The in-app keypad is for phones and tablets (SwapAmountKeypad.native.tsx)
export function SwapAmountKeypad(_props: ISwapAmountKeypadProps) {
  return null;
}

export type ISwapKeypadFormProps = {
  enabled?: boolean;
  orderType: ReactNode;
  children: ReactNode;
};

export function SwapKeypadForm({ orderType, children }: ISwapKeypadFormProps) {
  return (
    <>
      {orderType}
      {children}
    </>
  );
}
