import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import type { ICheckedState } from '@onekeyhq/components';
import { Checkbox, Dialog, Stack } from '@onekeyhq/components';
import type { IEncodedTx } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import { markTxFeeOverflowConfirmOpen } from './txFeeOverflowConfirmPresence';

function ExtremelyHighFeeDialogContent({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const intl = useIntl();
  const [checkState, setCheckState] = useState(false as ICheckedState);

  return (
    <>
      <Stack>
        <Checkbox
          testID="verify-tx-fee-checkbox"
          value={checkState}
          label={intl.formatMessage({
            id: ETranslations.fee_alert_dialog_checkbox_label,
          })}
          onChange={setCheckState}
        />
      </Stack>
      <Dialog.Footer
        tone="destructive"
        confirmButtonProps={{
          testID: 'verify-tx-fee-confirm-btn',
          disabled: !checkState,
        }}
        cancelButtonProps={{
          testID: 'verify-tx-fee-cancel-btn',
        }}
        onCancel={onCancel}
        onConfirm={onConfirm}
        onConfirmText={intl.formatMessage({
          id: ETranslations.global_continue,
        })}
      />
    </>
  );
}

type IFeeInfoPreCheckParams = {
  accountId: string;
  networkId: string;
  encodedTx: IEncodedTx;
  feeAmount: string;
  feeSymbol: string;
};

function usePreCheckFeeInfo() {
  const intl = useIntl();
  const checkFeeInfoVerdict = useCallback(
    async ({
      accountId,
      networkId,
      feeAmount,
      feeSymbol,
      encodedTx,
    }: IFeeInfoPreCheckParams) => {
      const { serviceSend, serviceAccount } = backgroundApiProxy;
      const accountAddress = await serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });
      return serviceSend.preCheckFeeInfoVerdict({
        encodedTx,
        feeAmount,
        feeTokenSymbol: feeSymbol,
        networkId,
        accountAddress,
      });
    },
    [],
  );
  // A check that didn't finish shows the fee alert by default.
  const checkFeeInfoIsOverflow = useCallback(
    async (params: IFeeInfoPreCheckParams) =>
      (await checkFeeInfoVerdict(params)) !== 'normal',
    [checkFeeInfoVerdict],
  );

  const showFeeInfoOverflowConfirm = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        // Published for flows that keep their own sheet up during a
        // transaction (the WalletConnect Pay sheet steps aside for it on
        // native, see txFeeOverflowConfirmPresence). Cleared on every way
        // the dialog can settle; the mark tolerates the button and onClose
        // both firing.
        const markClosed = markTxFeeOverflowConfirmOpen();
        const settle = (isConfirmed: boolean) => {
          markClosed();
          resolve(isConfirmed);
        };
        Dialog.show({
          tone: 'destructive',
          icon: 'ErrorOutline',
          title: intl.formatMessage({
            id: ETranslations.fee_alert_dialog_title,
          }),
          description: intl.formatMessage({
            id: ETranslations.fee_alert_dialog_description,
          }),
          onClose: () => settle(false),
          renderContent: (
            <ExtremelyHighFeeDialogContent
              onConfirm={() => settle(true)}
              onCancel={() => settle(false)}
            />
          ),
        });
      }),
    [intl],
  );

  return {
    checkFeeInfoVerdict,
    checkFeeInfoIsOverflow,
    showFeeInfoOverflowConfirm,
  };
}

export { usePreCheckFeeInfo };
