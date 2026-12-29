import { createContext } from 'react';

import type { IDialogContextType } from './type';

export const DialogContext = createContext<IDialogContextType>(
  {} as IDialogContextType,
);

export interface IDialogSheetLayout {
  /** True while the dialog renders as a bottom sheet rather than a centered card. */
  isSheet: boolean;
  /** The sheet's height cap; content beyond it is clipped, not scrolled. */
  maxHeight?: number;
  /** Laid-out height of the sheet's content, chrome included (0 until measured). */
  bodyHeight: number;
}

export const DialogSheetPresentationContext = createContext<IDialogSheetLayout>(
  { isSheet: false, bodyHeight: 0 },
);
