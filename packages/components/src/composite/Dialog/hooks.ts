import { useCallback, useContext, useMemo } from 'react';

import { DialogContext, DialogSheetPresentationContext } from './context';

import type { IDialogInstance } from './type';

/** Whether the enclosing dialog is presented as a bottom sheet. */
export const useIsDialogSheetPresentation = () =>
  useContext(DialogSheetPresentationContext).isSheet;

/** Height cap and measured content height of the enclosing dialog sheet. */
export const useDialogSheetLayout = () =>
  useContext(DialogSheetPresentationContext);

export const useDialogInstance: () => IDialogInstance = () => {
  const { dialogInstance } = useContext(DialogContext);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const getForm = useCallback(() => dialogInstance.ref.current, []);
  return useMemo(
    () => ({
      close: () => dialogInstance?.close(),
      getForm,
      isExist: () => dialogInstance?.isExist(),
    }),
    [dialogInstance, getForm],
  );
};
