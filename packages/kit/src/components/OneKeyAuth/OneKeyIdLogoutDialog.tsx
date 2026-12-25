import { useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { ICheckedState } from '@onekeyhq/components';
import { Checkbox, Dialog } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IIdentityExitPlan,
  IIdentityExitReceipt,
} from '@onekeyhq/shared/types/prime/identityExitTypes';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { useKeylessSunsetConfig } from '../KeylessWallet/useKeylessWallet';

import {
  getOneKeyIdLogoutDialogContent,
  getRetiredKeylessRemovalCopy,
} from './oneKeyIdLogoutDialogContent';

export type IReadyIdentityExitPlan = Extract<
  IIdentityExitPlan,
  { status: 'ready' }
>;

export type IOneKeyIdLogoutDialogResult =
  | {
      status: 'completed';
      receipt: Extract<IIdentityExitReceipt, { status: 'completed' }>;
    }
  | {
      status: 'cancelled';
      reason: 'dismissed' | 'alreadyShowing';
    }
  | {
      status: 'blocked';
      message: string;
    };

type IOneKeyIdLogoutDialogOptions = {
  plan: IReadyIdentityExitPlan;
  confirmButtonTestID?: string;
  beforeExecute?: () => void | Promise<void>;
};

export async function executeIdentityExitPlan(
  plan: IReadyIdentityExitPlan,
): Promise<IIdentityExitReceipt> {
  return backgroundApiProxy.serviceIdentityExit.executeIdentityExit({
    planId: plan.planId,
    acknowledgement:
      plan.confirmation.type === 'keylessRemovalAcknowledgement'
        ? 'keylessWalletRemoval'
        : 'oneKeyIdLogout',
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return String(error || 'Identity exit failed.');
}

function logIdentityExitError(error: unknown) {
  if (process.env.NODE_ENV === 'production') {
    return;
  }

  // Keep the original Error object so the browser console preserves its stack.
  // eslint-disable-next-line no-console
  console.error('[IdentityExit] execution failed', error);
}

function OneKeyIdLogoutDialogContent({
  plan,
  confirmText,
  confirmButtonTestID,
  isKeylessRetired,
  beforeExecute,
  onExecutionStarted,
  onCancel,
  onResult,
}: {
  plan: IReadyIdentityExitPlan;
  confirmText: string;
  confirmButtonTestID?: string;
  isKeylessRetired?: boolean;
  beforeExecute?: () => void | Promise<void>;
  onExecutionStarted: () => void;
  onCancel: () => void;
  onResult: (
    result: Exclude<IOneKeyIdLogoutDialogResult, { status: 'cancelled' }>,
    close: (extra?: { flag?: string }) => Promise<void> | void,
  ) => Promise<void>;
}) {
  const intl = useIntl();
  const [acknowledged, setAcknowledged] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const executionStartedRef = useRef(false);
  const requiresAcknowledgement =
    plan.confirmation.type === 'keylessRemovalAcknowledgement';

  const handleChange = useCallback((checked: ICheckedState) => {
    setAcknowledged(Boolean(checked));
  }, []);

  return (
    <>
      {requiresAcknowledgement ? (
        <Checkbox
          testID="account-manager-is-confirm-disabled-checkbox"
          value={acknowledged}
          disabled={isExecuting}
          onChange={handleChange}
          label={
            isKeylessRetired
              ? getRetiredKeylessRemovalCopy(intl.locale).checkboxLabel
              : intl.formatMessage({
                  id: ETranslations.log_out_wallet_checkbox_label,
                })
          }
        />
      ) : null}
      <Dialog.Footer
        showCancelButton
        onConfirmText={confirmText}
        cancelButtonProps={{ disabled: isExecuting }}
        confirmButtonProps={{
          disabled: isExecuting || (requiresAcknowledgement && !acknowledged),
          testID: confirmButtonTestID,
          ...(requiresAcknowledgement
            ? { variant: 'destructive' as const }
            : {}),
        }}
        onCancel={() => {
          if (!executionStartedRef.current) {
            onCancel();
          }
        }}
        onConfirm={async ({ preventClose, close }) => {
          preventClose();
          if (executionStartedRef.current) {
            return;
          }
          executionStartedRef.current = true;
          onExecutionStarted();
          setIsExecuting(true);
          try {
            await beforeExecute?.();
            const receipt = await executeIdentityExitPlan(plan);
            if (receipt.status === 'completed') {
              await onResult({ status: 'completed', receipt }, close);
              return;
            }
            if (receipt.status === 'cancelled') {
              onCancel();
              return;
            }
            await onResult(
              { status: 'blocked', message: receipt.message },
              close,
            );
          } catch (error) {
            logIdentityExitError(error);
            await onResult(
              { status: 'blocked', message: getErrorMessage(error) },
              close,
            );
          }
        }}
      />
    </>
  );
}

let isOneKeyIdLogoutDialogShowing = false;

export function useShowOneKeyIdLogoutDialog() {
  const intl = useIntl();
  const { phase } = useKeylessSunsetConfig();
  const isKeylessRetired = phase === EKeylessSunsetPhase.Retired;

  return useCallback(
    async ({
      plan,
      confirmButtonTestID,
      beforeExecute,
    }: IOneKeyIdLogoutDialogOptions): Promise<IOneKeyIdLogoutDialogResult> => {
      if (isOneKeyIdLogoutDialogShowing) {
        return { status: 'cancelled', reason: 'alreadyShowing' };
      }
      isOneKeyIdLogoutDialogShowing = true;
      const content = getOneKeyIdLogoutDialogContent({
        intl,
        plan,
        isKeylessRetired,
      });

      try {
        return await new Promise<IOneKeyIdLogoutDialogResult>((resolve) => {
          let isSettled = false;
          let pendingBusinessResult:
            | Exclude<IOneKeyIdLogoutDialogResult, { status: 'cancelled' }>
            | undefined;
          let executionStarted = false;
          const dialogInstanceRef: {
            current?: ReturnType<typeof Dialog.show>;
          } = {};
          const settleOnce = (result: IOneKeyIdLogoutDialogResult) => {
            if (!isSettled) {
              isSettled = true;
              resolve(result);
            }
          };
          const closeWithResult = async (
            result: Exclude<
              IOneKeyIdLogoutDialogResult,
              { status: 'cancelled' }
            >,
            close: (extra?: { flag?: string }) => Promise<void> | void,
          ) => {
            pendingBusinessResult = result;
            try {
              await close({ flag: result.status });
            } finally {
              settleOnce(result);
            }
          };
          const cancelAndClose = async () => {
            if (pendingBusinessResult) {
              return;
            }
            try {
              await dialogInstanceRef.current?.close({ flag: 'cancelled' });
            } finally {
              settleOnce({ status: 'cancelled', reason: 'dismissed' });
            }
          };

          const dialogInstance = Dialog.show({
            icon: content.icon,
            tone: content.tone,
            title: content.title,
            description: content.description,
            showExitButton: false,
            dismissOnOverlayPress: false,
            disableDrag: true,
            disableSystemClose: true,
            onClose: () => {
              if (!executionStarted || pendingBusinessResult) {
                isOneKeyIdLogoutDialogShowing = false;
              }
              if (!pendingBusinessResult && !executionStarted) {
                settleOnce({ status: 'cancelled', reason: 'dismissed' });
              }
            },
            renderContent: (
              <OneKeyIdLogoutDialogContent
                plan={plan}
                confirmText={content.confirmText}
                confirmButtonTestID={confirmButtonTestID}
                isKeylessRetired={isKeylessRetired}
                beforeExecute={beforeExecute}
                onExecutionStarted={() => {
                  executionStarted = true;
                }}
                onCancel={() => void cancelAndClose()}
                onResult={closeWithResult}
              />
            ),
          });
          dialogInstanceRef.current = dialogInstance;
        });
      } finally {
        isOneKeyIdLogoutDialogShowing = false;
      }
    },
    [intl, isKeylessRetired],
  );
}
