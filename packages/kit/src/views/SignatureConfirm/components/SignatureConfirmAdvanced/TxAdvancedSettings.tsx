import { useCallback, useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { isNaN, isNil } from 'lodash';
import { useIntl } from 'react-intl';
import { Keyboard } from 'react-native';

import {
  Button,
  Dialog,
  Form,
  Icon,
  Input,
  YStack,
  useScrollView,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useDecodedTxsAtom,
  useSendSelectedFeeInfoAtom,
  useSignatureConfirmActions,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SignatureConfirmTestIDs } from '../../testIDs';
import { useIsInConfirmSheet } from '../ConfirmSheet/ConfirmSheetHeight';
import { DataViewerPage, DataViewerTab } from '../SignatureConfirmDataViewer';
import {
  SIGNATURE_CONFIRM_TRIGGER_PROPS,
  SignatureConfirmFieldRow,
  SignatureConfirmRow,
} from '../SignatureConfirmPage/SignatureConfirmRow';

import { AdvancedSettings } from './AdvancedSettings';

import type { IntlShape } from 'react-intl';

type IProps = {
  accountId: string;
  networkId: string;
};

const showNonceFaq = (intl: IntlShape) => {
  Dialog.show({
    title: intl.formatMessage({
      id: ETranslations.global_nonce,
    }),
    icon: 'LabOutline',
    description: intl.formatMessage({
      id: ETranslations.global_nonce_faq_desc,
    }),
    showCancelButton: false,
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_ok,
    }),
  });
};

export const showHexDataFaq = (intl: IntlShape) => {
  Dialog.show({
    title: intl.formatMessage({
      id: ETranslations.global_hex_data_default,
    }),
    icon: 'ConsoleOutline',
    description: intl.formatMessage({
      id: ETranslations.global_hex_data_faq_desc,
    }),
    showCancelButton: false,
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_ok,
    }),
  });
};

// The transaction's raw data, as the data viewer's tabs: the transaction with its fee, the decoded ABI, the call's hex.
export function useTxDataGroups({
  accountId,
  networkId,
  isEnabled = true,
}: IProps & { isEnabled?: boolean }) {
  const [unsignedTxs] = useUnsignedTxsAtom();
  const [{ decodedTxs }] = useDecodedTxsAtom();
  const [selectedFee] = useSendSelectedFeeInfoAtom();

  const { result: txContent, isLoading: isTxContentLoading } = usePromiseResult(
    async () => {
      if (!isEnabled || !unsignedTxs || unsignedTxs.length === 0) {
        return '';
      }

      let txString = '';

      for (let i = 0; i < unsignedTxs.length; i += 1) {
        const unsignedTx = unsignedTxs[i];
        const unsignedTxWithFeeInfo =
          await backgroundApiProxy.serviceSend.updateUnsignedTx({
            unsignedTx,
            feeInfo: selectedFee?.feeInfos[i]?.feeInfo,
            networkId,
            accountId,
          });

        const encodedTx = unsignedTxWithFeeInfo.encodedTx as IEncodedTxEvm;

        if (!isNil(encodedTx.nonce)) {
          encodedTx.nonce = `0x${Number(encodedTx.nonce).toString(16)}`;
        }

        try {
          const tx = JSON.stringify(encodedTx, null, 2);
          txString = txString ? `${txString}\n\n${tx}` : tx;
        } catch (_error) {
          // ignore
        }
      }

      return txString;
    },
    [isEnabled, unsignedTxs, selectedFee?.feeInfos, accountId, networkId],
    {
      watchLoading: true,
    },
  );

  const abiContent = useMemo(() => {
    if (!decodedTxs || decodedTxs.length === 0) {
      return '';
    }
    return decodedTxs.reduce((acc, decodedTx) => {
      try {
        const txABI = JSON.stringify(decodedTx.txABI, null, 2);
        return acc ? `${acc}\n\n${txABI}` : txABI;
      } catch {
        return acc;
      }
    }, '');
  }, [decodedTxs]);

  const hexContent = useMemo(() => {
    if (!unsignedTxs || unsignedTxs.length === 0) {
      return '';
    }
    return unsignedTxs.reduce((acc, unsignedTx) => {
      const tx = unsignedTx.encodedTx as IEncodedTxEvm;
      if (tx && tx.data) {
        return acc ? `${acc}\n\n${tx.data}` : tx.data;
      }
      return acc;
    }, '');
  }, [unsignedTxs]);

  return useMemo(
    () => [
      {
        title: 'DATA',
        data: txContent ?? '',
        // Read when the page opens; one that fails shows nothing, as before.
        isLoading: txContent === undefined && isTxContentLoading !== false,
      },
      { title: 'ABI', data: abiContent },
      { title: 'HEX', data: hexContent },
    ],
    [abiContent, hexContent, isTxContentLoading, txContent],
  );
}

// Whether the transaction's nonce can be changed here: the custom nonce setting is on, and the network lets it change.
function useTxNonceEditable({ networkId }: { networkId: string }) {
  const [unsignedTxs] = useUnsignedTxsAtom();
  const [settings] = useSettingsPersistAtom();
  const vaultSettings = usePromiseResult(
    async () =>
      backgroundApiProxy.serviceNetwork.getVaultSettings({ networkId }),
    [networkId],
  ).result;

  const isInternalSwapTx = useMemo(
    () => unsignedTxs.length === 1 && unsignedTxs[0].swapInfo,
    [unsignedTxs],
  );

  const isInternalStakingTx = useMemo(
    () => unsignedTxs.length === 1 && unsignedTxs[0].stakingInfo,
    [unsignedTxs],
  );

  const canEditNonce = useMemo(
    () =>
      !isInternalStakingTx &&
      !isInternalSwapTx &&
      unsignedTxs.length === 1 &&
      !unsignedTxs[0]?.isInternalSwap &&
      vaultSettings?.canEditNonce &&
      settings.isCustomNonceEnabled &&
      !isNil(unsignedTxs[0]?.nonce),
    [
      isInternalStakingTx,
      isInternalSwapTx,
      settings.isCustomNonceEnabled,
      unsignedTxs,
      vaultSettings?.canEditNonce,
    ],
  );
  return { vaultSettings, canEditNonce: Boolean(canEditNonce) };
}

// The transaction's nonce: whether it can be changed here, its current value, the check on a new one, and the form
// that holds it.
function useTxNonce({ accountId, networkId }: IProps) {
  const intl = useIntl();
  const [unsignedTxs] = useUnsignedTxsAtom();
  const { updateTxAdvancedSettings } = useSignatureConfirmActions().current;
  const { vaultSettings, canEditNonce } = useTxNonceEditable({ networkId });

  const currentNonce = new BigNumber(unsignedTxs[0]?.nonce ?? 0).toFixed();

  const form = useForm({
    defaultValues: {
      nonce: currentNonce,
    },
    mode: 'onChange',
    reValidateMode: 'onBlur',
  });

  const handleValidateNonce = useCallback(
    async (value: string) => {
      if (value === '') {
        return true;
      }

      const nonceBN = new BigNumber(value ?? 0);
      if (nonceBN.isLessThan(currentNonce)) {
        return intl.formatMessage({
          id: ETranslations.global_nonce_error_lower,
        });
      }

      const pendingTxsNonceList =
        await backgroundApiProxy.serviceHistory.getAccountLocalPendingTxsNonceList(
          {
            accountId,
            networkId,
          },
        );

      if (pendingTxsNonceList.includes(nonceBN.toNumber())) {
        return intl.formatMessage({
          id: ETranslations.global_nonce_error_lower,
        });
      }

      if (nonceBN.isGreaterThan(currentNonce)) {
        return intl.formatMessage({
          id: ETranslations.global_nonce_error_higher,
        });
      }

      return true;
    },
    [accountId, currentNonce, intl, networkId],
  );

  const nonceRules = useMemo(
    () => ({
      validate: handleValidateNonce,
      onChange: (e: { target: { name: string; value: string } }) => {
        const value = e.target?.value;
        let finalValue = '';

        if (value === '') {
          finalValue = '';
        } else {
          const formattedValue = Number.parseInt(value, 10);

          if (isNaN(formattedValue)) {
            form.setValue('nonce', '');
            finalValue = '';
          } else {
            form.setValue('nonce', String(formattedValue));
            finalValue = String(formattedValue);
          }
        }

        updateTxAdvancedSettings({
          nonce: finalValue,
        });
      },
    }),
    [form, handleValidateNonce, updateTxAdvancedSettings],
  );

  return {
    vaultSettings,
    canEditNonce,
    currentNonce,
    form,
    nonceRules,
  };
}

function TxAdvancedSettings(props: IProps) {
  const intl = useIntl();
  const dataGroup = useTxDataGroups(props);
  const { vaultSettings, canEditNonce, currentNonce, form, nonceRules } =
    useTxNonce(props);

  const renderAdvancedSettings = useCallback(
    () => (
      <YStack gap="$5">
        {canEditNonce ? (
          <Form form={form}>
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.global_nonce,
              })}
              name="nonce"
              rules={nonceRules}
              description={intl.formatMessage(
                {
                  id: ETranslations.global_nonce_desc,
                },
                {
                  'amount': currentNonce,
                },
              )}
              labelAddon={
                <Button
                  testID="signature-confirm-formatted-value-btn"
                  size="small"
                  variant="tertiary"
                  onPress={() => showNonceFaq(intl)}
                >
                  {intl.formatMessage({
                    id: ETranslations.global_nonce_faq,
                  })}
                </Button>
              }
            >
              <Input
                testID={SignatureConfirmTestIDs.NonceInput}
                flex={1}
                placeholder={currentNonce}
              />
            </Form.Field>
          </Form>
        ) : null}

        <DataViewerTab dataGroup={dataGroup} showCopy />
      </YStack>
    ),
    [canEditNonce, currentNonce, dataGroup, form, intl, nonceRules],
  );

  if (!canEditNonce && !vaultSettings?.canEditData) {
    return null;
  }

  return (
    <AdvancedSettings testID={SignatureConfirmTestIDs.TxAdvancedSettings}>
      {renderAdvancedSettings()}
    </AdvancedSettings>
  );
}

// The new confirm page's nonce under Show more, when the custom nonce setting is on (S7.1).
function TxNonceRow({ accountId, networkId }: IProps) {
  const intl = useIntl();
  const { canEditNonce, currentNonce, form, nonceRules } = useTxNonce({
    accountId,
    networkId,
  });
  const { scrollViewRef } = useScrollView() ?? {};
  const isInConfirmSheet = useIsInConfirmSheet();
  // In the confirm sheet iOS lifts the sheet above the keyboard and the page doesn't scroll for it; the nonce sits at the
  // page's end, so once the keyboard is up the page scrolls there.
  const revealNonce = useCallback(() => {
    if (!isInConfirmSheet) {
      return;
    }
    const scrollToEnd = () =>
      scrollViewRef?.current?.scrollToEnd({ animated: true });
    if (Keyboard.isVisible()) {
      scrollToEnd();
      return;
    }
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      subscription.remove();
      scrollToEnd();
    });
    setTimeout(() => subscription.remove(), 1000);
  }, [isInConfirmSheet, scrollViewRef]);
  if (!canEditNonce) {
    return null;
  }
  return (
    <SignatureConfirmFieldRow
      control={form.control}
      name="nonce"
      rules={nonceRules}
      label={intl.formatMessage({ id: ETranslations.global_nonce })}
      labelAddon={
        <YStack
          {...SIGNATURE_CONFIRM_TRIGGER_PROPS}
          aria-label={intl.formatMessage({
            id: ETranslations.global_nonce_faq,
          })}
          // A 16 pt ⓘ in a 44 pt target.
          p="$3.5"
          m="$-3.5"
          onPress={() => showNonceFaq(intl)}
        >
          <Icon name="InfoCircleOutline" size="$4" color="$iconSubdued" />
        </YStack>
      }
      description={intl.formatMessage(
        { id: ETranslations.global_nonce_desc },
        { amount: currentNonce },
      )}
      isInteger
      fieldWidth={96}
      placeholder={currentNonce}
      testID={SignatureConfirmTestIDs.NonceInput}
      onFocus={revealNonce}
    />
  );
}

// The new confirm page's technical rows under Show more (S7.1): the nonce, then Data ›, which opens the raw data in
// place (S7.2).
function TxMoreRows({
  accountId,
  networkId,
  onOpenData,
}: IProps & {
  onOpenData: () => void;
}) {
  const intl = useIntl();
  const { vaultSettings } = useTxNonceEditable({ networkId });
  return (
    <>
      <TxNonceRow accountId={accountId} networkId={networkId} />
      {vaultSettings?.canEditData ? (
        <SignatureConfirmRow
          label={intl.formatMessage({ id: ETranslations.transaction_data })}
          onPress={onOpenData}
        >
          {null}
        </SignatureConfirmRow>
      ) : null}
    </>
  );
}

// The raw data pushed in place of the request (S7.2), read ahead by the page so it comes in whole: read as it opens, it
// would push in as a skeleton the sheet fits first and grow once read. What it shows goes up to the page's header, whose
// copy copies it.
function TxDataPage({
  dataGroup,
  onShownDataChange,
}: {
  dataGroup: ReturnType<typeof useTxDataGroups>;
  onShownDataChange?: (data: string | undefined) => void;
}) {
  return (
    <DataViewerPage
      dataGroup={dataGroup}
      onShownDataChange={onShownDataChange}
    />
  );
}

export {
  TxAdvancedSettings,
  TxDataPage,
  TxMoreRows,
  TxNonceRow,
  useTxNonceEditable,
};
