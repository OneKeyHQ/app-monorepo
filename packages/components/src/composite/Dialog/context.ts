import { createContext } from 'react';

import type { IDialogContextType } from './type';

export const DialogContext = createContext<IDialogContextType>(
  {} as IDialogContextType,
);

// True while the dialog renders as a bottom sheet rather than a centered card.
export const DialogSheetPresentationContext = createContext(false);
