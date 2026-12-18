import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { isEqual, isNaN, isNil, omit, pickBy } from 'lodash';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import type { IXStackProps } from '@onekeyhq/components';
import {
  Button,
  Checkbox,
  Form,
  Input,
  Notice,
  NumberSizeableText,
  ScrollView,
  SegmentControl,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  useDialogInstance,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { REPLACE_TX_FEE_UP_RATIO } from '@onekeyhq/shared/src/consts/walletConsts';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getEip7702RevocationMinGas } from '@onekeyhq/shared/src/utils/evmUtils';
import {
  calculateCkbTotalFee,
  calculateNeoN3TotalFee,
  calculateSolTotalFee,
  calculateStarknetMinFee,
  calculateStarknetTotalFee,
  calculateSuiTotalFee,
  calculateTotalFeeNative,
  getStarknetFeeForBudget,
} from '@onekeyhq/shared/src/utils/feeUtils';
import { parseNetworkId } from '@onekeyhq/shared/src/utils/networkIdUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { ALGO_TX_MIN_FEE } from '@onekeyhq/shared/types/algo';
import type {
  IEstimateFeeParams,
  IFeeInfoUnit,
  IFeeSelectorItem,
  ISendSelectedFeeInfo,
} from '@onekeyhq/shared/types/fee';
import { EFeeType } from '@onekeyhq/shared/types/fee';

import { SignatureConfirmTestIDs } from '../../testIDs';
import {
  CONFIRM_HAIRLINE,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  SignatureConfirmFieldRow,
  getSignatureConfirmPressProps,
  markInertOnWeb,
} from '../SignatureConfirmPage/SignatureConfirmRow';

import { TxFeeAmount } from './TxFeeChoices';

// A keyboard and pointer rather than a touch screen.
const CAN_AUTO_FOCUS_FIELD =
  !platformEnv.isNative && !platformEnv.isWebTouchable;

type IFeeInfoItem = {
  label: string;
  nativeValue?: string;
  nativeSymbol?: string;
  fiatValue?: string;
  customValue?: string;
  customSymbol?: string;
};

type IProps = {
  networkId: string;
  feeSelectorItems: IFeeSelectorItem[];
  sendSelectedFee: {
    feeType: EFeeType;
    presetIndex: number;
    source?: 'dapp' | 'wallet';
  };
  originalCustomFee: IFeeInfoUnit | undefined;
  selectedFee: ISendSelectedFeeInfo | undefined;
  unsignedTxs: IUnsignedTxPro[];
  estimateFeeParams?: IEstimateFeeParams;
  onApplyFeeInfo: ({
    feeType,
    presetIndex,
    customFeeInfo,
    source,
  }: {
    feeType: EFeeType;
    presetIndex: number;
    customFeeInfo: IFeeInfoUnit;
    source?: 'dapp' | 'wallet';
  }) => void;
  replaceTxMode?: boolean;
  replaceTxOriginalFeeInfo?: IFeeInfoUnit;
  minimumGasLimit?: string;
  // The new confirm page: only the custom fields, each a row, pushed in place (T3.3). Save sits in the page's footer,
  // which onSaveChange keeps up to date; onSaved runs once Save has applied the fee.
  layout?: 'rows';
  onSaveChange?: (save: ITxFeeCustomSave | undefined) => void;
  onSaved?: () => void;
};

export type ITxFeeEditorProps = IProps;

const DEFAULT_GAS_LIMIT_MIN = 21_000;
const _DEFAULT_GAS_LIMIT_MAX = 15_000_000;
const DEFAULT_FEER_ATE_MIN = 0;
const DEFAULT_FEE_RATE_MAX = 1_000_000; // shared cross multi-networks

// TODO: 最好提取至settings.ts
const BENFEN_MIN_GAS_PRICE = 0.000_000_1;
const BENFEN_MIN_GAS_BUDGET = 100_000;

const getPresetIndex = (
  sendSelectedFee: IProps['sendSelectedFee'],
  feeSelectorItems: IProps['feeSelectorItems'],
) => {
  if (sendSelectedFee.feeType === EFeeType.Custom)
    return feeSelectorItems.length - 1;

  const feeSelectorItem = feeSelectorItems[sendSelectedFee.presetIndex];

  if (feeSelectorItem) {
    if (feeSelectorItem.type === EFeeType.Custom) {
      return Math.max(0, feeSelectorItems.length - 2);
    }
    return sendSelectedFee.presetIndex;
  }

  return 0;
};

function FeeInfoItem({
  feeInfo,
  ...rest
}: { feeInfo: IFeeInfoItem } & IXStackProps) {
  const [settings] = useSettingsPersistAtom();
  const {
    label,
    fiatValue,
    nativeValue,
    nativeSymbol,
    customValue,
    customSymbol,
  } = feeInfo;

  return (
    <XStack justifyContent="space-between" alignItems="center" {...rest}>
      <SizableText size="$bodyMd" color="$textSubdued">
        {label}
      </SizableText>
      <XStack alignItems="center" gap="$1">
        {!isNil(nativeValue) ? (
          <NumberSizeableText
            formatter="balance"
            formatterOptions={{
              tokenSymbol: nativeSymbol,
            }}
            size="$bodyMdMedium"
          >
            {nativeValue}
          </NumberSizeableText>
        ) : null}
        {!isNil(customValue) ? (
          <NumberSizeableText
            formatter="balance"
            formatterOptions={{ tokenSymbol: customSymbol }}
            size="$bodyMdMedium"
          >
            {customValue}
          </NumberSizeableText>
        ) : null}
        {!isNil(fiatValue) ? (
          <NumberSizeableText
            formatter="value"
            formatterOptions={{
              currency: settings.currencyInfo.symbol,
            }}
            size="$bodyMd"
            color="$textSubdued"
          >
            {fiatValue}
          </NumberSizeableText>
        ) : null}
      </XStack>
    </XStack>
  );
}

// What the custom fee comes to, as a row under its fields: the fee (and its worth), or a rate.
const CUSTOM_VALUE_TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

function CustomFeeValueRow({ feeInfo }: { feeInfo: IFeeInfoItem }) {
  return (
    <XStack py="$3" alignItems="center" justifyContent="space-between" gap="$4">
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={1}>
        {feeInfo.label}
      </SizableText>
      {isNil(feeInfo.nativeValue) ? (
        <NumberSizeableText
          size="$bodyMd"
          formatter="balance"
          formatterOptions={{ tokenSymbol: feeInfo.customSymbol }}
          fontVariant={CUSTOM_VALUE_TABULAR_NUMS}
        >
          {feeInfo.customValue ?? '-'}
        </NumberSizeableText>
      ) : (
        <TxFeeAmount
          native={feeInfo.nativeValue}
          nativeSymbol={feeInfo.nativeSymbol}
          fiat={feeInfo.fiatValue}
        />
      )}
    </XStack>
  );
}

function TxFeeEditor(props: IProps) {
  const {
    networkId,
    feeSelectorItems: feeSelectorItemsProp,
    sendSelectedFee,
    originalCustomFee,
    selectedFee,
    unsignedTxs,
    onApplyFeeInfo,
    estimateFeeParams,
    replaceTxMode,
    replaceTxOriginalFeeInfo,
    minimumGasLimit: requestedMinimumGasLimit,
    layout,
    onSaveChange,
    onSaved,
  } = props;
  const isRevocation = !!unsignedTxs[0]?.revokeDelegation;
  const minimumGasLimit = isRevocation
    ? BigNumber.max(
        getEip7702RevocationMinGas(parseNetworkId({ networkId }).chainId),
        requestedMinimumGasLimit ?? 0,
      ).toFixed()
    : requestedMinimumGasLimit;
  const isRowsLayout = layout === 'rows';
  // Today's dialog keeps its words: a minimum reads "greater than", and a value at 0 or less only turns its field red.
  const atLeastMessageId = isRowsLayout
    ? ETranslations.tx_confirm_fee_at_least__msg
    : ETranslations.form_must_greater_then_value;
  const intl = useIntl();
  // In the desktop modal, the switch is the library's small one, as its fields are.
  const isConfirmWide = useIsConfirmWide();
  const dialog = useDialogInstance();
  const [defaultCustomFeeInfoEnabled, setDefaultCustomFeeInfoEnabled] =
    useState(false);

  const isDappSuggestedFeeInfo = sendSelectedFee.source === 'dapp';

  const isMultiTxs = unsignedTxs.length > 1;

  const [feeSelectorItems, setFeeSelectorItems] =
    useState<IFeeSelectorItem[]>(feeSelectorItemsProp);

  const [currentFeeIndex, setCurrentFeeIndex] = useState(
    getPresetIndex(sendSelectedFee, feeSelectorItemsProp),
  );

  const [feeAlert, setFeeAlert] = useState('');
  const [priorityFeeAlert, setPriorityFeeAlert] = useState('');

  const [currentFeeType, setCurrentFeeType] = useState<EFeeType>(
    sendSelectedFee.feeType,
  );
  const customFee = (originalCustomFee ?? selectedFee?.feeInfo) as IFeeInfoUnit;
  // A replacement's fee is for that one send: it never becomes, or clears, the network's default. (The editor used to
  // offer it here too; this holds with the new page off as well.)
  const canSaveDefaultCustomFee =
    !isDappSuggestedFeeInfo && !replaceTxMode && !customFee?.feeStarknet;

  const { feeSymbol, feeDecimals, nativeSymbol, nativeTokenPrice } =
    customFee?.common ?? {};
  const originalStarknetMaxFee = customFee?.feeStarknet
    ? calculateStarknetTotalFee({ feeInfo: customFee }).toFixed()
    : '';

  const {
    vaultSettings,
    network,
    defaultCustomFeeInfo: _defaultCustomFeeInfo,
  } = usePromiseResult(async () => {
    const [v, n, d] = await Promise.all([
      backgroundApiProxy.serviceNetwork.getVaultSettings({ networkId }),
      backgroundApiProxy.serviceNetwork.getNetwork({ networkId }),
      backgroundApiProxy.serviceGas.getCustomFeeInfo({ networkId }),
    ]);
    setDefaultCustomFeeInfoEnabled(d?.enabled ?? false);

    return {
      vaultSettings: v,
      network: n,
      defaultCustomFeeInfo: d,
    };
  }, [networkId]).result ?? {};

  const originalMaxBaseFee = new BigNumber(
    customFee?.gasEIP1559?.maxFeePerGas ?? '0',
  ).minus(customFee?.gasEIP1559?.maxPriorityFeePerGas ?? '0');

  const algoMinFee = new BigNumber(
    customFee?.feeAlgo?.minFee ?? ALGO_TX_MIN_FEE,
  ).toFixed();

  const form = useForm({
    defaultValues: {
      // gas legacy
      gasLimitLegacy: new BigNumber(customFee?.gas?.gasLimit ?? '0').toFixed(),
      gasPrice: new BigNumber(customFee?.gas?.gasPrice ?? '0').toFixed(),
      // gas eip1559
      gasEIP1559Limit: new BigNumber(
        customFee?.gasEIP1559?.gasLimit ?? '0',
      ).toFixed(),
      priorityFee: new BigNumber(
        customFee?.gasEIP1559?.maxPriorityFeePerGas ?? '0',
      ).toFixed(),
      maxBaseFee: originalMaxBaseFee.isGreaterThan(0)
        ? originalMaxBaseFee.toFixed()
        : (customFee?.gasEIP1559?.baseFeePerGas ?? '0'),
      // fee utxo
      feeRate: new BigNumber(customFee?.feeUTXO?.feeRate ?? '0').toFixed(),
      // fee sol
      computeUnitPrice: new BigNumber(
        customFee?.feeSol?.computeUnitPrice ?? '0',
      ).toFixed(),
      // fee ckb
      feeRateCkb: new BigNumber(customFee?.feeCkb?.feeRate ?? '0').toFixed(),

      // fee algo
      flatFee: BigNumber.max(
        customFee?.feeAlgo?.baseFee ?? '0',
        algoMinFee,
      ).toFixed(),

      // fee dot
      dotExtraTip: new BigNumber(
        customFee?.feeDot?.extraTipInDot ?? '0',
      ).toFixed(),

      // fee sui
      gasSuiPrice: customFee?.feeBudget?.gasPrice ?? '0',
      gasSuiBudget: customFee?.feeBudget?.budget ?? '0',
      computationCostBase: customFee?.feeBudget?.computationCostBase ?? '0',
      storageCost: customFee?.feeBudget?.storageCost ?? '0',
      storageRebate: customFee?.feeBudget?.storageRebate ?? '0',

      // fee neo-n3
      neoN3SystemFee: new BigNumber(customFee?.feeNeoN3?.systemFee ?? '0')
        .shiftedBy(-feeDecimals)
        .toFixed(),
      neoN3NetworkFee: new BigNumber(customFee?.feeNeoN3?.networkFee ?? '0')
        .shiftedBy(-feeDecimals)
        .toFixed(),
      neoN3PriorityFee: new BigNumber(customFee?.feeNeoN3?.priorityFee ?? '0')
        .shiftedBy(-feeDecimals)
        .toFixed(),
      starknetMaxFee: originalStarknetMaxFee,
    },
    // The new page's fields say what is wrong once one is left, not while a number is still being typed ("2" on the way
    // to 25000); after that, every change, so a fix clears it at once. Save stays off meanwhile all the same.
    mode: isRowsLayout ? 'onTouched' : 'onChange',
    reValidateMode: isRowsLayout ? 'onChange' : 'onBlur',
  });

  const watchAllFields = form.watch();
  const estimatedStarknetFee = feeSelectorItems.find(
    (item) => item.type === EFeeType.Standard && item.feeInfo.feeStarknet,
  )?.feeInfo;
  const getCustomStarknetFee = useCallback(
    (maxFee: string) => {
      if (!estimatedStarknetFee) return undefined;
      const fee = getStarknetFeeForBudget({
        feeInfo: estimatedStarknetFee,
        maxFee,
      });
      if (
        fee &&
        sendSelectedFee.feeType === EFeeType.Custom &&
        new BigNumber(maxFee).eq(originalStarknetMaxFee)
      ) {
        return customFee?.feeStarknet;
      }
      return fee;
    },
    [
      customFee?.feeStarknet,
      estimatedStarknetFee,
      originalStarknetMaxFee,
      sendSelectedFee.feeType,
    ],
  );
  const customStarknetFee = useMemo(
    () => getCustomStarknetFee(watchAllFields.starknetMaxFee),
    [getCustomStarknetFee, watchAllFields.starknetMaxFee],
  );

  const customFeeInfo = useMemo(
    () => ({
      common: customFee?.common,
      gas: customFee?.gas && {
        gasPrice: watchAllFields.gasPrice,
        gasLimit: watchAllFields.gasLimitLegacy,
        gasLimitForDisplay: watchAllFields.gasLimitLegacy,
      },
      gasEIP1559: customFee?.gasEIP1559 && {
        baseFeePerGas: customFee?.gasEIP1559?.baseFeePerGas ?? '0',
        maxPriorityFeePerGas: watchAllFields.priorityFee,
        maxFeePerGas: new BigNumber(watchAllFields.maxBaseFee ?? '0')
          .plus(watchAllFields.priorityFee ?? '0')
          .toFixed(),
        gasLimit: watchAllFields.gasEIP1559Limit,
        gasLimitForDisplay: watchAllFields.gasEIP1559Limit,
      },
      feeUTXO: customFee?.feeUTXO && {
        feeRate: watchAllFields.feeRate,
      },

      feeSol: customFee?.feeSol && {
        computeUnitPrice: watchAllFields.computeUnitPrice,
      },
      feeCkb: customFee?.feeCkb && {
        feeRate: watchAllFields.feeRateCkb,
      },

      feeAlgo: customFee?.feeAlgo && {
        baseFee: watchAllFields.flatFee,
        minFee: algoMinFee,
      },

      feeDot: customFee?.feeDot && {
        extraTipInDot: watchAllFields.dotExtraTip,
      },

      feeBudget: customFee?.feeBudget && {
        gasPrice: watchAllFields.gasSuiPrice,
        budget: watchAllFields.gasSuiBudget,
        computationCostBase: watchAllFields.computationCostBase,
        storageCost: watchAllFields.storageCost,
        storageRebate: watchAllFields.storageRebate,
      },

      feeNeoN3: customFee?.feeNeoN3 && {
        systemFee: new BigNumber(watchAllFields.neoN3SystemFee || 0)
          .shiftedBy(feeDecimals)
          .toFixed(0),
        networkFee: new BigNumber(watchAllFields.neoN3NetworkFee || 0)
          .shiftedBy(feeDecimals)
          .toFixed(0),
        priorityFee: new BigNumber(watchAllFields.neoN3PriorityFee || 0)
          .shiftedBy(feeDecimals)
          .toFixed(0),
      },
      feeStarknet: customStarknetFee,
    }),
    [
      customFee?.common,
      customFee?.gas,
      customFee?.gasEIP1559,
      customFee?.feeUTXO,
      customFee?.feeSol,
      customFee?.feeCkb,
      customFee?.feeAlgo,
      customFee?.feeDot,
      customFee?.feeBudget,
      customFee?.feeNeoN3,
      customStarknetFee,
      watchAllFields.gasPrice,
      watchAllFields.gasLimitLegacy,
      watchAllFields.priorityFee,
      watchAllFields.maxBaseFee,
      watchAllFields.gasEIP1559Limit,
      watchAllFields.feeRate,
      watchAllFields.computeUnitPrice,
      watchAllFields.feeRateCkb,
      watchAllFields.flatFee,
      watchAllFields.dotExtraTip,
      watchAllFields.gasSuiPrice,
      watchAllFields.gasSuiBudget,
      watchAllFields.computationCostBase,
      watchAllFields.storageCost,
      watchAllFields.storageRebate,
      watchAllFields.neoN3SystemFee,
      watchAllFields.neoN3NetworkFee,
      watchAllFields.neoN3PriorityFee,
      algoMinFee,
      feeDecimals,
    ],
  );

  const recommendPriorityFee = useMemo(() => {
    if (customFee?.gasEIP1559) {
      const priorityFee = new BigNumber(
        customFee?.gasEIP1559.maxPriorityFeePerGas ?? '0',
      );

      const minFeeInfo = feeSelectorItems[0];
      let maxFeeInfo = feeSelectorItems[feeSelectorItems.length - 1];

      if (maxFeeInfo?.type === EFeeType.Custom) {
        maxFeeInfo = feeSelectorItems[Math.max(0, feeSelectorItems.length - 2)];
        maxFeeInfo = maxFeeInfo || minFeeInfo;
      }

      const min = minFeeInfo?.feeInfo?.gasEIP1559?.maxPriorityFeePerGas ?? '0';
      const max = new BigNumber(
        maxFeeInfo?.feeInfo?.gasEIP1559?.maxPriorityFeePerGas ?? '0',
      )
        .times(100)
        .toFixed();

      return {
        min,
        max,
        priorityFee: priorityFee.toFixed(),
        description: `${intl.formatMessage({
          id: ETranslations.global_recommend,
        })}: ${min} - ${max} ${feeSymbol}`,
      };
    }

    return {
      max: '',
      min: '',
      description: '',
    };
  }, [customFee?.gasEIP1559, feeSelectorItems, feeSymbol, intl]);

  const recommendGasLimit = useMemo(() => {
    const feeInfo = feeSelectorItems[0]?.feeInfo ?? {};
    const gasLimit = new BigNumber(
      feeInfo.gasEIP1559?.gasLimit ?? feeInfo.gas?.gasLimit ?? '0',
    );
    const _gasLimitForDisplay = new BigNumber(
      feeInfo.gasEIP1559?.gasLimitForDisplay ??
        feeInfo.gas?.gasLimitForDisplay ??
        '0',
    );

    return {
      gasLimit: gasLimit.toFixed(),
      // description: `Estimate gas limit is ${gasLimit.toFixed()}, recommend ${
      //   _gasLimitForDisplay.isEqualTo(gasLimit) ? '1.0x' : '1.2x'
      // }`,
    };
  }, [feeSelectorItems]);

  const isSaveFeeDisabled =
    currentFeeType === EFeeType.Custom &&
    (!form.formState.isValid ||
      (!!customFee?.feeStarknet && !customStarknetFee));

  const handleValidateMaxBaseFee = useCallback(
    (value: string) => {
      const maxBaseFee = new BigNumber(value || 0);

      if (replaceTxMode && replaceTxOriginalFeeInfo?.gasEIP1559) {
        const minReplaceTxBaseFeePerGas = new BigNumber(
          replaceTxOriginalFeeInfo.gasEIP1559.baseFeePerGas,
        )
          .times(REPLACE_TX_FEE_UP_RATIO)
          .toFixed();
        if (maxBaseFee.isLessThan(minReplaceTxBaseFeePerGas)) {
          return intl.formatMessage(
            { id: atLeastMessageId },
            {
              value: minReplaceTxBaseFeePerGas,
            },
          );
        }
      } else {
        if (maxBaseFee.isNaN() || maxBaseFee.isLessThanOrEqualTo(0)) {
          setFeeAlert('');
          return intl.formatMessage(
            { id: ETranslations.form_must_greater_then_value },
            {
              value: 0,
            },
          );
        }

        const recommendMaxFee = feeSelectorItems
          .filter((item) => item.type === EFeeType.Standard)
          .map((item) => item?.feeInfo?.gasEIP1559?.maxFeePerGas ?? '0')
          .filter((item) => item !== '0');

        const recommendMaxFeeMax = BigNumber.max(...recommendMaxFee);

        if (maxBaseFee.isLessThan(customFee?.gasEIP1559?.baseFeePerGas ?? 0)) {
          setFeeAlert(
            intl.formatMessage({
              id: ETranslations.max_base_fee_lower_then_base_fee_alert_message,
            }),
          );
        } else if (maxBaseFee.isGreaterThan(recommendMaxFeeMax)) {
          setFeeAlert(
            intl.formatMessage(
              {
                id: ETranslations.fee_fee_rate_too_high,
              },
              {
                something: intl.formatMessage({
                  id: ETranslations.transaction_max_base_fee,
                }),
              },
            ),
          );
        } else {
          setFeeAlert('');
        }
      }

      return true;
    },
    [
      replaceTxMode,
      replaceTxOriginalFeeInfo?.gasEIP1559,
      intl,
      feeSelectorItems,
      customFee?.gasEIP1559?.baseFeePerGas,
      atLeastMessageId,
    ],
  );

  const handleValidatePriorityFee = useCallback(
    (value: string) => {
      const priorityFee = new BigNumber(value || 0);

      if (replaceTxMode && replaceTxOriginalFeeInfo?.gasEIP1559) {
        const minReplaceTxMaxPriorityFeePerGas = new BigNumber(
          replaceTxOriginalFeeInfo.gasEIP1559.maxPriorityFeePerGas,
        )
          .times(REPLACE_TX_FEE_UP_RATIO)
          .toFixed();
        if (priorityFee.isLessThan(minReplaceTxMaxPriorityFeePerGas)) {
          return intl.formatMessage(
            { id: atLeastMessageId },
            {
              value: minReplaceTxMaxPriorityFeePerGas,
            },
          );
        }
      } else {
        if (priorityFee.isNaN() || priorityFee.isLessThanOrEqualTo(0)) {
          setPriorityFeeAlert('');
          return intl.formatMessage(
            { id: ETranslations.form_must_greater_then_value },
            {
              value: 0,
            },
          );
        }

        if (priorityFee.isGreaterThan(recommendPriorityFee.max)) {
          setPriorityFeeAlert(
            intl.formatMessage(
              {
                id: ETranslations.form_global_error_something_higher_then_necessary,
              },
              {
                something: intl.formatMessage({
                  id: ETranslations.form__priority_fee,
                }),
              },
            ),
          );
        } else if (priorityFee.isLessThan(recommendPriorityFee.min)) {
          setPriorityFeeAlert(
            intl.formatMessage(
              {
                id: ETranslations.fee_fee_rate_too_low,
              },
              {
                'feeParam': intl.formatMessage({
                  id: ETranslations.form__priority_fee,
                }),
              },
            ),
          );
        } else {
          setPriorityFeeAlert('');
        }
      }

      return true;
    },
    [
      atLeastMessageId,
      intl,
      recommendPriorityFee.max,
      recommendPriorityFee.min,
      replaceTxMode,
      replaceTxOriginalFeeInfo?.gasEIP1559,
    ],
  );

  const handleValidateGasLimit = useCallback(
    (value: string) => {
      const gasLimit = new BigNumber(value || 0);

      if (vaultSettings?.gasLimitValidationEnabled && !isRevocation) {
        if (gasLimit.isNaN() || gasLimit.isLessThan(DEFAULT_GAS_LIMIT_MIN)) {
          return intl.formatMessage(
            { id: atLeastMessageId },
            {
              value: DEFAULT_GAS_LIMIT_MIN,
            },
          );
        }
      } else if (gasLimit.isNaN() || gasLimit.isLessThanOrEqualTo(0)) {
        return intl.formatMessage(
          { id: ETranslations.form_must_greater_then_value },
          {
            value: 0,
          },
        );
      }

      if (minimumGasLimit && gasLimit.isLessThan(minimumGasLimit)) {
        return intl.formatMessage(
          { id: atLeastMessageId },
          { value: minimumGasLimit },
        );
      }

      return true;
    },
    [
      atLeastMessageId,
      intl,
      isRevocation,
      minimumGasLimit,
      vaultSettings?.gasLimitValidationEnabled,
    ],
  );

  const handleValidateGasPrice = useCallback(
    (value: string) => {
      const gasPrice = new BigNumber(value || 0);

      if (replaceTxMode && replaceTxOriginalFeeInfo?.gas) {
        const minReplaceTxGasPrice = new BigNumber(
          replaceTxOriginalFeeInfo.gas.gasPrice,
        )
          .times(REPLACE_TX_FEE_UP_RATIO)
          .toFixed();
        if (gasPrice.isLessThan(minReplaceTxGasPrice)) {
          return intl.formatMessage(
            { id: atLeastMessageId },
            {
              value: minReplaceTxGasPrice,
            },
          );
        }
      } else {
        const recommendGasPrice = feeSelectorItems
          .filter((item) => item.type === EFeeType.Standard)
          .map((item) => item?.feeInfo?.gas?.gasPrice ?? '0')
          .filter((item) => item !== '0');

        const recommendGasPriceMax = BigNumber.max(...recommendGasPrice);
        const recommendGasPriceMin = BigNumber.min(...recommendGasPrice);

        if (gasPrice.isNaN() || gasPrice.isLessThanOrEqualTo(0)) {
          return intl.formatMessage(
            { id: ETranslations.form_must_greater_then_value },
            {
              value: 0,
            },
          );
        }

        if (gasPrice.isLessThan(recommendGasPriceMin)) {
          setFeeAlert(
            intl.formatMessage(
              {
                id: ETranslations.fee_fee_rate_too_low,
              },
              {
                'feeParam': intl.formatMessage({
                  id: ETranslations.global_gas_price,
                }),
              },
            ),
          );
        } else if (gasPrice.isGreaterThan(recommendGasPriceMax)) {
          setFeeAlert(
            intl.formatMessage(
              {
                id: ETranslations.form_global_error_something_higher_then_necessary,
              },
              {
                something: intl.formatMessage({
                  id: ETranslations.global_gas_price,
                }),
              },
            ),
          );
        } else {
          setFeeAlert('');
        }
      }

      return true;
    },
    [
      atLeastMessageId,
      feeSelectorItems,
      intl,
      replaceTxMode,
      replaceTxOriginalFeeInfo?.gas,
    ],
  );

  const handleValidateFeeRate = useCallback(
    (value: string) => {
      const feeRate = new BigNumber(value || 0);
      if (
        feeRate.isNaN() ||
        feeRate.isLessThanOrEqualTo(DEFAULT_FEER_ATE_MIN) ||
        feeRate.isGreaterThan(DEFAULT_FEE_RATE_MAX)
      ) {
        return intl.formatMessage(
          { id: ETranslations.form_fee_rate_error_out_of_range },
          { min: DEFAULT_FEER_ATE_MIN, max: DEFAULT_FEE_RATE_MAX },
        );
      }

      const recommendFeeRate = feeSelectorItems
        .filter((item) => item.type === EFeeType.Standard)
        .map((item) => item?.feeInfo.feeUTXO?.feeRate ?? '0')
        .filter((item) => item !== '0');

      const recommendFeeRateMax = BigNumber.max(...recommendFeeRate);
      const recommendFeeRateMin = BigNumber.min(...recommendFeeRate);

      if (feeRate.isLessThan(recommendFeeRateMin)) {
        setFeeAlert(
          intl.formatMessage(
            {
              id: ETranslations.fee_fee_rate_too_low,
            },
            {
              'feeParam': intl.formatMessage({
                id: ETranslations.fee_fee_rate,
              }),
            },
          ),
        );
      } else if (
        feeRate.isGreaterThan(new BigNumber(recommendFeeRateMax).times(100))
      ) {
        setFeeAlert(
          intl.formatMessage(
            {
              id: ETranslations.fee_fee_rate_too_high,
            },
            {
              'something': intl.formatMessage({
                id: ETranslations.fee_fee_rate,
              }),
            },
          ),
        );
      } else {
        setFeeAlert('');
      }
      return true;
    },
    [feeSelectorItems, intl],
  );

  const handleValidateSuiGasBudget = useCallback(
    (value: string) => {
      const gasLimit = new BigNumber(value || 0);
      if (vaultSettings?.gasLimitValidationEnabled) {
        if (gasLimit.isNaN() || gasLimit.isLessThan(BENFEN_MIN_GAS_BUDGET)) {
          return intl.formatMessage(
            { id: atLeastMessageId },
            {
              value: BENFEN_MIN_GAS_BUDGET,
            },
          );
        }
      } else if (gasLimit.isNaN() || gasLimit.isLessThanOrEqualTo(0)) {
        return intl.formatMessage(
          { id: ETranslations.form_must_greater_then_value },
          {
            value: 0,
          },
        );
      }

      return true;
    },
    [atLeastMessageId, intl, vaultSettings?.gasLimitValidationEnabled],
  );

  const handleValidateSuiGasPrice = useCallback(
    (value: string) => {
      const gasPrice = new BigNumber(value || 0);

      if (gasPrice.isNaN() || gasPrice.isLessThan(BENFEN_MIN_GAS_PRICE)) {
        return intl.formatMessage(
          { id: atLeastMessageId },
          {
            value: BENFEN_MIN_GAS_PRICE,
          },
        );
      }

      return true;
    },
    [atLeastMessageId, intl],
  );

  // A value the field can't take says what it can, never just a red ring.
  const handleValidateComputeUnitPrice = useCallback(
    (value: string) => {
      const feeRate = new BigNumber(value || 0);
      if (feeRate.isNaN() || feeRate.isLessThanOrEqualTo(0)) {
        if (!isRowsLayout) {
          return false;
        }
        return intl.formatMessage(
          { id: ETranslations.form_must_greater_then_value },
          { value: 0 },
        );
      }
      return true;
    },
    [intl, isRowsLayout],
  );

  const handleValidateFeeRateCkb = useCallback(
    (value: string) => {
      const feeRate = new BigNumber(value || 0);
      if (feeRate.isNaN() || feeRate.isLessThanOrEqualTo(0)) {
        if (!isRowsLayout) {
          return false;
        }
        return intl.formatMessage(
          { id: ETranslations.form_must_greater_then_value },
          { value: 0 },
        );
      }
      return true;
    },
    [intl, isRowsLayout],
  );

  const handleValidateFlatFee = useCallback(
    (value: string) => {
      const flatFee = new BigNumber(value || 0);
      if (flatFee.isNaN() || flatFee.isLessThanOrEqualTo(0)) {
        if (!isRowsLayout) {
          return false;
        }
        return intl.formatMessage(
          { id: ETranslations.form_must_greater_then_value },
          { value: 0 },
        );
      }

      if (flatFee.isLessThan(algoMinFee)) {
        return intl.formatMessage(
          { id: atLeastMessageId },
          {
            value: ALGO_TX_MIN_FEE,
          },
        );
      }

      return true;
    },
    [algoMinFee, atLeastMessageId, intl, isRowsLayout],
  );

  const handleValidateNeoN3Fees = useCallback(
    (value: string) => {
      const fee = new BigNumber(value || 0);

      if (fee.isNaN() || fee.isLessThan(0)) {
        return intl.formatMessage({ id: atLeastMessageId }, { value: 0 });
      }

      return true;
    },
    [atLeastMessageId, intl],
  );

  const handleApplyFeeInfo = useCallback(async () => {
    if (canSaveDefaultCustomFee) {
      void backgroundApiProxy.serviceGas.updateCustomFeeInfo({
        networkId,
        enabled: defaultCustomFeeInfoEnabled,
        customFeeInfo: defaultCustomFeeInfoEnabled
          ? omit(customFeeInfo, 'common')
          : undefined,
      });
    }

    let source = sendSelectedFee.source;

    if (isDappSuggestedFeeInfo) {
      const cleanCustomFeeInfo = pickBy(
        customFeeInfo,
        (value) => value !== undefined,
      ) as unknown as IFeeInfoUnit;
      const cleanOriginalCustomFee = pickBy(
        originalCustomFee,
        (value) => value !== undefined,
      ) as unknown as IFeeInfoUnit;

      if (cleanCustomFeeInfo.gasEIP1559 && cleanOriginalCustomFee.gas) {
        delete cleanCustomFeeInfo.gas;
      }

      if (cleanOriginalCustomFee.gasEIP1559 && cleanOriginalCustomFee.gas) {
        delete cleanOriginalCustomFee.gas;
      }

      if (!isEqual(cleanCustomFeeInfo, cleanOriginalCustomFee)) {
        source = 'wallet';
      }
    }

    onApplyFeeInfo({
      feeType: currentFeeType,
      presetIndex: currentFeeIndex,
      customFeeInfo,
      source,
    });
    if (isRowsLayout) {
      onSaved?.();
      return;
    }
    await dialog?.close();
  }, [
    canSaveDefaultCustomFee,
    currentFeeIndex,
    currentFeeType,
    customFeeInfo,
    defaultCustomFeeInfoEnabled,
    dialog,
    isDappSuggestedFeeInfo,
    isRowsLayout,
    networkId,
    onApplyFeeInfo,
    onSaved,
    originalCustomFee,
    sendSelectedFee.source,
  ]);

  // On the new page, Save is the footer's button: it follows whether the fields can be saved, and saves what they hold.
  const applyFeeInfoRef = useRef(handleApplyFeeInfo);
  applyFeeInfoRef.current = handleApplyFeeInfo;
  useEffect(() => {
    if (!isRowsLayout) {
      return;
    }
    onSaveChange?.({
      isDisabled: isSaveFeeDisabled,
      onSave: () => {
        void applyFeeInfoRef.current();
      },
    });
  }, [isRowsLayout, isSaveFeeDisabled, onSaveChange]);
  useEffect(() => {
    if (!isRowsLayout) {
      return undefined;
    }
    return () => onSaveChange?.(undefined);
  }, [isRowsLayout, onSaveChange]);
  // Enter in a field saves as Save does, once every field holds what it takes; else the first that doesn't says so and
  // takes the focus.
  const submitFields = useCallback(() => {
    void form.handleSubmit(() => applyFeeInfoRef.current())();
  }, [form]);

  const renderFeeTypeSelector = useCallback(() => {
    if (replaceTxMode) return null;
    if (!vaultSettings?.editFeeEnabled) return null;

    let _feeTitle = '';

    if (customFee?.feeUTXO) {
      _feeTitle = `${intl.formatMessage({
        id: ETranslations.fee_fee_rate,
      })} (sat/vB)`;
    } else {
      _feeTitle = intl.formatMessage(
        { id: ETranslations.content__gas_price },
        { 'network': feeSymbol },
      );
    }

    return (
      <>
        {/* <SizableText mb={6} size="$bodyMdMedium">
          {_feeTitle}
        </SizableText> */}
        <SegmentControl
          fullWidth
          value={currentFeeIndex}
          onChange={(v) => {
            const feeType = feeSelectorItems[Number(v)].type;
            setCurrentFeeIndex(Number(v));
            setCurrentFeeType(feeType);
          }}
          options={feeSelectorItems.map((item, index) => ({
            ...item,
            // The control's value is an index, and the base-fee fallback item
            // carries value 1 at index 0.
            value: index,
            label: ({ color }) => (
              <YStack>
                {/* <SizableText size="$bodyMdMedium" textAlign="center">
                  {item.icon}
                </SizableText> */}
                <SizableText
                  color={color}
                  size="$bodyMdMedium"
                  textAlign="center"
                >
                  {item.label}
                </SizableText>
                {/* <NumberSizeableText
                  color={currentFeeIndex === index ? '$text' : '$textSubdued'}
                  size="$bodySm"
                  textAlign="center"
                  formatter="value"
                >
                  {item.type === EFeeType.Custom
                    ? intl.formatMessage({ id: ETranslations.content__custom })
                    : getFeePriceNumber({
                        feeInfo: item.feeInfo,
                      })}
                </NumberSizeableText> */}
              </YStack>
            ),
          }))}
        />
      </>
    );
  }, [
    currentFeeIndex,
    customFee?.feeUTXO,
    feeSelectorItems,
    feeSymbol,
    intl,
    replaceTxMode,
    vaultSettings?.editFeeEnabled,
  ]);

  const skipFixFeeInfoDecimal = vaultSettings?.skipFixFeeInfoDecimal;
  type IWatchAllFieldsKeys = keyof typeof watchAllFields;
  const handleFormValueOnChange = useCallback(
    ({
      name,
      value,
      intRequired,
    }: {
      name: string;
      value: string | undefined;
      intRequired?: boolean;
    }) => {
      const filedName = name as IWatchAllFieldsKeys;
      // A value rewritten here ("01" to "1", a letter dropped) misses the form's own check of that change, so on the new
      // page a field already saying what is wrong went on saying it, with Save off, over a value that had become fine. A
      // field being checked (left once, or in error) is checked again on what it now holds.
      const setCleanValue = (cleanValue: string) => {
        const fieldState = form.getFieldState(filedName);
        form.setValue(filedName, cleanValue, {
          shouldValidate:
            isRowsLayout &&
            cleanValue !== value &&
            (fieldState.isTouched || fieldState.invalid),
        });
      };
      const valueBN = new BigNumber(value ?? 0);
      if (valueBN.isNaN()) {
        const formattedValue = parseFloat(value ?? '');
        setCleanValue(isNaN(formattedValue) ? '' : String(formattedValue));
        return;
      }

      if (intRequired) {
        setCleanValue(valueBN.toFixed(0));
      } else if (!value?.includes('.')) {
        setCleanValue(valueBN.toFixed());
      } else if (value?.includes('.') && !skipFixFeeInfoDecimal) {
        const dp = valueBN.decimalPlaces();
        if (dp && dp > feeDecimals) {
          form.setValue(
            filedName,
            valueBN.toFixed(feeDecimals, BigNumber.ROUND_FLOOR),
          );
          void form.trigger(filedName);
        }
      }
    },
    [feeDecimals, form, isRowsLayout, skipFixFeeInfoDecimal],
  );

  const handleValidateDotExtraTip = useCallback(
    (value: string) => {
      const extraTip = new BigNumber(value || 0);
      if (extraTip.isNaN() || extraTip.isLessThanOrEqualTo(0)) {
        if (!isRowsLayout) {
          return false;
        }
        return intl.formatMessage(
          { id: ETranslations.form_must_greater_then_value },
          { value: 0 },
        );
      }

      const minExtraTip = new BigNumber(1).shiftedBy(-feeDecimals);
      if (extraTip.isNaN() || extraTip.isLessThan(minExtraTip)) {
        return intl.formatMessage(
          {
            id: ETranslations.send_error_minimum_amount,
          },
          {
            amount: minExtraTip.toFixed(),
            token: feeSymbol,
          },
        );
      }
      return true;
    },
    [feeDecimals, feeSymbol, intl, isRowsLayout],
  );

  const handleValidateStarknetMaxFee = useCallback(
    (value: string) =>
      getCustomStarknetFee(value)
        ? true
        : intl.formatMessage({
            id: ETranslations.defi_action_invalid_amount__msg,
          }),
    [getCustomStarknetFee, intl],
  );

  // The custom fields as the new page lists them, one row each (T3.3): the same fields and checks as the form below.
  const customFeeFields = useMemo<
    {
      name: keyof typeof watchAllFields;
      label: string;
      description?: string;
      unit?: string;
      isInteger?: boolean;
      // Kept from the form below, which asks some fields for at least 0 besides their own check.
      min?: number;
      validate: (value: string) => string | boolean;
      alert?: string;
      testID: string;
    }[]
  >(() => {
    if (!isRowsLayout || !customFee) {
      return [];
    }
    const feeLabel = intl.formatMessage({ id: ETranslations.fee_fee });
    const priorityFeeLabel = intl.formatMessage({
      id: ETranslations.form__priority_fee,
    });
    const gasPriceLabel = intl.formatMessage({
      id: ETranslations.global_gas_price,
    });
    const gasLimitLabel = intl.formatMessage({
      id: ETranslations.content__gas_limit,
    });
    const feeRateLabel = intl.formatMessage({ id: ETranslations.fee_fee_rate });
    if (customFee.feeStarknet) {
      return [
        {
          name: 'starknetMaxFee',
          label: intl.formatMessage({ id: ETranslations.fee_max_fee }),
          unit: feeSymbol,
          validate: handleValidateStarknetMaxFee,
          testID: 'sig-confirm-starknet-max-fee',
        },
      ];
    }
    if (customFee.feeAlgo) {
      return [
        {
          name: 'flatFee',
          label: feeLabel,
          unit: feeSymbol,
          validate: handleValidateFlatFee,
          testID: 'signature-confirm-render-fee-editor-form-input',
        },
      ];
    }
    if (customFee.feeDot) {
      return [
        {
          name: 'dotExtraTip',
          label: priorityFeeLabel,
          unit: feeSymbol,
          min: 0,
          validate: handleValidateDotExtraTip,
          testID: SignatureConfirmTestIDs.FeeDotExtraTipInput,
        },
      ];
    }
    if (customFee.gasEIP1559) {
      return [
        {
          name: 'maxBaseFee',
          label: intl.formatMessage({
            id: ETranslations.transaction_max_base_fee,
          }),
          // The current base fee to read against, at a balance's precision rather than all nine places.
          description: replaceTxMode
            ? undefined
            : `${intl.formatMessage({ id: ETranslations.global_current })}: ${numberFormat(
                customFee.gasEIP1559.baseFeePerGas,
                {
                  formatter: 'balance',
                  formatterOptions: { keepLeadingZero: true },
                },
              )} ${feeSymbol}`,
          unit: feeSymbol,
          min: 0,
          validate: handleValidateMaxBaseFee,
          alert: feeAlert,
          testID: SignatureConfirmTestIDs.FeeMaxBaseFeeInput,
        },
        {
          name: 'priorityFee',
          label: priorityFeeLabel,
          unit: feeSymbol,
          min: 0,
          validate: handleValidatePriorityFee,
          alert: priorityFeeAlert,
          testID: SignatureConfirmTestIDs.FeePriorityFeeInput,
        },
        {
          name: 'gasEIP1559Limit',
          label: gasLimitLabel,
          isInteger: true,
          validate: handleValidateGasLimit,
          testID: SignatureConfirmTestIDs.FeeGasEIP1559LimitInput,
        },
      ];
    }
    if (customFee.feeBudget) {
      return [
        {
          name: 'gasSuiPrice',
          label: gasPriceLabel,
          unit: feeSymbol,
          min: 0,
          validate: handleValidateSuiGasPrice,
          testID: SignatureConfirmTestIDs.FeeGasSuiPriceInput,
        },
        {
          name: 'gasSuiBudget',
          label: gasLimitLabel,
          isInteger: true,
          validate: handleValidateSuiGasBudget,
          testID: SignatureConfirmTestIDs.FeeGasSuiBudgetInput,
        },
      ];
    }
    if (customFee.gas) {
      return [
        {
          name: 'gasPrice',
          label: gasPriceLabel,
          unit: feeSymbol,
          min: 0,
          validate: handleValidateGasPrice,
          testID: SignatureConfirmTestIDs.FeeGasPriceInput,
        },
        {
          name: 'gasLimitLegacy',
          label: gasLimitLabel,
          isInteger: true,
          validate: handleValidateGasLimit,
          testID: SignatureConfirmTestIDs.FeeGasLimitLegacyInput,
        },
      ];
    }
    if (customFee.feeUTXO) {
      return [
        {
          name: 'feeRate',
          label: feeRateLabel,
          unit: 'sat/vB',
          validate: handleValidateFeeRate,
          testID: SignatureConfirmTestIDs.FeeRateUtxoInput,
        },
      ];
    }
    if (customFee.feeSol) {
      return [
        {
          name: 'computeUnitPrice',
          label: priorityFeeLabel,
          unit: 'micro-lamports',
          isInteger: true,
          validate: handleValidateComputeUnitPrice,
          testID: SignatureConfirmTestIDs.FeeComputeUnitPriceInput,
        },
      ];
    }
    if (customFee.feeCkb) {
      return [
        {
          name: 'feeRateCkb',
          label: feeRateLabel,
          unit: 'shannons/kB',
          isInteger: true,
          validate: handleValidateFeeRateCkb,
          testID: SignatureConfirmTestIDs.FeeRateCkbInput,
        },
      ];
    }
    if (customFee.feeNeoN3) {
      return [
        {
          name: 'neoN3PriorityFee',
          label: priorityFeeLabel,
          unit: feeSymbol,
          validate: handleValidateNeoN3Fees,
          testID: SignatureConfirmTestIDs.FeeNeoN3PriorityFeeInput,
        },
        {
          name: 'neoN3NetworkFee',
          label: intl.formatMessage({
            id: ETranslations.swap_history_detail_network_fee,
          }),
          unit: feeSymbol,
          validate: handleValidateNeoN3Fees,
          testID: SignatureConfirmTestIDs.FeeNeoN3NetworkFeeInput,
        },
        {
          name: 'neoN3SystemFee',
          label: intl.formatMessage({ id: ETranslations.global_system_fee }),
          unit: feeSymbol,
          validate: handleValidateNeoN3Fees,
          testID: SignatureConfirmTestIDs.FeeNeoN3SystemFeeInput,
        },
      ];
    }
    return [];
  }, [
    customFee,
    feeAlert,
    feeSymbol,
    handleValidateComputeUnitPrice,
    handleValidateDotExtraTip,
    handleValidateFeeRate,
    handleValidateFeeRateCkb,
    handleValidateFlatFee,
    handleValidateGasLimit,
    handleValidateGasPrice,
    handleValidateMaxBaseFee,
    handleValidateNeoN3Fees,
    handleValidatePriorityFee,
    handleValidateStarknetMaxFee,
    handleValidateSuiGasBudget,
    handleValidateSuiGasPrice,
    intl,
    isRowsLayout,
    priorityFeeAlert,
    replaceTxMode,
  ]);

  const renderFeeEditorForm = useCallback(() => {
    if (!vaultSettings?.editFeeEnabled) return null;
    if (currentFeeType !== EFeeType.Custom || !customFee) return null;

    if (customFee.feeStarknet) {
      return (
        <Form form={form}>
          <Form.Field
            label={intl.formatMessage({ id: ETranslations.fee_max_fee })}
            name="starknetMaxFee"
            rules={{
              required: true,
              validate: handleValidateStarknetMaxFee,
            }}
          >
            <Input
              testID="sig-confirm-starknet-max-fee"
              addOns={[{ label: feeSymbol }]}
            />
          </Form.Field>
        </Form>
      );
    }

    if (customFee?.feeAlgo) {
      return (
        <Form form={form}>
          <YStack>
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.fee_fee,
              })}
              name="flatFee"
              rules={{
                required: true,
                validate: handleValidateFlatFee,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                testID="signature-confirm-render-fee-editor-form-input"
                flex={1}
                addOns={[
                  {
                    label: feeSymbol,
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.feeDot) {
      return (
        <Form form={form}>
          <YStack gap="$5">
            <Form.Field
              label={intl.formatMessage(
                {
                  id: ETranslations.form__priority_fee,
                },
                {
                  'network': feeSymbol,
                },
              )}
              name="dotExtraTip"
              rules={{
                required: true,
                min: 0,
                validate: handleValidateDotExtraTip,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeDotExtraTipInput}
                flex={1}
                addOns={[
                  {
                    label: feeSymbol,
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.gasEIP1559) {
      return (
        <Form form={form}>
          <YStack gap="$5">
            <YStack>
              <Form.Field
                label={intl.formatMessage({
                  id: ETranslations.transaction_max_base_fee,
                })}
                name="maxBaseFee"
                description={
                  replaceTxMode
                    ? null
                    : `${intl.formatMessage({
                        id: ETranslations.form_max_base_fee_description,
                      })}: ${customFee?.gasEIP1559.baseFeePerGas} ${feeSymbol}`
                }
                rules={{
                  required: true,
                  min: 0,
                  validate: handleValidateMaxBaseFee,
                  onChange: (e: { target: { name: string; value: string } }) =>
                    handleFormValueOnChange({
                      name: e.target.name,
                      value: e.target.value,
                    }),
                }}
              >
                <Input
                  testID={SignatureConfirmTestIDs.FeeMaxBaseFeeInput}
                  flex={1}
                  addOns={[
                    {
                      label: feeSymbol,
                    },
                  ]}
                />
              </Form.Field>
              {feeAlert ? (
                <SizableText color="$textCaution" size="$bodyMd" mt="$1.5">
                  {feeAlert}
                </SizableText>
              ) : null}
            </YStack>

            <YStack>
              <Form.Field
                label={intl.formatMessage({
                  id: ETranslations.form__priority_fee,
                })}
                name="priorityFee"
                description={
                  replaceTxMode ? null : recommendPriorityFee.description
                }
                rules={{
                  required: true,
                  validate: handleValidatePriorityFee,
                  min: 0,
                  onChange: (e: { target: { name: string; value: string } }) =>
                    handleFormValueOnChange({
                      name: e.target.name,
                      value: e.target.value,
                    }),
                }}
              >
                <Input
                  testID={SignatureConfirmTestIDs.FeePriorityFeeInput}
                  flex={1}
                  addOns={[
                    {
                      label: feeSymbol,
                    },
                  ]}
                />
              </Form.Field>
              {priorityFeeAlert ? (
                <SizableText color="$textCaution" size="$bodyMd" mt="$1.5">
                  {priorityFeeAlert}
                </SizableText>
              ) : null}
            </YStack>

            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.content__gas_limit,
              })}
              name="gasEIP1559Limit"
              // description={recommendGasLimit.description}
              rules={{
                required: true,
                validate: handleValidateGasLimit,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                    intRequired: true,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeGasEIP1559LimitInput}
                flex={1}
                addOns={[
                  {
                    iconName: 'UndoOutline',
                    onPress: () => {
                      form.setValue(
                        'gasEIP1559Limit',
                        recommendGasLimit.gasLimit,
                      );
                      void form.trigger('gasEIP1559Limit');
                    },
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.feeBudget) {
      return (
        <Form form={form}>
          <YStack gap="$5">
            <Form.Field
              label={intl.formatMessage(
                {
                  id: ETranslations.content__gas_price,
                },
                {
                  'network': feeSymbol,
                },
              )}
              name="gasSuiPrice"
              rules={{
                required: true,
                min: 0,
                validate: handleValidateSuiGasPrice,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                flex={1}
                testID={SignatureConfirmTestIDs.FeeGasSuiPriceInput}
              />
            </Form.Field>
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.content__gas_limit,
              })}
              name="gasSuiBudget"
              rules={{
                required: true,
                validate: handleValidateSuiGasBudget,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                    intRequired: true,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeGasSuiBudgetInput}
                flex={1}
                addOns={[
                  {
                    iconName: 'UndoOutline',
                    onPress: () => {
                      form.setValue(
                        'gasSuiBudget',
                        feeSelectorItems[0]?.feeInfo?.feeBudget?.budget ?? '0',
                      );
                      void form.trigger('gasSuiBudget');
                    },
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.gas) {
      return (
        <Form form={form}>
          <YStack gap="$5">
            <Form.Field
              label={intl.formatMessage(
                {
                  id: ETranslations.content__gas_price,
                },
                {
                  'network': feeSymbol,
                },
              )}
              name="gasPrice"
              rules={{
                required: true,
                min: 0,
                validate: handleValidateGasPrice,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                flex={1}
                testID={SignatureConfirmTestIDs.FeeGasPriceInput}
              />
            </Form.Field>
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.content__gas_limit,
              })}
              name="gasLimitLegacy"
              // description={recommendGasLimit.description}
              rules={{
                required: true,
                validate: handleValidateGasLimit,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                    intRequired: true,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeGasLimitLegacyInput}
                flex={1}
                addOns={[
                  {
                    iconName: 'UndoOutline',
                    onPress: () => {
                      form.setValue(
                        'gasLimitLegacy',
                        recommendGasLimit.gasLimit,
                      );
                      void form.trigger('gasLimitLegacy');
                    },
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.feeUTXO) {
      return (
        <Form form={form}>
          <YStack>
            <Form.Field
              name="feeRate"
              rules={{
                required: true,
                validate: handleValidateFeeRate,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeRateUtxoInput}
                addOns={[
                  {
                    label: 'sat/vB',
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.feeSol) {
      return (
        <Form form={form}>
          <YStack>
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.form__priority_fee,
              })}
              name="computeUnitPrice"
              rules={{
                required: true,
                validate: handleValidateComputeUnitPrice,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                    intRequired: true,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeComputeUnitPriceInput}
                flex={1}
                addOns={[
                  {
                    label: 'micro-lamports',
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.feeCkb) {
      return (
        <Form form={form}>
          <YStack>
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.fee_fee_rate,
              })}
              name="feeRateCkb"
              rules={{
                required: true,
                validate: handleValidateFeeRateCkb,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                    intRequired: true,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeRateCkbInput}
                flex={1}
                addOns={[
                  {
                    label: 'shannons/kB',
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }

    if (customFee?.feeNeoN3) {
      return (
        <Form form={form}>
          <YStack gap="$5">
            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.form__priority_fee,
              })}
              name="neoN3PriorityFee"
              rules={{
                required: true,
                validate: handleValidateNeoN3Fees,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeNeoN3PriorityFeeInput}
                flex={1}
                addOns={[
                  {
                    label: feeSymbol,
                  },
                ]}
              />
            </Form.Field>

            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_network_fee,
              })}
              name="neoN3NetworkFee"
              rules={{
                required: true,
                validate: handleValidateNeoN3Fees,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeNeoN3NetworkFeeInput}
                flex={1}
                addOns={[
                  {
                    label: feeSymbol,
                  },
                ]}
              />
            </Form.Field>

            <Form.Field
              label={intl.formatMessage({
                id: ETranslations.global_system_fee,
              })}
              name="neoN3SystemFee"
              rules={{
                required: true,
                validate: handleValidateNeoN3Fees,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                  }),
              }}
            >
              <Input
                testID={SignatureConfirmTestIDs.FeeNeoN3SystemFeeInput}
                flex={1}
                addOns={[
                  {
                    label: feeSymbol,
                  },
                ]}
              />
            </Form.Field>
          </YStack>
        </Form>
      );
    }
  }, [
    currentFeeType,
    customFee,
    feeAlert,
    feeSymbol,
    form,
    feeSelectorItems,
    handleFormValueOnChange,
    handleValidateComputeUnitPrice,
    handleValidateDotExtraTip,
    handleValidateFeeRate,
    handleValidateFeeRateCkb,
    handleValidateFlatFee,
    handleValidateGasLimit,
    handleValidateGasPrice,
    handleValidateMaxBaseFee,
    handleValidatePriorityFee,
    handleValidateStarknetMaxFee,
    handleValidateSuiGasBudget,
    handleValidateSuiGasPrice,
    handleValidateNeoN3Fees,
    intl,
    priorityFeeAlert,
    recommendGasLimit.gasLimit,
    recommendPriorityFee.description,
    replaceTxMode,
    vaultSettings?.editFeeEnabled,
  ]);

  const feeOverviewItems = useMemo(() => {
    let feeInfoItems: IFeeInfoItem[] = [];

    const fee =
      (currentFeeType === EFeeType.Custom
        ? customFee
        : feeSelectorItems[currentFeeIndex]?.feeInfo) ?? {};

    if (fee.feeStarknet) {
      const estimated = calculateStarknetMinFee({
        feeInfo: estimatedStarknetFee ?? fee,
      });
      feeInfoItems = [
        {
          label: intl.formatMessage({
            id: ETranslations.global_est_network_fee,
          }),
          nativeValue: estimated.toFixed(),
          nativeSymbol,
        },
      ];
      if (currentFeeType !== EFeeType.Custom) {
        feeInfoItems.push({
          label: intl.formatMessage({ id: ETranslations.fee_max_fee }),
          nativeValue: calculateStarknetTotalFee({ feeInfo: fee }).toFixed(),
          nativeSymbol,
        });
      }
    } else if (fee.feeAlgo) {
      let feeAlgo = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        feeAlgo = new BigNumber(watchAllFields.flatFee || 0);
      } else {
        feeAlgo = new BigNumber(fee.feeAlgo.baseFee || 0);
      }

      const feeInNative = calculateTotalFeeNative({
        amount: feeAlgo,
        feeInfo: fee,
        withoutBaseFee: true,
      });

      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee }),
          nativeValue: feeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(feeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    } else if (fee.feeDot) {
      let extraTip = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        extraTip = new BigNumber(watchAllFields.dotExtraTip || '0');
      } else {
        extraTip = new BigNumber(fee.feeDot.extraTipInDot || '0');
      }

      const max = new BigNumber(fee.gas?.gasLimit || '0')
        .multipliedBy(fee.gas?.gasPrice || '0')
        .plus(extraTip)
        .toFixed();

      const maxFeeInNative = calculateTotalFeeNative({
        amount: max,
        feeInfo: fee,
        withoutBaseFee: true,
      });

      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee }),
          nativeValue: maxFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(maxFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    } else if (fee.gasEIP1559) {
      let limit = new BigNumber(0);
      let priorityFee = new BigNumber(0);
      let maxFee = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        limit = new BigNumber(watchAllFields.gasEIP1559Limit || 0);
        priorityFee = new BigNumber(watchAllFields.priorityFee || 0);
        maxFee = new BigNumber(watchAllFields.maxBaseFee || 0).plus(
          watchAllFields.priorityFee || 0,
        );
      } else {
        limit = new BigNumber(
          fee.gasEIP1559.gasLimitForDisplay || fee.gasEIP1559.gasLimit,
        );
        priorityFee = new BigNumber(fee.gasEIP1559.maxPriorityFeePerGas);
        maxFee = new BigNumber(fee.gasEIP1559.maxFeePerGas);
      }
      const expectedFeeInNative = calculateTotalFeeNative({
        amount: priorityFee
          .plus(fee.gasEIP1559.baseFeePerGas || 0)
          .times(limit || 0),
        feeInfo: fee,
      });
      const maxFeeInNative = calculateTotalFeeNative({
        amount: maxFee.times(limit || 0),
        feeInfo: fee,
      });

      feeInfoItems = [
        vaultSettings?.withL1BaseFee &&
        new BigNumber(fee.common.baseFee ?? 0).gt(0)
          ? {
              label: intl.formatMessage({ id: ETranslations.fee_l1_base_fee }),
              customValue: fee.common.baseFee,
              customSymbol: feeSymbol,
            }
          : null,
        {
          label: intl.formatMessage({ id: ETranslations.fee_expected_fee }),
          nativeValue: expectedFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(expectedFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_max_fee }),
          nativeValue: maxFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(maxFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ].filter(Boolean) as IFeeInfoItem[];
    } else if (fee.feeBudget) {
      let gasPrice = new BigNumber(0);

      if (currentFeeType === EFeeType.Custom) {
        gasPrice = new BigNumber(watchAllFields.gasSuiPrice || 0);
      } else {
        gasPrice = new BigNumber(fee.feeBudget.gasPrice);
      }
      const currFeeInfo = {
        ...fee,
        feeBudget: {
          ...fee.feeBudget,
          gasPrice: gasPrice.toFixed(),
        },
      };

      const gasUsed = calculateSuiTotalFee({
        feeInfo: currFeeInfo,
      });

      const maxFeeInNative = calculateTotalFeeNative({
        amount: new BigNumber(watchAllFields.gasSuiBudget).shiftedBy(
          -feeDecimals,
        ),
        feeInfo: currFeeInfo,
      });

      const expectedFeeInNative = calculateTotalFeeNative({
        amount: gasUsed.shiftedBy(-feeDecimals),
        feeInfo: currFeeInfo,
      });

      feeInfoItems = [
        vaultSettings?.withL1BaseFee &&
        new BigNumber(fee.common.baseFee ?? 0).gt(0)
          ? {
              label: intl.formatMessage({ id: ETranslations.fee_l1_base_fee }),
              customValue: fee.common.baseFee,
              customSymbol: feeSymbol,
            }
          : null,
        {
          label: intl.formatMessage({ id: ETranslations.global_gas_price }),
          customValue: gasPrice.toFixed(),
          customSymbol: feeSymbol,
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_expected_fee }),
          nativeValue: expectedFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(expectedFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_max_fee }),
          nativeValue: maxFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(maxFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ].filter(Boolean) as IFeeInfoItem[];
    } else if (fee.gas) {
      let limit = new BigNumber(0);
      let gasPrice = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        limit = new BigNumber(watchAllFields.gasLimitLegacy || 0);
        gasPrice = new BigNumber(watchAllFields.gasPrice || 0);
      } else {
        limit = new BigNumber(fee.gas.gasLimitForDisplay || fee.gas.gasLimit);
        gasPrice = new BigNumber(fee.gas.gasPrice);
      }

      const maxFeeInNative = calculateTotalFeeNative({
        amount: gasPrice.times(limit),
        feeInfo: fee,
      });

      feeInfoItems = [
        vaultSettings?.withL1BaseFee &&
        new BigNumber(fee.common.baseFee ?? 0).gt(0)
          ? {
              label: intl.formatMessage({ id: ETranslations.fee_l1_base_fee }),
              customValue: fee.common.baseFee,
              customSymbol: feeSymbol,
            }
          : null,
        {
          label: intl.formatMessage({ id: ETranslations.global_gas_price }),
          customValue: gasPrice.toFixed(),
          customSymbol: feeSymbol,
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_max_fee }),
          nativeValue: maxFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(maxFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ].filter(Boolean) as IFeeInfoItem[];
    } else if (fee.feeUTXO) {
      let feeRate = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        feeRate = new BigNumber(watchAllFields.feeRate || 0);
      } else {
        feeRate = new BigNumber(fee.feeUTXO.feeRate || 0);
      }

      const feeInNative = calculateTotalFeeNative({
        amount: feeRate.times(unsignedTxs[0]?.txSize || 0),
        feeInfo: fee,
      });

      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee_rate }),
          customValue: feeRate.toFixed() ?? '0',
          customSymbol: 'sat/vB',
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee }),
          nativeValue: feeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(feeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    } else if (fee.feeTron) {
      const maxFeeInNative = calculateTotalFeeNative({
        amount: '0',
        feeInfo: fee,
      });
      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.trx_consumed }),
          nativeValue: maxFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(maxFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    } else if (fee.feeSol && estimateFeeParams?.estimateFeeParamsSol) {
      let computeUnitPrice = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        computeUnitPrice = new BigNumber(watchAllFields.computeUnitPrice || 0);
      } else {
        computeUnitPrice = new BigNumber(fee.feeSol?.computeUnitPrice || 0);
      }

      const { computeUnitLimit, baseFee, computeUnitPriceDecimals } =
        estimateFeeParams.estimateFeeParamsSol;
      const max = calculateSolTotalFee({
        computeUnitPrice,
        computeUnitLimit,
        baseFee,
        computeUnitPriceDecimals,
        feeInfo: fee,
      });

      const maxFeeInNative = calculateTotalFeeNative({
        amount: max,
        feeInfo: fee,
        withoutBaseFee: true,
      });

      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee }),
          nativeValue: maxFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(maxFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    } else if (fee.feeCkb) {
      let feeRate = new BigNumber(0);
      if (currentFeeType === EFeeType.Custom) {
        feeRate = new BigNumber(watchAllFields.feeRateCkb || 0);
      } else {
        feeRate = new BigNumber(fee.feeCkb.feeRate || 0);
      }

      const max = calculateCkbTotalFee({
        feeRate,
        txSize: unsignedTxs[0]?.txSize || 0,
        feeInfo: fee,
      });

      const feeInNative = calculateTotalFeeNative({
        amount: max,
        feeInfo: fee,
        withoutBaseFee: true,
      });

      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee_rate }),
          customValue: feeRate.toFixed() ?? '0',
          customSymbol: 'shannons/kB',
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee }),
          nativeValue: feeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(feeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    } else if (fee.feeNeoN3) {
      let systemFee = new BigNumber(0);
      let networkFee = new BigNumber(0);
      let priorityFee = new BigNumber(0);

      if (currentFeeType === EFeeType.Custom) {
        systemFee = new BigNumber(watchAllFields.neoN3SystemFee || 0);
        networkFee = new BigNumber(watchAllFields.neoN3NetworkFee || 0);
        priorityFee = new BigNumber(watchAllFields.neoN3PriorityFee || 0);
      } else {
        systemFee = new BigNumber(fee.feeNeoN3.systemFee || 0).shiftedBy(
          -feeDecimals,
        );
        networkFee = new BigNumber(fee.feeNeoN3.networkFee || 0).shiftedBy(
          -feeDecimals,
        );
        priorityFee = new BigNumber(fee.feeNeoN3.priorityFee || 0).shiftedBy(
          -feeDecimals,
        );
      }

      const totalFee =
        currentFeeType === EFeeType.Custom
          ? systemFee.plus(networkFee).plus(priorityFee)
          : calculateNeoN3TotalFee({ feeInfo: fee });
      const totalFeeInNative = calculateTotalFeeNative({
        amount: totalFee,
        feeInfo: fee,
      });

      feeInfoItems = [
        {
          label: intl.formatMessage({ id: ETranslations.form__priority_fee }),
          customValue: priorityFee.toFixed(),
          customSymbol: feeSymbol,
        },
        {
          label: intl.formatMessage({
            id: ETranslations.swap_history_detail_network_fee,
          }),
          customValue: networkFee.toFixed(),
          customSymbol: feeSymbol,
        },
        {
          label: intl.formatMessage({ id: ETranslations.global_system_fee }),
          customValue: systemFee.toFixed(),
          customSymbol: feeSymbol,
        },
        {
          label: intl.formatMessage({ id: ETranslations.fee_fee }),
          nativeValue: totalFeeInNative,
          nativeSymbol,
          fiatValue: new BigNumber(totalFeeInNative)
            .times(nativeTokenPrice || 0)
            .toFixed(),
        },
      ];
    }

    return feeInfoItems;
  }, [
    currentFeeType,
    customFee,
    feeSelectorItems,
    currentFeeIndex,
    estimateFeeParams?.estimateFeeParamsSol,
    estimatedStarknetFee,
    intl,
    nativeSymbol,
    nativeTokenPrice,
    watchAllFields.flatFee,
    watchAllFields.dotExtraTip,
    watchAllFields.gasEIP1559Limit,
    watchAllFields.priorityFee,
    watchAllFields.maxBaseFee,
    watchAllFields.gasSuiPrice,
    watchAllFields.gasSuiBudget,
    watchAllFields.gasLimitLegacy,
    watchAllFields.gasPrice,
    watchAllFields.feeRate,
    watchAllFields.computeUnitPrice,
    watchAllFields.feeRateCkb,
    watchAllFields.neoN3SystemFee,
    watchAllFields.neoN3NetworkFee,
    watchAllFields.neoN3PriorityFee,
    vaultSettings?.withL1BaseFee,
    feeSymbol,
    feeDecimals,
    unsignedTxs,
  ]);
  const renderFeeOverview = useCallback(
    () => (
      <>
        {feeOverviewItems.map((feeInfo, index) => (
          <FeeInfoItem
            feeInfo={feeInfo}
            key={index}
            {...(index !== 0 && {
              pt: '$2',
            })}
          />
        ))}
      </>
    ),
    [feeOverviewItems],
  );

  const feeDetailsItems = useMemo(() => {
    const feeInfoItems: IFeeInfoItem[] = [];

    const fee =
      currentFeeType === EFeeType.Custom
        ? customFee
        : feeSelectorItems[currentFeeIndex]?.feeInfo;
    if (fee?.feeTron) {
      if (fee.feeTron.requiredBandwidth) {
        feeInfoItems.push({
          label: intl.formatMessage({ id: ETranslations.bandwidth_consumed }),
          customValue: String(fee.feeTron.requiredBandwidth),
          customSymbol: intl.formatMessage({
            id: ETranslations.bandwidth_energy_bandwidth,
          }),
        });
      }

      if (fee.feeTron.requiredEnergy) {
        feeInfoItems.push({
          label: intl.formatMessage({ id: ETranslations.energy_consumed }),
          customValue: String(fee.feeTron.requiredEnergy),
          customSymbol: intl.formatMessage({
            id: ETranslations.bandwidth_energy_energy,
          }),
        });
      }
    } else if (isMultiTxs && fee?.gasEIP1559) {
      feeInfoItems.push({
        label: intl.formatMessage({ id: ETranslations.fee_max_fee }),
        customValue: fee.gasEIP1559.maxFeePerGas,
        customSymbol: fee.common.feeSymbol,
      });
      feeInfoItems.push({
        label: intl.formatMessage({ id: ETranslations.form__priority_fee }),
        customValue: fee.gasEIP1559.maxPriorityFeePerGas,
        customSymbol: fee.common.feeSymbol,
      });
    } else if (isMultiTxs && fee?.gas) {
      feeInfoItems.push({
        label: intl.formatMessage({ id: ETranslations.global_gas_price }),
        customValue: fee.gas.gasPrice,
        customSymbol: fee.common.feeSymbol,
      });
    }

    return feeInfoItems;
  }, [
    currentFeeIndex,
    currentFeeType,
    customFee,
    feeSelectorItems,
    intl,
    isMultiTxs,
  ]);
  const renderFeeDetails = useCallback(
    () => (
      <>
        {feeDetailsItems.map((feeInfo, index) => (
          <FeeInfoItem
            {...(index !== 0 && {
              pt: '$2',
            })}
            feeInfo={feeInfo}
            key={index}
          />
        ))}
      </>
    ),
    [feeDetailsItems],
  );

  useEffect(() => {
    const callback = (
      event: IAppEventBusPayload[EAppEventBusNames.TxFeeInfoChanged],
    ) => {
      setFeeSelectorItems(event.feeSelectorItems);
    };
    appEventBus.on(EAppEventBusNames.TxFeeInfoChanged, callback);
    return () => {
      appEventBus.off(EAppEventBusNames.TxFeeInfoChanged, callback);
    };
  }, []);

  if (!customFee?.common) {
    return null;
  }

  if (isRowsLayout) {
    const setAsDefaultText = intl.formatMessage(
      { id: ETranslations.tx_confirm_fee_set_as_default__title },
      { network: (network as { name?: string } | undefined)?.name ?? '' },
    );
    return (
      <YStack>
        <YStack>
          {customFeeFields.map((customFeeField, index) => (
            <SignatureConfirmFieldRow
              key={customFeeField.name}
              // With a keyboard at hand the first field is ready to type in; on a touch screen that would only throw up the
              // keyboard over the fee.
              autoFocus={index === 0 && CAN_AUTO_FOCUS_FIELD}
              onSubmit={submitFields}
              control={form.control}
              name={customFeeField.name}
              rules={{
                // Left empty, the field just keeps Save off; a value under the least it takes says so.
                required: true,
                ...(isNil(customFeeField.min)
                  ? {}
                  : {
                      min: {
                        value: customFeeField.min,
                        message: intl.formatMessage(
                          { id: ETranslations.tx_confirm_fee_at_least__msg },
                          { value: customFeeField.min },
                        ),
                      },
                    }),
                validate: customFeeField.validate,
                onChange: (e: { target: { name: string; value: string } }) =>
                  handleFormValueOnChange({
                    name: e.target.name,
                    value: e.target.value,
                    intRequired: customFeeField.isInteger,
                  }),
              }}
              label={customFeeField.label}
              description={customFeeField.description}
              unit={customFeeField.unit}
              isInteger={customFeeField.isInteger}
              alert={customFeeField.alert}
              testID={customFeeField.testID}
            />
          ))}
        </YStack>
        <YStack mt="$4" pt="$1">
          {/* A line of its own rather than this block's top border: iOS drops a one-sided hairline border when what is
              above ends on a part of a point, as the words under a field can. */}
          <YStack
            position="absolute"
            top={0}
            left={0}
            right={0}
            {...CONFIRM_HAIRLINE}
            pointerEvents="none"
          />
          {[...feeDetailsItems, ...(isMultiTxs ? [] : feeOverviewItems)].map(
            (feeInfo, index) => (
              <CustomFeeValueRow feeInfo={feeInfo} key={index} />
            ),
          )}
          {canSaveDefaultCustomFee ? (
            // The whole line is the switch: its words name it for a screen reader, and a tap on them toggles it.
            <XStack
              {...getSignatureConfirmPressProps(() =>
                setDefaultCustomFeeInfoEnabled(!defaultCustomFeeInfoEnabled),
              )}
              role="switch"
              aria-checked={defaultCustomFeeInfoEnabled}
              aria-label={setAsDefaultText}
              tabIndex={0}
              py="$3"
              mx="$-2"
              px="$2"
              borderRadius="$2"
              alignItems="center"
              justifyContent="space-between"
              gap="$4"
            >
              <SizableText size="$bodyMd" color="$textSubdued" flexShrink={1}>
                {setAsDefaultText}
              </SizableText>
              {/* Only the line's picture of the switch: the line is the one reached with Tab (the switch always takes a tab
              stop of its own on the web, so it is made inert). */}
              <YStack ref={markInertOnWeb} pointerEvents="none" aria-hidden>
                <Switch
                  testID={SignatureConfirmTestIDs.TxFeeCustomDefault}
                  size={isConfirmWide ? 'small' : undefined}
                  value={defaultCustomFeeInfoEnabled}
                  onChange={setDefaultCustomFeeInfoEnabled}
                />
              </YStack>
            </XStack>
          ) : null}
        </YStack>
      </YStack>
    );
  }

  return (
    <>
      <ScrollView mx="$-5" px="$5" pb="$5" maxHeight="$80">
        <Stack gap="$5">
          {renderFeeTypeSelector()}
          {currentFeeType === EFeeType.Custom && isDappSuggestedFeeInfo ? (
            <Notice
              icon="GasOutline"
              type="info"
              title={intl.formatMessage({
                id: ETranslations.network_fee_suggested_by_dapp_description,
              })}
            />
          ) : null}
          {renderFeeEditorForm()}
          {!canSaveDefaultCustomFee ||
          currentFeeType !== EFeeType.Custom ||
          !customFee ? null : (
            <Checkbox
              testID="signature-confirm-checkbox"
              value={defaultCustomFeeInfoEnabled}
              onChange={() => {
                setDefaultCustomFeeInfoEnabled(!defaultCustomFeeInfoEnabled);
              }}
              description={intl.formatMessage(
                {
                  id: ETranslations.edit_fee_custom_set_as_default_description,
                },
                {
                  network: (network as { name?: string } | undefined)?.name,
                },
              )}
            />
          )}
        </Stack>
      </ScrollView>
      <Stack
        pt="$4"
        borderTopWidth={StyleSheet.hairlineWidth}
        borderTopColor="$borderSubdued"
      >
        {renderFeeDetails()}
        {isMultiTxs ? null : renderFeeOverview()}
        {vaultSettings?.editFeeEnabled ? (
          <Button
            testID="signature-confirm-btn"
            mt="$4"
            disabled={isSaveFeeDisabled}
            variant="primary"
            size="large"
            $gtMd={
              {
                size: 'medium',
              } as any
            }
            onPress={handleApplyFeeInfo}
          >
            {intl.formatMessage({ id: ETranslations.action_save })}
          </Button>
        ) : null}
      </Stack>
    </>
  );
}

export { TxFeeEditor };
