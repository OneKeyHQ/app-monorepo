import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Button,
  Dialog,
  Icon,
  IconButton,
  NavBackButton,
  NavCloseButton,
  Notice,
  NumberSizeableText,
  Page,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IPageNavigationProp } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import {
  useDevSettingsPersistAtom,
  useInscriptionProtectionStateAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { REPLACE_TX_FEE_UP_RATIO } from '@onekeyhq/shared/src/consts/walletConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalSendRoutes,
  IModalSendParamList,
} from '@onekeyhq/shared/src/routes';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { calculateNativeAmountInActions } from '@onekeyhq/shared/src/utils/txActionUtils';
import type {
  IFeeInfoUnit,
  ISendSelectedFeeInfo,
} from '@onekeyhq/shared/types/fee';
import { EFeeType } from '@onekeyhq/shared/types/fee';
import { EReplaceTxType } from '@onekeyhq/shared/types/tx';

import {
  CONFIRM_WIDE_BUTTON,
  ConfirmModalSizeProvider,
  useConfirmModalFooterProps,
  useConfirmModalSize,
  useIsConfirmWide,
} from '../../../SignatureConfirm/components/ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
  useConfirmSheetScrollProps,
} from '../../../SignatureConfirm/components/ConfirmSheet/ConfirmSheetHeight';
import { useTokenTopUp } from '../../../SignatureConfirm/components/SignatureConfirmAlert/TxConfirmAlert';
import {
  SIGNATURE_CONFIRM_TITLE_ALIGN,
  SignatureConfirmHeaderTitle,
} from '../../../SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmHeaderTitle';
import { SignatureConfirmMenuSave } from '../../../SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmMenu';
import {
  SignatureConfirmPageBody,
  getSignatureConfirmPageTitle,
} from '../../../SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmPageBody';
import {
  SignatureConfirmLabelColumn,
  SignatureConfirmRow,
  SignatureConfirmValueText,
} from '../../../SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmRow';
import {
  SignGuardPush,
  SignGuardPushTitle,
} from '../../../SignatureConfirm/components/SignatureConfirmPage/SignGuardPush';
import {
  getHeaderLeftProps,
  useInPlaceBack,
} from '../../../SignatureConfirm/components/SignatureConfirmPage/useInPlaceHeader';
import {
  TxFeeAmount,
  TxFeeMenu,
} from '../../../SignatureConfirm/components/TxFee/TxFeeChoices';
import { TxFeeEditor } from '../../../SignatureConfirm/components/TxFee/TxFeeEditor';
import {
  buildReplaceTxPageModel,
  findAddressTags,
} from '../../../SignatureConfirm/pageModel/signatureConfirmPageModel';
import { SignatureConfirmTestIDs } from '../../../SignatureConfirm/testIDs';
import { FeeEditor } from '../../components/SendFee';
import { usePreCheckFeeInfo } from '../../hooks/usePreCheckFeeInfo';
import { SendTestIDs } from '../../testIDs';

import { shouldCloseReplaceTxOnError } from './replaceTxErrorUtils';
import { getReplaceTxGasLimit } from './replaceTxGasLimit';

import type { RouteProp } from '@react-navigation/core';

const FOOTER_SLOT_GROW = { flexGrow: 1, flexBasis: 0 } as const;

// The new page's footer: Confirm alone, across the modal on desktop and web, where the modal measures it with the page
// (as the confirmation's own footer).
function ReplaceTxConfirmFooter({
  isDisabled,
  isSubmitting,
  onConfirm,
  feeCustom,
}: {
  isDisabled: boolean;
  isSubmitting: boolean;
  onConfirm: () => void;
  // The fee's custom fields are in place: Save, with Reset before it once a fee was set by hand (D5).
  feeCustom?: { save?: ITxFeeCustomSave; onReset?: () => void };
}) {
  const intl = useIntl();
  // In the confirm sheet on a phone, the sheet says how far the button stays from its bottom. In the desktop modal the
  // footer reports its height and its button runs across.
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  const confirmModalFooterProps = useConfirmModalFooterProps(true);
  // In the desktop modal, the buttons keep their own width at the footer's right.
  const isWide = useIsConfirmWide();
  const slotProps = isWide ? undefined : FOOTER_SLOT_GROW;
  const wideButton = isWide ? CONFIRM_WIDE_BUTTON : undefined;
  return (
    // The footer keeps the bottom inset itself, as the message confirmation's does.
    <Page.Footer disableKeyboardAnimation>
      <Page.FooterActions
        cancelButton={
          feeCustom?.onReset ? (
            <YStack {...slotProps}>
              <Button
                testID={SendTestIDs.replaceTxFeeReset}
                variant="secondary"
                size="large"
                h="$14"
                py="$0"
                {...wideButton}
                onPress={feeCustom.onReset}
              >
                {intl.formatMessage({ id: ETranslations.global_reset })}
              </Button>
            </YStack>
          ) : undefined
        }
        confirmButton={
          feeCustom ? (
            <YStack {...slotProps}>
              <Button
                testID={SignatureConfirmTestIDs.TxFeeCustomSave}
                variant="primary"
                size="large"
                h="$14"
                py="$0"
                {...wideButton}
                disabled={!feeCustom.save || feeCustom.save.isDisabled}
                onPress={feeCustom.save?.onSave}
              >
                {intl.formatMessage({ id: ETranslations.action_save })}
              </Button>
            </YStack>
          ) : (
            <YStack {...slotProps}>
              <Button
                // The old page's footer id, so QA scripts find Confirm on both.
                testID="page-footer-confirm"
                variant="primary"
                size="large"
                h="$14"
                py="$0"
                {...wideButton}
                disabled={isDisabled}
                loading={isSubmitting}
                onPress={onConfirm}
              >
                {intl.formatMessage({ id: ETranslations.global_confirm })}
              </Button>
            </YStack>
          )
        }
        $gtMd={{ flexDirection: 'row', alignItems: 'flex-end' }}
        {...confirmSheetFooterProps}
        {...confirmModalFooterProps}
      >
        <ConfirmSheetFooterCurtain />
      </Page.FooterActions>
    </Page.Footer>
  );
}

function SendReplaceTxContainer() {
  const route =
    useRoute<RouteProp<IModalSendParamList, EModalSendRoutes.SendReplaceTx>>();

  const {
    accountId,
    networkId,
    replaceEncodedTx,
    replaceType,
    historyTx,
    onSuccess,
  } = route.params;

  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSendParamList>>();

  const intl = useIntl();
  const { network, account } = useAccountData({ accountId, networkId });
  const [devSettings] = useDevSettingsPersistAtom();
  const isNewLayout = Boolean(
    devSettings.enabled && devSettings.settings?.newConfirmLayout,
  );
  const isCancel = replaceType === EReplaceTxType.Cancel;
  // The one thing the pending send moves. One that moves several (a bulk send, several hops) gets no summary: naming
  // one of them would read as all it does.
  const replaceTransfer = useMemo(() => {
    const sends =
      historyTx.decodedTx.actions?.flatMap(
        (action) => action.assetTransfer?.sends ?? [],
      ) ?? [];
    return sends.length === 1 && !sends[0].isNFT ? sends[0] : undefined;
  }, [historyTx.decodedTx.actions]);
  // A speed-up names its recipient as the send's confirmation did ("Sent before"): the pending send is read again for
  // the tags, which land a moment after the page (D4).
  const { result: recipientTags } = usePromiseResult(
    async () => {
      const encodedTx = historyTx.decodedTx.encodedTx;
      if (!isNewLayout || isCancel || !replaceTransfer?.to || !encodedTx) {
        return [];
      }
      try {
        const parsed =
          await backgroundApiProxy.serviceSignatureConfirm.parseTransaction({
            accountId,
            networkId,
            encodedTx,
          });
        return findAddressTags({
          components: parsed.display?.components,
          address: replaceTransfer.to,
        });
      } catch {
        return [];
      }
    },
    [
      accountId,
      historyTx.decodedTx.encodedTx,
      isCancel,
      isNewLayout,
      networkId,
      replaceTransfer?.to,
    ],
    { initResult: [] },
  );
  // The new layout leads with what the pending send moves (T2.9, T5.10).
  const replaceModel = useMemo(() => {
    if (!isNewLayout) {
      return undefined;
    }
    const transfer = replaceTransfer;
    return buildReplaceTxPageModel({
      networkId,
      isCancel,
      send: transfer
        ? {
            tokenInfo: {
              decimals: 0,
              name: transfer.name,
              symbol: transfer.symbol,
              address: transfer.tokenIdOnNetwork,
              logoURI: transfer.icon,
              isNative: transfer.isNative,
              networkId,
            },
            amount: transfer.amount,
            toAddress: transfer.to,
            toTags: recipientTags,
          }
        : undefined,
    });
  }, [isCancel, isNewLayout, networkId, recipientTags, replaceTransfer]);

  const originalEncodedTx = historyTx.decodedTx.encodedTx as IEncodedTxEvm;
  const gasLimit = originalEncodedTx.gasLimit || originalEncodedTx.gas;

  // on chain value
  const { maxFeePerGas, maxPriorityFeePerGas, gasPrice } = originalEncodedTx;

  // on chain value to Gwei
  const originalMaxFeePerGas = useMemo(
    () =>
      maxFeePerGas && network
        ? chainValueUtils.convertChainValueToGwei({
            value: maxFeePerGas,
            network,
          })
        : undefined,
    [maxFeePerGas, network],
  );

  const originalMaxPriorityFeePerGas = useMemo(
    () =>
      maxPriorityFeePerGas && network
        ? chainValueUtils.convertChainValueToGwei({
            value: maxPriorityFeePerGas,
            network,
          })
        : undefined,
    [maxPriorityFeePerGas, network],
  );

  const originalGasPrice = useMemo(
    () =>
      gasPrice && network
        ? chainValueUtils.convertChainValueToGwei({
            value: gasPrice,
            network,
          })
        : undefined,
    [gasPrice, network],
  );

  const [settings] = useSettingsPersistAtom();
  const [inscriptionProtectionState] = useInscriptionProtectionStateAtom();

  const [feeInfo, setFeeInfo] = useState<IFeeInfoUnit | undefined>(undefined);
  const [isInit, setIsInit] = useState(false);
  const [isLoadingFeeInfo, setIsLoadingFeeInfo] = useState(false);
  // Why the new fee couldn't be estimated; Retry asks again.
  const [feeEstimateError, setFeeEstimateError] = useState<string>();
  const [feeEstimateAttempt, setFeeEstimateAttempt] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isEstimateFeeInit = useRef(false);

  const [feeInfoUsedAsRestBase, setFeeInfoUsedAsRestBase] = useState<{
    gasLimit: string | undefined;
    maxFeePerGas: string | undefined;
    maxPriorityFeePerGas: string | undefined;
    gasPrice: string | undefined;
  }>({
    gasLimit: undefined,
    maxFeePerGas: undefined,
    maxPriorityFeePerGas: undefined,
    gasPrice: undefined,
  });

  const [replaceFeeInfo, setReplaceFeeInfo] = useState<{
    gasLimit: string | undefined;
    maxFeePerGas: string | undefined;
    maxPriorityFeePerGas: string | undefined;
    gasPrice: string | undefined;
  }>({
    gasLimit: undefined,
    maxFeePerGas: undefined,
    maxPriorityFeePerGas: undefined,
    gasPrice: undefined,
  });

  const {
    result: nativeTokenDetails,
    isLoading: isLoadingTokenDetails,
    run: rereadNativeTokenDetails,
  } = usePromiseResult(
    async () => {
      if (!network) return;
      const nativeTokenAddress =
        await backgroundApiProxy.serviceToken.getNativeTokenAddress({
          networkId,
        });
      const withCheckInscription =
        await backgroundApiProxy.serviceSetting.getEffectiveInscriptionProtection(
          {
            networkId,
            accountId,
          },
        );
      const r = await backgroundApiProxy.serviceToken.fetchTokensDetails({
        networkId,
        accountId,
        contractList: [nativeTokenAddress],
        withFrozenBalance: true,
        withCheckInscription,
      });
      return r[0];
    },
    // The policy state is an intentional invalidation signal; bg computes the final value.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      accountId,
      network,
      networkId,
      inscriptionProtectionState.localEnabled,
      inscriptionProtectionState.serverEnabled,
    ],
    { watchLoading: true },
  );

  useEffect(() => {
    const fetchFeeInfo = async () => {
      if (!account || !network || !isInit || isEstimateFeeInit.current) return;

      isEstimateFeeInit.current = true;

      setIsLoadingFeeInfo(true);
      setFeeEstimateError(undefined);

      let f: Awaited<
        ReturnType<typeof backgroundApiProxy.serviceGas.estimateFee>
      >;
      try {
        const { encodedTx } =
          await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
            networkId,
            accountId,
            encodedTx: replaceEncodedTx,
          });

        f = await backgroundApiProxy.serviceGas.estimateFee({
          accountId,
          networkId,
          accountAddress: account.address,
          encodedTx,
        });
      } catch (e) {
        // Not a fee forever loading: the row says it couldn't be estimated, and Retry asks again.
        isEstimateFeeInit.current = false;
        setIsLoadingFeeInfo(false);
        setFeeEstimateError((e as Error | undefined)?.message || ' ');
        return;
      }

      // Check if the current estimated fee is higher than the default replacement transaction fee.
      // If so replace it with the normal level of the current  estimated fee.
      if (
        f.gasEIP1559 &&
        f.gasEIP1559[1] &&
        replaceFeeInfo.maxFeePerGas &&
        replaceFeeInfo.maxPriorityFeePerGas
      ) {
        const normalFee = f.gasEIP1559[1];
        let shouldReplaceMaxFee = false;
        let shouldReplaceMaxPriorityFee = false;

        if (
          new BigNumber(normalFee.maxFeePerGas).isGreaterThan(
            replaceFeeInfo.maxFeePerGas,
          )
        ) {
          shouldReplaceMaxFee = true;
        }

        if (
          new BigNumber(normalFee.maxPriorityFeePerGas).isGreaterThan(
            replaceFeeInfo.maxPriorityFeePerGas,
          )
        ) {
          shouldReplaceMaxPriorityFee = true;
        }
        if (shouldReplaceMaxFee || shouldReplaceMaxPriorityFee) {
          setReplaceFeeInfo((prev) => ({
            ...prev,
            maxFeePerGas: shouldReplaceMaxFee
              ? normalFee.maxFeePerGas
              : prev.maxFeePerGas,
            maxPriorityFeePerGas: shouldReplaceMaxPriorityFee
              ? normalFee.maxPriorityFeePerGas
              : prev.maxPriorityFeePerGas,
          }));

          setFeeInfoUsedAsRestBase((prev) => ({
            ...prev,
            maxFeePerGas: shouldReplaceMaxFee
              ? normalFee.maxFeePerGas
              : prev.maxFeePerGas,
            maxPriorityFeePerGas: shouldReplaceMaxPriorityFee
              ? normalFee.maxPriorityFeePerGas
              : prev.maxPriorityFeePerGas,
          }));
        }
      } else if (f.gas && f.gas[1] && replaceFeeInfo.gasPrice) {
        const normalFee = f.gas[1];
        if (
          new BigNumber(normalFee.gasPrice).isGreaterThan(
            replaceFeeInfo.gasPrice,
          )
        ) {
          setReplaceFeeInfo((prev) => ({
            ...prev,
            gasPrice: normalFee.gasPrice,
          }));
          setFeeInfoUsedAsRestBase((prev) => ({
            ...prev,
            gasPrice: normalFee.gasPrice,
          }));
        }
      }

      // The original gas limit may not cover an access list the replacement
      // now carries, so the estimate for the replacement can raise it.
      const replaceGasLimit = getReplaceTxGasLimit({
        replaceEncodedTx: replaceEncodedTx as IEncodedTxEvm,
        originalGasLimit: gasLimit,
        estimatedGasLimit: (f.gasEIP1559?.[1] ?? f.gas?.[1])?.gasLimit,
      });
      if (replaceGasLimit !== gasLimit) {
        setReplaceFeeInfo((prev) => ({ ...prev, gasLimit: replaceGasLimit }));
        setFeeInfoUsedAsRestBase((prev) => ({
          ...prev,
          gasLimit: replaceGasLimit,
        }));
      }

      setIsLoadingFeeInfo(false);

      setFeeInfo({
        common: f.common,
        gasEIP1559: f.gasEIP1559?.[1],
        gas: f.gas?.[1],
      });
    };

    void fetchFeeInfo();
  }, [
    account,
    accountId,
    gasLimit,
    isInit,
    network,
    networkId,
    replaceEncodedTx,
    replaceFeeInfo.gasPrice,
    replaceFeeInfo.maxFeePerGas,
    replaceFeeInfo.maxPriorityFeePerGas,
    feeEstimateAttempt,
  ]);

  const newFeeInfo = useMemo(() => {
    if (!feeInfo) return;
    const selectedFeeInfo = {
      common: feeInfo.common,
      gasEIP1559:
        replaceFeeInfo.maxFeePerGas && replaceFeeInfo.maxPriorityFeePerGas
          ? {
              baseFeePerGas: new BigNumber(replaceFeeInfo.maxFeePerGas)
                .minus(replaceFeeInfo.maxPriorityFeePerGas)
                .toFixed(),
              maxFeePerGas: replaceFeeInfo.maxFeePerGas,
              maxPriorityFeePerGas: replaceFeeInfo.maxPriorityFeePerGas,
              gasLimit: replaceFeeInfo.gasLimit as string,
              gasLimitForDisplay: replaceFeeInfo.gasLimit as string,
            }
          : undefined,
      gas: replaceFeeInfo.gasPrice
        ? {
            gasPrice: replaceFeeInfo.gasPrice,
            gasLimit: replaceFeeInfo.gasLimit as string,
          }
        : undefined,
    };

    const {
      total,
      totalNative,
      totalFiat,
      totalNativeForDisplay,
      totalFiatForDisplay,
    } = calculateFeeForSend({
      feeInfo: selectedFeeInfo,
      nativeTokenPrice: feeInfo.common.nativeTokenPrice ?? 0,
    });

    return {
      selectedFeeInfo,
      total,
      totalNative,
      totalFiat,
      totalNativeForDisplay,
      totalFiatForDisplay,
    };
  }, [
    feeInfo,
    replaceFeeInfo.gasLimit,
    replaceFeeInfo.gasPrice,
    replaceFeeInfo.maxFeePerGas,
    replaceFeeInfo.maxPriorityFeePerGas,
  ]);

  const { isInsufficientNativeBalance, fillUpNativeBalance } = useMemo(() => {
    if (!nativeTokenDetails || !newFeeInfo)
      return {
        isInsufficientNativeBalance: false,
        fillUpNativeBalance: '0',
      };

    const nativeTokenTransferAmount =
      historyTx.decodedTx.nativeAmount ??
      calculateNativeAmountInActions(historyTx.decodedTx.actions)
        .nativeAmount ??
      0;

    const nativeTokenTransferAmountWithFee = new BigNumber(
      nativeTokenTransferAmount,
    ).plus(newFeeInfo.totalNative);

    return {
      isInsufficientNativeBalance:
        nativeTokenTransferAmountWithFee.isGreaterThan(
          nativeTokenDetails.balanceParsed,
        ),
      fillUpNativeBalance: nativeTokenTransferAmountWithFee
        .minus(nativeTokenDetails.balanceParsed)
        .sd(4, BigNumber.ROUND_UP)
        .toFixed(),
    };
  }, [
    historyTx.decodedTx.actions,
    historyTx.decodedTx.nativeAmount,
    nativeTokenDetails,
    newFeeInfo,
  ]);
  // Short of the coin for the new fee: topped up as the confirmation's fee is, the balance read again once back.
  const rereadNativeBalance = useCallback(() => {
    void rereadNativeTokenDetails();
  }, [rereadNativeTokenDetails]);
  const topUpNativeToken = useTokenTopUp({
    accountId,
    networkId,
    token: nativeTokenDetails?.info,
    onClose: rereadNativeBalance,
  });

  const shouldShowResetButton = useMemo(
    () =>
      replaceFeeInfo.gasLimit !== feeInfoUsedAsRestBase.gasLimit ||
      replaceFeeInfo.maxFeePerGas !== feeInfoUsedAsRestBase.maxFeePerGas ||
      replaceFeeInfo.maxPriorityFeePerGas !==
        feeInfoUsedAsRestBase.maxPriorityFeePerGas ||
      replaceFeeInfo.gasPrice !== feeInfoUsedAsRestBase.gasPrice,
    [
      feeInfoUsedAsRestBase.gasLimit,
      feeInfoUsedAsRestBase.gasPrice,
      feeInfoUsedAsRestBase.maxFeePerGas,
      feeInfoUsedAsRestBase.maxPriorityFeePerGas,
      replaceFeeInfo.gasLimit,
      replaceFeeInfo.gasPrice,
      replaceFeeInfo.maxFeePerGas,
      replaceFeeInfo.maxPriorityFeePerGas,
    ],
  );

  const { checkFeeInfoIsOverflow, showFeeInfoOverflowConfirm } =
    usePreCheckFeeInfo();

  const renderOriginalFee = useCallback(
    () => (
      <XStack gap="$2">
        <NumberSizeableText
          formatter="balance"
          formatterOptions={{
            tokenSymbol: network?.symbol,
          }}
          size="$bodyLg"
        >
          {historyTx.decodedTx.totalFeeInNative}
        </NumberSizeableText>
        <NumberSizeableText
          formatter="value"
          formatterOptions={{
            currency: settings.currencyInfo.symbol,
          }}
          size="$bodyLg"
          color="$textSubdued"
        >
          {historyTx.decodedTx.totalFeeFiatValue}
        </NumberSizeableText>
      </XStack>
    ),
    [
      historyTx.decodedTx.totalFeeFiatValue,
      historyTx.decodedTx.totalFeeInNative,
      network?.symbol,
      settings.currencyInfo.symbol,
    ],
  );

  const renderNewFee = useCallback(
    () => (
      <XStack gap="$2">
        <NumberSizeableText
          formatter="balance"
          formatterOptions={{
            tokenSymbol: network?.symbol,
          }}
          size="$bodyLg"
        >
          {newFeeInfo?.totalNative}
        </NumberSizeableText>
        <NumberSizeableText
          formatter="value"
          formatterOptions={{
            currency: settings.currencyInfo.symbol,
          }}
          size="$bodyLg"
          color="$textSubdued"
        >
          {newFeeInfo?.totalFiat}
        </NumberSizeableText>
      </XStack>
    ),
    [
      network?.symbol,
      newFeeInfo?.totalFiat,
      newFeeInfo?.totalNative,
      settings.currencyInfo.symbol,
    ],
  );

  useEffect(() => {
    if (!network) return;

    // Increase replacement transaction fee by 10% by default

    const targetFeeInfo = {
      gasLimit,
      maxFeePerGas: !isNil(originalMaxFeePerGas)
        ? new BigNumber(originalMaxFeePerGas)
            .times(REPLACE_TX_FEE_UP_RATIO)
            .toFixed()
        : undefined,
      maxPriorityFeePerGas: !isNil(originalMaxPriorityFeePerGas)
        ? new BigNumber(originalMaxPriorityFeePerGas)
            .times(REPLACE_TX_FEE_UP_RATIO)
            .toFixed()
        : undefined,
      gasPrice: !isNil(originalGasPrice)
        ? new BigNumber(originalGasPrice)
            .times(REPLACE_TX_FEE_UP_RATIO)
            .toFixed()
        : undefined,
    };

    setReplaceFeeInfo(targetFeeInfo);
    setFeeInfoUsedAsRestBase(targetFeeInfo);
    setIsInit(true);
  }, [
    gasLimit,
    gasPrice,
    maxFeePerGas,
    maxPriorityFeePerGas,
    network,
    originalGasPrice,
    originalMaxFeePerGas,
    originalMaxPriorityFeePerGas,
  ]);

  const handleApplyFeeInfo = useCallback(
    ({ customFeeInfo }: { customFeeInfo: IFeeInfoUnit }) => {
      if (customFeeInfo.gasEIP1559) {
        setReplaceFeeInfo({
          gasLimit: customFeeInfo.gasEIP1559.gasLimit,
          maxFeePerGas: customFeeInfo.gasEIP1559.maxFeePerGas,
          maxPriorityFeePerGas: customFeeInfo.gasEIP1559.maxPriorityFeePerGas,
          gasPrice: undefined,
        });
      } else if (customFeeInfo.gas) {
        setReplaceFeeInfo({
          gasLimit: customFeeInfo.gas.gasLimit,
          gasPrice: customFeeInfo.gas.gasPrice,
          maxFeePerGas: undefined,
          maxPriorityFeePerGas: undefined,
        });
      }
    },
    [],
  );

  // What the fee's custom fields start from: the fee being replaced (its floor) and the one set now.
  const replaceFeeEditorInput = useMemo(() => {
    if (!feeInfo) return undefined;
    const replaceTxOriginalFeeInfo: IFeeInfoUnit = {
      common: feeInfo?.common,
      gasEIP1559:
        originalMaxFeePerGas && originalMaxPriorityFeePerGas
          ? {
              baseFeePerGas: new BigNumber(originalMaxFeePerGas)
                .minus(originalMaxPriorityFeePerGas)
                .toFixed(),
              maxFeePerGas: originalMaxFeePerGas,
              maxPriorityFeePerGas: originalMaxPriorityFeePerGas,
              gasLimit: gasLimit as string,
              gasLimitForDisplay: gasLimit as string,
            }
          : undefined,
      gas: originalGasPrice
        ? {
            gasPrice: originalGasPrice,
            gasLimit: gasLimit as string,
          }
        : undefined,
    };

    const customFee: IFeeInfoUnit = {
      common: feeInfo?.common,
      gasEIP1559:
        replaceFeeInfo.maxFeePerGas && replaceFeeInfo.maxPriorityFeePerGas
          ? {
              baseFeePerGas: new BigNumber(replaceFeeInfo.maxFeePerGas)
                .minus(replaceFeeInfo.maxPriorityFeePerGas)
                .toFixed(),
              maxFeePerGas: replaceFeeInfo.maxFeePerGas,
              maxPriorityFeePerGas: replaceFeeInfo.maxPriorityFeePerGas,
              gasLimit: replaceFeeInfo.gasLimit as string,
              gasLimitForDisplay: replaceFeeInfo.gasLimit as string,
            }
          : undefined,
      gas: replaceFeeInfo.gasPrice
        ? {
            gasPrice: replaceFeeInfo.gasPrice,
            gasLimit: replaceFeeInfo.gasLimit as string,
          }
        : undefined,
    };

    const feeSelectorItems = [
      {
        label: '',
        icon: '',
        value: 0,
        type: EFeeType.Custom,
        feeInfo: customFee,
      },
    ];
    return { replaceTxOriginalFeeInfo, customFee, feeSelectorItems };
  }, [
    feeInfo,
    gasLimit,
    originalGasPrice,
    originalMaxFeePerGas,
    originalMaxPriorityFeePerGas,
    replaceFeeInfo.gasLimit,
    replaceFeeInfo.gasPrice,
    replaceFeeInfo.maxFeePerGas,
    replaceFeeInfo.maxPriorityFeePerGas,
  ]);

  const handleEditReplaceTxFeeInfo = useCallback(() => {
    if (!replaceFeeEditorInput) return;
    const { replaceTxOriginalFeeInfo, customFee, feeSelectorItems } =
      replaceFeeEditorInput;
    const sendSelectedFee = {
      feeType: EFeeType.Custom,
      presetIndex: 0,
    };

    Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.swap_history_detail_network_fee,
      }),
      showFooter: false,
      renderContent: (
        <FeeEditor
          selectedFee={undefined}
          feeSelectorItems={feeSelectorItems}
          networkId={networkId}
          sendSelectedFee={sendSelectedFee}
          unsignedTxs={[]}
          originalCustomFee={customFee}
          onApplyFeeInfo={handleApplyFeeInfo}
          replaceTxMode
          replaceTxOriginalFeeInfo={replaceTxOriginalFeeInfo}
        />
      ),
    });
  }, [handleApplyFeeInfo, intl, networkId, replaceFeeEditorInput]);

  const handleResetFeeInfo = useCallback(() => {
    setReplaceFeeInfo(feeInfoUsedAsRestBase);
  }, [feeInfoUsedAsRestBase]);

  // The new layout edits the fee in place (D5, as T3.3): its custom fields are pushed over the request, Save in the
  // footer applies them and goes back, and Reset there, once a fee was set by hand, puts back the one first offered.
  const [isFeeCustomOpen, setIsFeeCustomOpen] = useState(false);
  // Once the fields were open, the header keeps its own left button: a header's options merge, so ‹ would stay.
  const [hasOpenedFeeCustom, setHasOpenedFeeCustom] = useState(false);
  const [feeCustomSave, setFeeCustomSave] = useState<ITxFeeCustomSave>();
  const openFeeCustom = useCallback(() => {
    setIsFeeCustomOpen(true);
    setHasOpenedFeeCustom(true);
  }, []);
  const closeFeeCustom = useCallback(() => setIsFeeCustomOpen(false), []);
  const resetFeeInPlace = useCallback(() => {
    handleResetFeeInfo();
    setIsFeeCustomOpen(false);
  }, [handleResetFeeInfo]);
  useInPlaceBack({
    isInPlace: isNewLayout && isFeeCustomOpen,
    goBack: closeFeeCustom,
  });
  // The fee's custom fields: pushed in place, or in the desktop menu under the fee. Saved, they apply and close.
  const renderReplaceFeeEditor = useCallback(
    (onSaved: () => void) =>
      replaceFeeEditorInput ? (
        <TxFeeEditor
          selectedFee={undefined}
          feeSelectorItems={replaceFeeEditorInput.feeSelectorItems}
          networkId={networkId}
          sendSelectedFee={{
            feeType: EFeeType.Custom,
            presetIndex: 0,
          }}
          unsignedTxs={[]}
          originalCustomFee={replaceFeeEditorInput.customFee}
          onApplyFeeInfo={handleApplyFeeInfo}
          replaceTxMode
          replaceTxOriginalFeeInfo={
            replaceFeeEditorInput.replaceTxOriginalFeeInfo
          }
          layout="rows"
          onSaveChange={setFeeCustomSave}
          onSaved={onSaved}
        />
      ) : null,
    [handleApplyFeeInfo, networkId, replaceFeeEditorInput],
  );
  // In the desktop modal the fee drops down under its value, as the confirmation's does: with no speeds to pick (the new
  // fee must beat the one it replaces), it opens on the custom fields, Save at its foot and Reset before it once a fee
  // was set by hand.
  const renderReplaceFeeMenu = useCallback(
    (close: () => void) => (
      <SignatureConfirmLabelColumn isEnabled={false}>
        <YStack p="$1">
          <YStack px="$2" pt="$2">
            {renderReplaceFeeEditor(close)}
            <SignatureConfirmMenuSave
              testID={SignatureConfirmTestIDs.TxFeeCustomSave}
              isDisabled={!feeCustomSave || feeCustomSave.isDisabled}
              onSave={() => feeCustomSave?.onSave()}
              reset={
                shouldShowResetButton
                  ? {
                      testID: SendTestIDs.replaceTxFeeReset,
                      onReset: () => {
                        handleResetFeeInfo();
                        close();
                      },
                    }
                  : undefined
              }
            />
          </YStack>
        </YStack>
      </SignatureConfirmLabelColumn>
    ),
    [
      feeCustomSave,
      handleResetFeeInfo,
      renderReplaceFeeEditor,
      shouldShowResetButton,
    ],
  );

  const renderContent = useCallback(() => {
    // Today's page keeps waiting when the estimate fails, as it always has.
    if (isLoadingFeeInfo || isLoadingTokenDetails || feeEstimateError)
      return (
        <Stack flex={1} justifyContent="center" alignContent="center">
          <Spinner size="large" />
        </Stack>
      );
    return (
      <>
        {isInsufficientNativeBalance ? (
          <Notice
            type="critical"
            mx="$5"
            mt="$2"
            mb="$5"
            title={intl.formatMessage(
              {
                id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
              },
              {
                symbol: network?.symbol ?? '',
                amount: fillUpNativeBalance,
              },
            )}
          />
        ) : null}
        <Stack px="$5">
          <Stack
            p="$5"
            borderWidth={StyleSheet.hairlineWidth}
            borderColor="$borderSubdued"
            borderRadius="$3"
            borderCurve="continuous"
          >
            <SizableText size="$headingMd" mb="$2">
              {intl.formatMessage({ id: ETranslations.fee_original_fee })}
            </SizableText>
            {renderOriginalFee()}
          </Stack>
          <Icon
            my="$2"
            alignSelf="center"
            name="ChevronDoubleDownOutline"
            color="$iconSubdued"
          />
          <XStack
            bg="$bgSubdued"
            userSelect="none"
            alignItems="center"
            p="$5"
            borderWidth={StyleSheet.hairlineWidth}
            borderColor="$borderStrong"
            borderRadius="$3"
            borderCurve="continuous"
            elevation={10}
          >
            <Stack flex={1}>
              <SizableText size="$headingMd" mb="$2">
                {intl.formatMessage({ id: ETranslations.fee_new_fee })}
              </SizableText>
              {renderNewFee()}
            </Stack>
            <IconButton
              testID="send-icon-btn"
              title={intl.formatMessage({ id: ETranslations.global_edit })}
              icon="PencilOutline"
              onPress={handleEditReplaceTxFeeInfo}
            />
            {/* Show only after customizing the fee */}
            {shouldShowResetButton ? (
              <IconButton
                testID="send-icon-btn"
                title={intl.formatMessage({ id: ETranslations.global_reset })}
                ml="$2"
                icon="UndoOutline"
                onPress={handleResetFeeInfo}
              />
            ) : null}
          </XStack>
        </Stack>
      </>
    );
  }, [
    feeEstimateError,
    fillUpNativeBalance,
    handleEditReplaceTxFeeInfo,
    handleResetFeeInfo,
    intl,
    isInsufficientNativeBalance,
    isLoadingFeeInfo,
    isLoadingTokenDetails,
    network?.symbol,
    renderNewFee,
    renderOriginalFee,
    shouldShowResetButton,
  ]);

  const handleOnConfirm = useCallback(async () => {
    if (!newFeeInfo) return;
    const {
      selectedFeeInfo,
      total,
      totalNative,
      totalFiat,
      totalFiatForDisplay,
      totalNativeForDisplay,
    } = newFeeInfo;

    setIsSubmitting(true);

    try {
      const sendSelectedFeeInfo: ISendSelectedFeeInfo = {
        feeInfo: selectedFeeInfo,
        total,
        totalNative,
        totalFiat,
        totalNativeForDisplay,
        totalFiatForDisplay,
      };

      const unsignedTx = await backgroundApiProxy.serviceSend.buildUnsignedTx({
        accountId,
        networkId,
        encodedTx: replaceEncodedTx,
      });

      const newUnsignedTxs =
        await backgroundApiProxy.serviceSend.updateUnSignedTxBeforeSending({
          accountId,
          networkId,
          unsignedTxs: [unsignedTx],
          feeInfos: [sendSelectedFeeInfo],
        });

      // fee info pre-check
      if (sendSelectedFeeInfo) {
        const isFeeInfoOverflow = await checkFeeInfoIsOverflow({
          accountId,
          networkId,
          feeAmount: sendSelectedFeeInfo.totalNative,
          feeSymbol: sendSelectedFeeInfo.feeInfo.common.nativeSymbol,
          encodedTx: newUnsignedTxs[0].encodedTx,
        });

        if (isFeeInfoOverflow) {
          const isConfirmed = await showFeeInfoOverflowConfirm();
          if (!isConfirmed) {
            setIsSubmitting(false);
            return;
          }
        }
      }

      const result =
        await backgroundApiProxy.serviceSend.batchSignAndSendTransaction({
          accountId,
          networkId,
          feeInfos: [sendSelectedFeeInfo],
          unsignedTxs: newUnsignedTxs,
          replaceTxInfo: {
            replaceHistoryId: historyTx.id,
            replaceType,
          },
          transferPayload: undefined,
        });
      onSuccess?.(result);
      setIsSubmitting(false);
      Toast.success({
        title: intl.formatMessage({
          id: ETranslations.feedback_transaction_submitted,
        }),
      });
      navigation.popStack();
    } catch (e: any) {
      setIsSubmitting(false);
      // Terminal replacement failures already surface a localized bg toast.
      // Dismiss the stale route snapshot instead of enabling another attempt.
      if (shouldCloseReplaceTxOnError(e)) {
        navigation.popStack();
        return;
      }
      throw e;
    }
  }, [
    accountId,
    checkFeeInfoIsOverflow,
    historyTx.id,
    intl,
    navigation,
    networkId,
    newFeeInfo,
    onSuccess,
    replaceEncodedTx,
    replaceType,
    showFeeInfoOverflowConfirm,
  ]);

  const handleOnCancel = useCallback((close: () => void) => {
    close();
  }, []);

  // The new layout's fee row (T2.9, T5.10): the fee it replaces under the new one, struck through, as what of the pending
  // send won't happen (a cancel strikes its amount too). A tap edits the new fee. Both are written money first, at
  // today's price, so the two compare as they read; with no price, in the coin alone.
  const nativePrice = feeInfo?.common.nativeTokenPrice;
  const replacedFeeNative = historyTx.decodedTx.totalFeeInNative;
  const replacedFeeFiat = nativePrice
    ? new BigNumber(replacedFeeNative ?? 0).times(nativePrice).toFixed()
    : undefined;
  const isReplaceFeeEditable = !isLoadingFeeInfo && Boolean(newFeeInfo);
  const renderReplaceFee = useCallback(() => {
    const renderRow = (
      onPress?: () => void,
      valueRef?: RefObject<TamaguiElement | null>,
    ) => (
      <SignatureConfirmRow
        label={intl.formatMessage({
          id: ETranslations.swap_history_detail_network_fee,
        })}
        onPress={onPress}
        valueRef={valueRef}
        trailingIcon="ChevronGrabberVerOutline"
        // The label reads with the money, the fee's first line, as the confirmation's fee does.
        alignTop
      >
        {feeEstimateError && !isLoadingFeeInfo ? (
          // Couldn't be estimated: no number, and Retry under it, as the confirm page's fee (T3.8).
          <SizableText size="$bodyMd" color="$textSubdued">
            —
          </SizableText>
        ) : null}
        {(isLoadingFeeInfo || !newFeeInfo) && !feeEstimateError ? (
          <Skeleton width={120} height="$3" radius={8} />
        ) : null}
        {newFeeInfo && !isLoadingFeeInfo ? (
          <TxFeeAmount
            native={newFeeInfo.totalNative}
            nativeSymbol={network?.symbol}
            fiat={nativePrice ? newFeeInfo.totalFiat : undefined}
            isRowValue
          />
        ) : null}
        {/* The fee it replaces, struck through and written as the new one; a screen reader hears what it is, as the
        strike says. */}
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          textDecorationLine="line-through"
          aria-label={`${intl.formatMessage({
            id: ETranslations.fee_original_fee,
          })} ${
            replacedFeeFiat === undefined
              ? ''
              : `${numberFormat(replacedFeeFiat, {
                  formatter: 'value',
                  formatterOptions: {
                    currency: settings.currencyInfo.symbol,
                  },
                })} `
          }${numberFormat(replacedFeeNative ?? '', {
            formatter: 'balance',
            formatterOptions: {
              tokenSymbol: network?.symbol,
              keepLeadingZero: true,
            },
          })}`}
        >
          {replacedFeeFiat === undefined ? null : (
            <>
              <NumberSizeableText
                size="$bodySm"
                color="$textSubdued"
                formatter="value"
                formatterOptions={{
                  currency: settings.currencyInfo.symbol,
                }}
              >
                {replacedFeeFiat}
              </NumberSizeableText>{' '}
              (
            </>
          )}
          <NumberSizeableText
            size="$bodySm"
            color="$textSubdued"
            formatter="balance"
            formatterOptions={{
              tokenSymbol: network?.symbol,
              keepLeadingZero: true,
            }}
          >
            {replacedFeeNative}
          </NumberSizeableText>
          {replacedFeeFiat === undefined ? null : ')'}
        </SizableText>
      </SignatureConfirmRow>
    );
    return (
      <YStack>
        {isReplaceFeeEditable ? (
          <TxFeeMenu
            onOpenPage={openFeeCustom}
            renderContent={renderReplaceFeeMenu}
          >
            {renderRow}
          </TxFeeMenu>
        ) : (
          renderRow()
        )}
        {feeEstimateError && !isLoadingFeeInfo ? (
          <YStack pb="$3">
            <Notice
              type="critical"
              title={intl.formatMessage({
                id: ETranslations.tx_confirm_fee_could_not_estimate__title,
              })}
              description={feeEstimateError.trim() || undefined}
              action={{
                primary: intl.formatMessage({ id: ETranslations.global_retry }),
                primaryTestID: 'send-replace-tx-fee-retry',
                onPrimaryPress: () => setFeeEstimateAttempt((n) => n + 1),
              }}
            />
          </YStack>
        ) : null}
        {isInsufficientNativeBalance ? (
          <YStack pb="$3">
            <Notice
              type="critical"
              title={intl.formatMessage(
                { id: ETranslations.tx_confirm_fee_add_at_least__title },
                {
                  amount: `${numberFormat(fillUpNativeBalance, {
                    formatter: 'balance',
                    formatterOptions: { keepLeadingZero: true },
                  })} ${network?.symbol ?? ''}`,
                },
              )}
              {...(topUpNativeToken
                ? {
                    action: {
                      primary: intl.formatMessage({
                        id: ETranslations.global_top_up,
                      }),
                      onPrimaryPress: topUpNativeToken,
                    },
                  }
                : null)}
            />
          </YStack>
        ) : null}
      </YStack>
    );
  }, [
    feeEstimateError,
    fillUpNativeBalance,
    openFeeCustom,
    intl,
    isInsufficientNativeBalance,
    isLoadingFeeInfo,
    isReplaceFeeEditable,
    nativePrice,
    network?.symbol,
    newFeeInfo,
    renderReplaceFeeMenu,
    replacedFeeFiat,
    replacedFeeNative,
    settings.currencyInfo.symbol,
    topUpNativeToken,
  ]);
  const renderReplaceNonce = useCallback(
    () => (
      <SignatureConfirmRow
        label={intl.formatMessage({ id: ETranslations.global_nonce })}
      >
        <SignatureConfirmValueText>
          {historyTx.decodedTx.nonce}
        </SignatureConfirmValueText>
      </SignatureConfirmRow>
    ),
    [historyTx.decodedTx.nonce, intl],
  );

  // Desktop and web: the new page lays itself out across the desktop modal, as the confirmation does. On a phone the page
  // sits in the confirmation's sheet, which takes its height.
  const confirmModal = useConfirmModalSize(isNewLayout);
  const confirmSheetScrollProps = useConfirmSheetScrollProps();

  if (replaceModel) {
    const replaceTitle = getSignatureConfirmPageTitle({
      intl,
      title: replaceModel.title,
      fallback: intl.formatMessage({
        id: isCancel
          ? ETranslations.global_cancel
          : ETranslations.global_speed_up,
      }),
    });
    return (
      <ConfirmModalSizeProvider value={confirmModal.contextValue}>
        <Page
          scrollEnabled
          scrollProps={confirmSheetScrollProps}
          // iOS lifts the whole sheet above the keyboard; the page scrolling too would push a field out of view.
          scrollFollowsKeyboard={!confirmSheetScrollProps}
        >
          <Page.Header
            title={replaceTitle}
            // One title that switches, so the custom fields' push animates it as the confirmation's does.
            headerTitle={() => (
              <SignGuardPushTitle
                depth={isFeeCustomOpen ? 1 : 0}
                request={
                  <SignatureConfirmHeaderTitle
                    title={replaceTitle}
                    siteState="none"
                    isWide={confirmModal.isWide}
                  />
                }
                details={
                  <SizableText size="$headingLg">
                    {intl.formatMessage({ id: ETranslations.content__custom })}
                  </SizableText>
                }
              />
            )}
            headerTitleAlign={SIGNATURE_CONFIRM_TITLE_ALIGN}
            {...(hasOpenedFeeCustom
              ? getHeaderLeftProps(
                  isFeeCustomOpen ? (
                    <NavBackButton
                      aria-label={intl.formatMessage({
                        id: ETranslations.global_back,
                      })}
                      onPress={closeFeeCustom}
                    />
                  ) : (
                    <NavCloseButton
                      aria-label={intl.formatMessage({
                        id: ETranslations.global_close,
                      })}
                      onPress={() => navigation.pop()}
                    />
                  ),
                )
              : {})}
            {...confirmModal.headerProps}
          />
          <Page.Body testID={SendTestIDs.replaceTxPage} px="$5">
            <SignGuardPush
              page={
                <YStack pt="$4">
                  <SignatureConfirmPageBody
                    model={replaceModel}
                    kind="transaction"
                    accountId={accountId}
                    networkId={networkId}
                    renderFee={renderReplaceFee}
                    renderNonce={renderReplaceNonce}
                  />
                </YStack>
              }
              details={
                isFeeCustomOpen ? renderReplaceFeeEditor(closeFeeCustom) : null
              }
            />
          </Page.Body>
          <ReplaceTxConfirmFooter
            // Off until the new fee is in: before its estimate starts there is nothing to confirm yet.
            isDisabled={
              !newFeeInfo ||
              isLoadingFeeInfo ||
              isLoadingTokenDetails ||
              isSubmitting ||
              isInsufficientNativeBalance
            }
            isSubmitting={isSubmitting}
            onConfirm={() => {
              void handleOnConfirm();
            }}
            feeCustom={
              isFeeCustomOpen
                ? {
                    save: feeCustomSave,
                    onReset: shouldShowResetButton
                      ? resetFeeInPlace
                      : undefined,
                  }
                : undefined
            }
          />
        </Page>
      </ConfirmModalSizeProvider>
    );
  }

  return (
    <Page>
      <Page.Header
        title={
          replaceType === EReplaceTxType.SpeedUp
            ? intl.formatMessage({ id: ETranslations.global_speed_up })
            : intl.formatMessage({ id: ETranslations.global_cancel })
        }
      />
      <Page.Body testID={SendTestIDs.replaceTxPage}>
        {renderContent()}
      </Page.Body>
      <Page.Footer
        confirmButtonProps={{
          disabled:
            isLoadingFeeInfo ||
            Boolean(feeEstimateError) ||
            isLoadingTokenDetails ||
            isSubmitting ||
            isInsufficientNativeBalance,
          loading: isSubmitting,
        }}
        cancelButtonProps={{
          disabled: isSubmitting,
        }}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_confirm })}
        onConfirm={handleOnConfirm}
        onCancel={handleOnCancel}
      />
    </Page>
  );
}

export default SendReplaceTxContainer;
