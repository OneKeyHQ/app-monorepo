import { useContext, useLayoutEffect } from 'react';

import { Form } from '../../forms/Form';
import { useForm } from '../../hooks/useForm';

import { DialogContext } from './context';

import type { IDialogFormProps } from './type';

export function DialogForm({ formProps, children }: IDialogFormProps) {
  const form = useForm(formProps);
  const { dialogInstance } = useContext(DialogContext);
  useLayoutEffect(() => {
    const formRef = dialogInstance?.ref;
    if (!formRef) {
      return;
    }

    const registerForm =
      dialogInstance.registerForm ??
      ((nextForm: typeof formRef.current) => {
        formRef.current = nextForm;
      });
    // A lazy form can appear or be replaced after the footer has mounted.
    registerForm(form);
    return () => {
      // A replacement form may already own the registration.
      if (formRef.current === form) {
        registerForm(undefined);
      }
    };
  }, [dialogInstance, form]);
  return <Form form={form}>{children}</Form>;
}

export const DialogFormField = Form.Field;

export function preloadDialogForm() {
  const preload = (Form as typeof Form & { preload?: () => Promise<unknown> })
    .preload;
  return preload?.() ?? Promise.resolve();
}
