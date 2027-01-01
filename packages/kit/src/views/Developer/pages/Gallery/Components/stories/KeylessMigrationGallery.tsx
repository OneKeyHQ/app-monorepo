import { useEffect, useMemo, useState } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import { type RouteProp, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Button, ScrollView, Stack, Toast } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { AddListItem } from '@onekeyhq/kit/src/views/AccountManagerStacks/components/AddListItem';
import { KeylessMigrationAddressSetupContent } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationAddressSetupContent';
import { KeylessMigrationNetworksContent } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationNetworksContent';
import {
  type IKeylessMigrationPreTransferStage,
  KeylessMigrationPreTransferContent,
  useTransferReviewState,
} from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationPreTransferContent';
import { KeylessMigrationPreviewContent } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationPreviewContent';
import {
  KeylessMigrationScanningContent,
  KeylessMigrationScanningFooter,
} from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationScanningContent';
import { KeylessMigrationTargetSetupContent } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationTargetSetupContent';
import {
  KeylessMigrationSourceAccountsContent,
  KeylessMigrationTargetAccountContent,
} from '@onekeyhq/kit/src/views/KeylessMigration/components/MigrationAccountListContent';
import {
  type IMigrationFooterSelection,
  MigrationSelectionFooterActions,
  getNetworkSelectionText,
  getSourceAccountSelection,
} from '@onekeyhq/kit/src/views/KeylessMigration/components/MigrationSelectionFooterActions';
import { PreviewFooter } from '@onekeyhq/kit/src/views/KeylessMigration/components/PreviewFooter';
import { KeylessMigrationStepBar } from '@onekeyhq/kit/src/views/KeylessMigration/KeylessMigrationStepBar';
import { getKeylessMigrationCopy } from '@onekeyhq/kit/src/views/KeylessMigration/keylessSunsetCopy';
import { sumPreviewValue } from '@onekeyhq/kit/src/views/KeylessMigration/migrationPreview';
import { getTransferCopy } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/transferCopy';
import { TransferProgress } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/TransferProgress';
import { showNativeApproval } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/TransferReview';
import { useFeeSelection } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/useFeeSelection';
import { useTransferView } from '@onekeyhq/kit/src/views/KeylessMigration/transfer/useTransferView';
import { requestMigrationSubsidyChoice } from '@onekeyhq/kit/src/views/KeylessMigration/useMigrationSubsidy';
import { usePreviewSelection } from '@onekeyhq/kit/src/views/KeylessMigration/usePreviewSelection';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  getRetiredPresetNetwork,
  presetNetworksMap,
} from '@onekeyhq/shared/src/config/presetNetworks';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EGalleryRoutes,
  IKeylessMigrationGalleryParamList,
  IKeylessMigrationGalleryStep,
} from '@onekeyhq/shared/src/routes';
import {
  isMigrationSubmitted,
  migrationNetAsset,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { getMigrationFeeOrder } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import { migrationNativeRisks } from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationAccountOption,
  type IKeylessMigrationChainPlan,
  type IKeylessMigrationFilteredToken,
  type IKeylessMigrationNetworkIssue,
  type IKeylessMigrationNetworkOption,
  type IKeylessMigrationPlan,
  type IKeylessMigrationProgress,
  type IKeylessMigrationWalletMissingAddresses,
} from '@onekeyhq/shared/types/keylessMigration';

import { useAddressExamples } from './KeylessMigrationAddressExamples';
import {
  type IFooterAuditWidth,
  KeylessMigrationFooterAuditControls,
  KeylessMigrationFooterExamples,
} from './KeylessMigrationFooterExamples';
import { fundingExamples } from './KeylessMigrationFundingExamples';
import { KeylessMigrationGalleryHeader } from './KeylessMigrationGalleryHeader';
import {
  KeylessMigrationGalleryLayout,
  ToggleRow,
} from './KeylessMigrationGalleryLayout';
import { useScanExamples } from './KeylessMigrationScanExamples';

type IRouteProp = RouteProp<
  IKeylessMigrationGalleryParamList,
  EGalleryRoutes.ComponentKeylessMigration
>;

const STEP_TABS: Array<{
  value: IKeylessMigrationGalleryStep;
  label: string;
  stepNum: number;
}> = [
  { value: 'step1', label: '1. Source', stepNum: 1 },
  { value: 'step2', label: '2. Target Wallet', stepNum: 2 },
  { value: 'step3', label: '3. Target Account', stepNum: 3 },
  { value: 'step4', label: '4. Networks', stepNum: 4 },
  { value: 'step5', label: '5. Address Setup', stepNum: 5 },
  { value: 'step6a', label: '6a. Scanning', stepNum: 6 },
  { value: 'step6b', label: '6b. Review', stepNum: 6 },
  { value: 'step7', label: '7. Pre-Transfer', stepNum: 7 },
  { value: 'step8', label: '8. Progress', stepNum: 8 },
];

const MOCK_SOURCE_WALLET = {
  id: 'hd-keyless-demo',
  name: 'Keyless Wallet',
  type: 'hd',
  backuped: true,
  avatarInfo: {
    img: 'fox',
  },
  keylessDetailsInfo: {
    keylessOwnerId: 'gallery-demo-owner',
    keylessProvider: EOAuthSocialLoginProvider.Google,
  },
} as IDBWallet;

const MOCK_TARGET_WALLETS = [
  {
    id: 'hd-target-1',
    name: 'Main HD Wallet',
    type: 'hd',
    backuped: true,
    avatarInfo: {
      img: 'panda',
    },
  } as IDBWallet,
  {
    id: 'hd-target-unbacked',
    name: 'New HD Wallet',
    type: 'hd',
    backuped: false,
    avatarInfo: {
      img: 'bear',
    },
  } as IDBWallet,
  {
    id: 'hw-target-1',
    name: 'OneKey Pro',
    type: 'hw',
    backuped: true,
    deviceType: EDeviceType.Pro,
    avatarInfo: {
      img: EDeviceType.Pro,
    },
  } as unknown as IDBWallet,
];

const MOCK_SOURCE_ACCOUNTS: IKeylessMigrationAccountOption[] = [
  {
    id: 'hd-keyless-demo--0',
    idHash:
      '0x9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    name: 'Account #1',
    cachedTotalFiatValueUsd: '3420.50',
    isIndexedAccount: true,
  },
  {
    id: 'hd-keyless-demo--1',
    idHash:
      '0x4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a',
    name: 'Trading Vault',
    cachedTotalFiatValueUsd: '0',
    isIndexedAccount: true,
  },
  {
    id: 'hd-keyless-demo--2',
    idHash:
      '0xef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d',
    name: 'Account #3',
    cachedTotalFiatValueUsd: undefined,
    isIndexedAccount: true,
  },
];

const MOCK_TARGET_ACCOUNTS: IKeylessMigrationAccountOption[] = [
  {
    id: 'hd-target-1--0',
    idHash:
      '0xe7f6c011776e8db7cd330b54174fd76f7d0216b612387a5ffcfb81e6f0919683',
    name: 'Account #1',
    cachedTotalFiatValueUsd: '128.00',
    isIndexedAccount: true,
  },
  {
    id: 'hd-target-1--1',
    idHash:
      '0x7902699be42c8a8e46fbbb4501726517e86b22c56a189f7625a6da49081b2451',
    name: 'Cold Storage',
    cachedTotalFiatValueUsd: undefined,
    isIndexedAccount: true,
  },
];

const MOCK_NETWORKS: IKeylessMigrationNetworkOption[] = [
  {
    id: 'evm--1',
    name: 'Ethereum',
    shortName: 'ETH',
    logoURI: presetNetworksMap.eth?.logoURI,
    enabledByDefault: true,
    hasCachedBalance: true,
    cachedFiatValue: '2450.00',
  },
  {
    id: 'evm--10',
    name: 'Optimism',
    shortName: 'OP',
    logoURI: presetNetworksMap.optimism?.logoURI,
    enabledByDefault: true,
    hasCachedBalance: true,
    cachedFiatValue: '120.50',
  },
  {
    id: 'sol--101',
    name: 'Solana',
    shortName: 'SOL',
    logoURI: presetNetworksMap.sol?.logoURI,
    enabledByDefault: true,
    hasCachedBalance: false,
  },
  {
    id: 'cosmos--cosmoshub-4',
    name: 'Cosmos Hub',
    shortName: 'ATOM',
    logoURI: presetNetworksMap.cosmoshub?.logoURI,
    enabledByDefault: false,
    hasCachedBalance: false,
  },
];

const MOCK_FILTERED_TOKENS: IKeylessMigrationFilteredToken[] =
  MOCK_NETWORKS.slice(0, 2).map((network, index) => {
    const account = MOCK_SOURCE_ACCOUNTS[index];
    const tokenAddress = `0x${String(index + 3).repeat(40)}`;
    return {
      id: `${network.id}::${account.id}::${tokenAddress}`,
      networkId: network.id,
      networkName: network.name,
      networkLogoURI: network.logoURI,
      sourceAccountId: account.id,
      sourceAccountName: account.name,
      sourceAddress: `0x${String(index + 1).repeat(40)}`,
      tokenAddress,
      symbol: index === 0 ? 'DROP' : 'BONUS',
      name: index === 0 ? 'Demo Drop' : 'Demo Bonus',
      balanceParsed: index === 0 ? '250' : '1234567890.0123456789',
      fiatValue: index === 0 ? '12.50' : undefined,
    };
  });

function withGalleryDetails(
  chain: IKeylessMigrationChainPlan,
): IKeylessMigrationChainPlan {
  const networkLogoURI =
    chain.networkLogoURI ??
    MOCK_NETWORKS.find((network) => network.id === chain.networkId)?.logoURI;
  return {
    ...chain,
    networkLogoURI,
    items: chain.items.map((item) => ({
      ...item,
      sourceAccountId: chain.sourceAccountId,
      sourceAccountName: chain.sourceAccountName,
      sourceAddress: chain.sourceAddress,
      networkLogoURI,
      targetAddress: chain.targetAddress,
    })),
  };
}

const MOCK_CHAIN_READY = withGalleryDetails({
  groupKey: 'evm--1::acc0',
  networkId: 'evm--1',
  networkName: 'Ethereum',
  sourceAccountId: 'acc0-evm',
  sourceAccountName: 'Account #1',
  sourceAddress: '0x1111111111111111111111111111111111111111',
  targetAccountId: 'dst0-evm',
  targetAddress: '0x2222222222222222222222222222222222222222',
  nativeSymbol: 'ETH',
  nativeBalance: '0.5',
  estimatedTotalGasNative: '0.00014',
  usesSubsidy: false,
  insufficientGas: false,
  unsupportedTarget: false,
  items: [
    {
      id: 'evm--1::acc0::usdt',
      networkId: 'evm--1',
      networkName: 'Ethereum',
      sourceWalletId: 'hd-keyless-demo',
      sourceAccountId: 'acc0-evm',
      sourceAccountName: 'Account #1',
      sourceAddress: '0x1111111111111111111111111111111111111111',
      tokenAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      balance: '500',
      balanceParsed: '500',
      fiatValue: '500.00',
      isNative: false,
      isNativeMaxSweep: false,
      status: EKeylessMigrationItemStatus.Ready,
      payer: 'user',
      estimatedFeeNative: '0.00014',
      estimatedFeeFiat: '0.42',
      estimatedFeeSymbol: 'ETH',
    },
    {
      id: 'evm--1::acc0::native',
      networkId: 'evm--1',
      networkName: 'Ethereum',
      sourceWalletId: 'hd-keyless-demo',
      sourceAccountId: 'acc0-evm',
      sourceAccountName: 'Account #1',
      sourceAddress: '0x1111111111111111111111111111111111111111',
      tokenAddress: '',
      symbol: 'ETH',
      name: 'Ethereum',
      decimals: 18,
      balance: '0.5',
      balanceParsed: '0.5',
      fiatValue: '1500.00',
      isNative: true,
      isNativeMaxSweep: true,
      status: EKeylessMigrationItemStatus.Ready,
      payer: 'user',
      estimatedFeeNative: '0.000063',
      estimatedFeeFiat: '0.189',
      estimatedFeeSymbol: 'ETH',
    },
  ],
});

const MOCK_CHAIN_SUBSIDIZED = withGalleryDetails({
  groupKey: 'evm--10::acc0',
  networkId: 'evm--10',
  networkName: 'Optimism',
  sourceAccountId: 'acc0-op',
  sourceAccountName: 'Account #1',
  sourceAddress: '0x1111111111111111111111111111111111111111',
  targetAccountId: 'dst0-op',
  targetAddress: '0x2222222222222222222222222222222222222222',
  nativeSymbol: 'ETH',
  nativeBalance: '0.001',
  estimatedTotalGasNative: '0',
  usesSubsidy: true,
  insufficientGas: false,
  unsupportedTarget: false,
  items: [
    {
      id: 'evm--10::acc0::usdc',
      networkId: 'evm--10',
      networkName: 'Optimism',
      sourceWalletId: 'hd-keyless-demo',
      sourceAccountId: 'acc0-op',
      sourceAccountName: 'Account #1',
      sourceAddress: '0x1111111111111111111111111111111111111111',
      tokenAddress: '0x0b2c639c533813f4aa9d7837caf62653d097ff85',
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      balance: '250',
      balanceParsed: '250',
      fiatValue: '250.00',
      isNative: false,
      isNativeMaxSweep: false,
      status: EKeylessMigrationItemStatus.Ready,
      payer: 'gasAccount',
      estimatedFeeNative: '0.0005',
      estimatedFeeSymbol: 'ETH',
      sponsoredFee: { native: '0.0005', fiat: '1.50' },
    },
  ],
});

// Skipping login changes who pays for this transfer, not the selected asset.
const MOCK_CHAIN_SELF_PAID: IKeylessMigrationChainPlan = {
  ...MOCK_CHAIN_SUBSIDIZED,
  usesSubsidy: false,
  estimatedTotalGasNative:
    MOCK_CHAIN_SUBSIDIZED.items[0].estimatedFeeNative ?? '0',
  items: MOCK_CHAIN_SUBSIDIZED.items.map((item) => ({
    ...item,
    payer: 'user',
    estimatedFeeFiat: item.sponsoredFee?.fiat,
    sponsoredFee: undefined,
  })),
};

const MOCK_CHAIN_INSUFFICIENT_GAS = withGalleryDetails({
  groupKey: 'evm--56::acc0',
  networkId: 'evm--56',
  networkName: 'BNB Smart Chain',
  networkLogoURI: presetNetworksMap.bsc?.logoURI,
  sourceAccountId: 'acc0-bsc',
  sourceAccountName: 'Account #1',
  sourceAddress: '0x1111111111111111111111111111111111111111',
  targetAccountId: 'dst0-bsc',
  targetAddress: '0x2222222222222222222222222222222222222222',
  nativeSymbol: 'BNB',
  nativeBalance: '0.0001',
  estimatedTotalGasNative: '0.002',
  usesSubsidy: false,
  insufficientGas: true,
  requiredEmergencyNativeGasAmount: '0.002185',
  unsupportedTarget: false,
  items: [
    {
      id: 'evm--56::acc0::busd',
      networkId: 'evm--56',
      networkName: 'BNB Smart Chain',
      sourceWalletId: 'hd-keyless-demo',
      sourceAccountId: 'acc0-bsc',
      sourceAccountName: 'Account #1',
      sourceAddress: '0x1111111111111111111111111111111111111111',
      tokenAddress: '0x55d398326f99059ff775485246999027b3197955',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 18,
      balance: '180',
      balanceParsed: '180',
      fiatValue: '180.00',
      isNative: false,
      isNativeMaxSweep: false,
      status: EKeylessMigrationItemStatus.InsufficientGas,
      payer: 'user',
      estimatedFeeNative: '0.002',
      estimatedFeeSymbol: 'BNB',
      estimatedFeeFiat: '1.20',
      requiredEmergencyNativeGasAmount: '0.002185',
    },
  ],
});

const MOCK_VALUE_EXAMPLES = withGalleryDetails({
  ...MOCK_CHAIN_READY,
  groupKey: 'evm--1::acc1',
  sourceAccountId: 'acc1-evm',
  sourceAccountName: 'Account #2 · Long-term savings and rewards',
  sourceAddress: '0x3333333333333333333333333333333333333333',
  items: [
    {
      ...MOCK_CHAIN_READY.items[0],
      id: 'evm--1::acc1::usdt',
      balance: '0.12',
      balanceParsed: '0.12',
      fiatValue: '0.12',
    },
    {
      ...MOCK_CHAIN_READY.items[0],
      id: 'evm--1::acc1::unpriced',
      symbol: 'DEMO',
      name: 'Unpriced token',
      tokenAddress: '0x0000000000000000000000000000000000000001',
      fiatValue: '0',
    },
  ],
});

const MOCK_FEE_ISSUES = withGalleryDetails({
  ...MOCK_VALUE_EXAMPLES,
  items: [
    ...MOCK_VALUE_EXAMPLES.items,
    {
      ...MOCK_CHAIN_READY.items[0],
      id: 'evm--1::acc1::fee-price',
      symbol: 'VALUE',
      name: 'Unpriced network fee',
      tokenAddress: '0x0000000000000000000000000000000000000003',
      estimatedFeeFiat: undefined,
      balance: '123456789098765.123456789',
      balanceParsed: '123456789098765.123456789',
      fiatValue: '123456789098765.12',
    },
    {
      ...MOCK_CHAIN_READY.items[0],
      id: 'evm--1::acc1::equal',
      symbol: 'EQUAL',
      name: 'Break-even transfer',
      balance: '0.42',
      balanceParsed: '0.42',
      fiatValue: '0.42',
      tokenAddress: '0x0000000000000000000000000000000000000004',
    },
    {
      ...MOCK_CHAIN_READY.items[0],
      id: 'evm--1::acc1::free',
      symbol: 'FREE',
      name: 'Zero fee token',
      tokenAddress: '0x0000000000000000000000000000000000000002',
      estimatedFeeNative: '0',
      estimatedFeeFiat: undefined,
    },
    {
      ...MOCK_CHAIN_READY.items[0],
      id: 'evm--1::acc1::dai',
      symbol: 'DAI',
      name: 'Dai',
      tokenAddress: '0x6b175474e89094c44da98b954eedeac495271d0f',
      status: EKeylessMigrationItemStatus.FeeEstimateFailed,
      estimatedFeeNative: undefined,
      estimatedFeeFiat: undefined,
    },
    {
      ...MOCK_CHAIN_READY.items[1],
      id: 'evm--1::acc1::native',
      status: EKeylessMigrationItemStatus.NativeGasReserved,
    },
  ],
});

// The default fee examples must also be selectable before estimation.
const MOCK_PREVIEW_CHAINS = [
  MOCK_CHAIN_READY,
  MOCK_VALUE_EXAMPLES,
  MOCK_CHAIN_SELF_PAID,
  MOCK_CHAIN_INSUFFICIENT_GAS,
].map<IKeylessMigrationChainPlan>((chain) => ({
  ...chain,
  insufficientGas: false,
  requiredEmergencyNativeGasAmount: undefined,
  estimatedTotalGasNative: '0',
  items: chain.items.map((item) => ({
    ...item,
    status: EKeylessMigrationItemStatus.Ready,
    requiredEmergencyNativeGasAmount: undefined,
    estimatedFeeNative: undefined,
    estimatedFeeFiat: undefined,
    estimatedFeeSymbol: undefined,
  })),
}));

const MOCK_CHAIN_UNSUPPORTED = withGalleryDetails({
  groupKey: 'cosmos--juno-1::acc0',
  networkId: 'cosmos--juno-1',
  networkName: 'Juno',
  networkLogoURI: getRetiredPresetNetwork('cosmos--juno-1')?.logoURI,
  sourceAccountId: 'acc0-juno',
  sourceAccountName: 'Account #1',
  sourceAddress: 'juno1demoaddress',
  nativeSymbol: 'JUNO',
  nativeBalance: '40',
  estimatedTotalGasNative: '0',
  usesSubsidy: false,
  insufficientGas: false,
  unsupportedTarget: true,
  items: [
    {
      id: 'cosmos--juno-1::acc0::native',
      networkId: 'cosmos--juno-1',
      networkName: 'Juno',
      sourceWalletId: 'hd-keyless-demo',
      sourceAccountId: 'acc0-juno',
      sourceAccountName: 'Account #1',
      sourceAddress: 'juno1demoaddress',
      tokenAddress: '',
      symbol: 'JUNO',
      name: 'Juno',
      decimals: 6,
      balance: '40',
      balanceParsed: '40',
      fiatValue: '12.00',
      isNative: true,
      isNativeMaxSweep: true,
      status: EKeylessMigrationItemStatus.UnsupportedTarget,
      unsupportedTargetReason: 'incompatibleNetwork',
      payer: 'user',
    },
  ],
});

const MOCK_OMITTED = {
  ...MOCK_CHAIN_READY.items[0],
  id: 'review-dai',
  symbol: 'DAI',
  balanceParsed: '0.50',
  fiatValue: '0.50',
};

type IGalleryBatch = {
  queue: IAsset[];
  history: IAsset[];
  retained: IAsset[];
  inventory: IAsset[];
};

type IGalleryNativeRound = Omit<IGalleryBatch, 'queue'>;

function nativeGalleryPlan(
  plan: IKeylessMigrationPlan,
  round: IGalleryNativeRound,
  selected?: IAsset[],
): IKeylessMigrationPlan {
  const coins = selected ?? round.retained;
  const items = coins.map((coin) => ({
    ...coin,
    status: EKeylessMigrationItemStatus.Ready,
    nativeSkipReason: undefined,
    failureReason: undefined,
    errorMessage: undefined,
    ...(selected
      ? {}
      : {
          estimatedFeeNative: undefined,
          estimatedFeeFiat: undefined,
          estimatedFeeSymbol: undefined,
          sponsoredFee: undefined,
          usesTronEnergySubsidy: undefined,
          payer: 'user' as const,
        }),
  }));
  return {
    ...plan,
    items,
    chains: items.map((coin) => ({
      ...MOCK_CHAIN_READY,
      groupKey: coin.id,
      networkId: coin.networkId,
      networkName: coin.networkName,
      sourceAccountId: coin.sourceAccountId,
      sourceAccountName: coin.sourceAccountName,
      sourceAddress: coin.sourceAddress,
      targetAccountId: coin.targetAccountId,
      targetAddress: coin.targetAddress,
      nativeBalance: coin.balanceParsed,
      nativeSymbol: coin.symbol,
      items: [coin],
    })),
    previousItems: round.history,
    hasNonNativeTokenItems: false,
    hasNativeGasItems: true,
    totalItemCount: items.length,
    readyItemCount: items.length,
    totalFiatValue: sumPreviewValue(items).toFixed(),
    isFeeEstimated: !!selected,
  };
}

export function KeylessMigrationGallery() {
  const { id: galleryPlanId } = useTransferView();
  const navigation = useAppNavigation();
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );
  const { params } = useRoute<IRouteProp>();
  const [activeStep, setActiveStep] = useState<IKeylessMigrationGalleryStep>(
    params?.initialStep ?? 'step6b',
  );
  const stepIndex = STEP_TABS.findIndex((tab) => tab.value === activeStep);
  const currentTab = STEP_TABS[stepIndex] ?? STEP_TABS[0];
  const nextTab = STEP_TABS[stepIndex + 1];
  const goNext = () => {
    if (nextTab) setActiveStep(nextTab.value);
  };

  // Step 1–4 controls
  const [listLoading, setListLoading] = useState(false);
  const [listEmpty, setListEmpty] = useState(false);
  const [step1Selected, setStep1Selected] = useState<string[]>([
    'hd-keyless-demo--0',
    'hd-keyless-demo--1',
  ]);
  const [step2Selected, setStep2Selected] = useState<string | null>(
    'hd-target-1',
  );
  const [step3Selected, setStep3Selected] = useState<string>('hd-target-1--0');
  const [step4Selected, setStep4Selected] = useState<string[]>([
    'evm--1',
    'evm--10',
    'sol--101',
  ]);
  const targetWallet = MOCK_TARGET_WALLETS.find(
    ({ id }) => id === step2Selected,
  );
  let footerSelection: IMigrationFooterSelection | undefined;
  if (activeStep === 'step1') {
    footerSelection = {
      wallet: MOCK_SOURCE_WALLET,
      ...getSourceAccountSelection(
        copy.selection,
        MOCK_SOURCE_ACCOUNTS,
        listEmpty ? [] : step1Selected,
      ),
    };
  } else if (activeStep === 'step2') {
    footerSelection = { wallet: listEmpty ? undefined : targetWallet };
  } else if (activeStep === 'step3') {
    const account = listEmpty
      ? undefined
      : MOCK_TARGET_ACCOUNTS.find(({ id }) => id === step3Selected);
    footerSelection = account ? { wallet: targetWallet, account } : {};
  } else if (activeStep === 'step4') {
    footerSelection = {
      value: getNetworkSelectionText(
        copy.selection,
        MOCK_NETWORKS,
        listEmpty ? [] : step4Selected,
      ),
    };
  }
  const footerProps = {
    onConfirm: goNext,
    confirmButtonProps: { testID: `gallery-${activeStep}-next` },
    onConfirmText: intl.formatMessage({ id: ETranslations.global_next }),
  };

  // Step 5 controls
  const addresses = useAddressExamples(
    goNext,
    step1Selected.length,
    step4Selected.length,
  );

  // Step 6b controls (pure asset inventory)
  const [step6bEmpty, setStep6bEmpty] = useState(false);
  const scan = useScanExamples(() => {
    setStep6bEmpty(false);
    setActiveStep('step6b');
  }, MOCK_FILTERED_TOKENS);
  const [step6bLoggedOut, setStep6bLoggedOut] = useState(false);
  const [step6bShowReady, setStep6bShowReady] = useState(true);
  const [step6bShowUnsupported, setStep6bShowUnsupported] = useState(true);

  // Step 7 controls (login_gate / estimating / ready + subsidy & emergency gas)
  const [step7Stage, setStep7Stage] =
    useState<IKeylessMigrationPreTransferStage>('ready');
  const [step7ShowSubsidized, setStep7ShowSubsidized] = useState(true);
  const [funding, setFunding] = useState<'short' | 'funded' | 'hidden'>(
    'short',
  );
  const step7ShowInsufficientGas = funding === 'short';
  const [extraShortfall, setExtraShortfall] = useState<
    'hidden' | 'short' | 'funded'
  >('hidden');
  const reviewState = useTransferReviewState();
  const inFundingPage =
    activeStep === 'step7' &&
    reviewState.review === 'funding' &&
    step7Stage === 'ready';
  const [fundedExamples, setFundedExamples] = useState<Set<string>>();
  const [step7FeeIssues, setStep7FeeIssues] = useState(false);
  const [step7Defi, setStep7Defi] = useState(true);
  const [step7Perps, setStep7Perps] = useState(true);
  const [step7Nft, setStep7Nft] = useState(true);
  const [step7NeedLogin, setStep7NeedLogin] = useState(true);
  const [step7HasNative, setStep7HasNative] = useState(true);
  const transferCopy = getTransferCopy(intl.locale);
  const [rechecked, setRechecked] = useState(new Set<string>());
  const [feePaused, setFeePaused] = useState(false);
  const [expired, setExpired] = useState(false);
  const [refresh, setRefresh] = useState<{ ids: string[]; done: number }>();
  useEffect(() => {
    if (!refresh || feePaused) return;
    const timer = setTimeout(() => {
      if (refresh.done + 1 < refresh.ids.length) {
        setRefresh({ ...refresh, done: refresh.done + 1 });
      } else {
        setRefresh(undefined);
        setExpired(false);
      }
    }, 850);
    return () => clearTimeout(timer);
  }, [feePaused, refresh]);

  const [signOnly, setSignOnly] = useState(true);

  // Step 8 controls
  const [step8Mode, setStep8Mode] = useState<
    | 'verifying'
    | 'running'
    | 'paused'
    | 'tokensCompleted'
    | 'completed'
    | 'partialFailed'
    | 'failed'
    | 'cancelled'
  >('running');
  const [step8HasRemaining, setStep8HasRemaining] = useState(true);
  const [step8LongList, setStep8LongList] = useState(false);
  const [step8Review, setStep8Review] = useState(false);
  const [batch, setBatch] = useState<IGalleryBatch>();
  const [nativeRound, setNativeRound] = useState<IGalleryNativeRound>();
  const [returnPlan, setReturnPlan] =
    useState<
      Pick<IKeylessMigrationPlan, 'previousItems' | 'excludedItemIds'>
    >();
  const [showFooterAudit, setShowFooterAudit] = useState(false);
  const [footerAuditWidth, setFooterAuditWidth] =
    useState<IFooterAuditWidth>(480);
  const [footerIssuesOnly, setFooterIssuesOnly] = useState(false);

  const applyShowAllPreset = () => {
    setListLoading(false);
    setListEmpty(false);
    addresses.showAll();
    scan.choose('mixed');
    setStep6bEmpty(false);
    setStep6bLoggedOut(false);
    setStep6bShowReady(true);
    setStep6bShowUnsupported(true);
    setStep7Stage('ready');
    setStep7ShowSubsidized(true);
    setFunding('short');
    setExtraShortfall('short');
    setFundedExamples(new Set());
    reviewState.setReview(undefined);
    setRechecked(new Set());
    setExpired(false);
    setRefresh(undefined);
    setStep7FeeIssues(true);
    setStep7Defi(true);
    setStep7Perps(true);
    setStep7Nft(true);
    setStep7NeedLogin(true);
    setStep7HasNative(true);
    setBatch(undefined);
    setNativeRound(undefined);
    setReturnPlan(undefined);
    setStep8Mode('partialFailed');
    setStep8HasRemaining(true);
  };

  const step5Cards = useMemo<IKeylessMigrationWalletMissingAddresses[]>(() => {
    const networkCount = step4Selected.length;
    const sourceAccounts = MOCK_SOURCE_ACCOUNTS.filter((account) =>
      step1Selected.includes(account.id),
    );
    const targetAccount =
      MOCK_TARGET_ACCOUNTS.find((account) => account.id === step3Selected) ??
      MOCK_TARGET_ACCOUNTS[0];
    const receiver = targetWallet ?? MOCK_TARGET_WALLETS[0];
    const source = addresses.source;
    const target = addresses.target;
    const missingPerSource = addresses.missingPerSource;
    const missingAccounts = missingPerSource
      ? Math.ceil(source / missingPerSource)
      : 0;
    // The example fills missing slots account by account, on the same networks.
    const missingOnEveryAccount = Math.max(
      0,
      source - (sourceAccounts.length - 1) * missingPerSource,
    );
    return [
      {
        walletId: MOCK_SOURCE_WALLET.id,
        walletName: MOCK_SOURCE_WALLET.name,
        role: 'source',
        isHwWallet: false,
        isQrWallet: false,
        indexedAccountIds: sourceAccounts
          .slice(0, missingAccounts)
          .map((account) => account.id),
        missingAccountCount: missingAccounts,
        missingNetworkIds: step4Selected.slice(
          0,
          Math.min(source, missingPerSource),
        ),
        missingPairCount: source,
        selectedAccountCount: sourceAccounts.length,
        existingAddressCount: sourceAccounts.length * networkCount - source,
        existingNetworkCount: sourceAccounts.length
          ? networkCount - missingOnEveryAccount
          : 0,
      },
      {
        walletId: receiver.id,
        walletName: receiver.name,
        role: 'target',
        isHwWallet: receiver.type === 'hw',
        isQrWallet: false,
        indexedAccountIds: target ? [targetAccount.id] : [],
        missingAccountCount: target ? 1 : 0,
        missingNetworkIds: step4Selected.slice(0, target),
        missingPairCount: target,
        selectedAccountCount: 1,
        targetAccountId: targetAccount.id,
        accountName: targetAccount.name,
        accountIdHash: targetAccount.idHash,
        existingAddressCount: networkCount - target,
        existingNetworkCount: networkCount - target,
      },
    ];
  }, [
    addresses.missingPerSource,
    addresses.source,
    addresses.target,
    step1Selected,
    step3Selected,
    step4Selected,
    targetWallet,
  ]);

  const fullPreview = useMemo<IKeylessMigrationPlan>(() => {
    const chains: IKeylessMigrationChainPlan[] = [];
    if (!step6bEmpty) {
      if (step6bShowReady) chains.push(...MOCK_PREVIEW_CHAINS);
      if (step6bShowUnsupported) chains.push(MOCK_CHAIN_UNSUPPORTED);
    }
    const items = chains.flatMap((c) => c.items);
    return {
      ...returnPlan,
      planId: galleryPlanId,
      sourceWalletId: MOCK_SOURCE_WALLET.id,
      sourceWalletName: MOCK_SOURCE_WALLET.name,
      sourceAccountCount: 3,
      targetWalletId: MOCK_TARGET_WALLETS[0].id,
      targetWalletName: MOCK_TARGET_WALLETS[0].name,
      targetIndexedAccountId: 'hd-target-1--0',
      targetAccountId: 'hd-target-1--0',
      targetAccountName: 'Account #1',
      targetAccountIdHash: MOCK_TARGET_ACCOUNTS[0].idHash,
      chains,
      items,
      nonDirectHoldings: {
        defiFiatValue: '0',
        defiPositionCount: 0,
        perpsEquityUsd: '0',
        nftCount: 0,
        hasAny: false,
      },
      requiresOneKeyIdLoginForSubsidy: false,
      hasNativeGasItems: items.some((i) => i.isNativeMaxSweep),
      hasNonNativeTokenItems: items.some((i) => !i.isNative),
      totalItemCount: items.length,
      readyItemCount: items.filter(
        (i) => i.status === EKeylessMigrationItemStatus.Ready,
      ).length,
      insufficientGasChainCount: 0,
      unsupportedChainCount: chains.filter((c) => c.unsupportedTarget).length,
      totalFiatValue: sumPreviewValue(items).toFixed(),
      createdAt: Date.now(),
      isFeeEstimated: false,
    };
  }, [
    galleryPlanId,
    returnPlan,
    step6bEmpty,
    step6bShowReady,
    step6bShowUnsupported,
  ]);

  const nativePreview = useMemo(
    () =>
      nativeRound ? nativeGalleryPlan(fullPreview, nativeRound) : undefined,
    [fullPreview, nativeRound],
  );
  const step6bPlan = nativePreview ?? fullPreview;
  const fullSelection = usePreviewSelection(fullPreview);
  const nativeSelection = usePreviewSelection(nativePreview);
  const previewSelection = nativeRound ? nativeSelection : fullSelection;
  const simulateLoginChoice = (login: boolean) => {
    setStep6bLoggedOut(!login);
    setStep7NeedLogin(!login);
    setStep7ShowSubsidized(login);
    setStep7Stage('ready');
  };
  const handlePreviewNext = async () => {
    if (step6bLoggedOut) {
      const choice = await requestMigrationSubsidyChoice(intl);
      if (!choice) return;
      simulateLoginChoice(choice === 'login');
    } else {
      setStep7NeedLogin(false);
      if (step7Stage === 'login_gate') setStep7Stage('ready');
    }
    goNext();
  };
  const step7Plan = useMemo<IKeylessMigrationPlan>(() => {
    if (nativeRound) {
      const coins = nativeRound.retained.filter(
        (row) => !previewSelection.excluded.has(row.id),
      );
      return {
        ...nativeGalleryPlan(fullPreview, nativeRound, coins),
        isFeeEstimated: step7Stage === 'ready',
      };
    }
    const submitted = new Set(
      fullPreview.previousItems
        ?.filter(isMigrationSubmitted)
        .map((row) => row.id),
    );
    const selectedExample = (chain: IKeylessMigrationChainPlan) => ({
      ...chain,
      items: chain.items.filter(
        (row) =>
          (step7HasNative || !row.isNative) &&
          !submitted.has(row.id) &&
          !previewSelection.excluded.has(row.id),
      ),
    });
    const chains: IKeylessMigrationChainPlan[] = [
      selectedExample(MOCK_CHAIN_READY),
      selectedExample(
        step7ShowSubsidized ? MOCK_CHAIN_SUBSIDIZED : MOCK_CHAIN_SELF_PAID,
      ),
    ];
    if (funding !== 'hidden' || (step7FeeIssues && step7HasNative)) {
      const chain = selectedExample(MOCK_CHAIN_INSUFFICIENT_GAS);
      const funded = funding === 'funded';
      const nativeBalance = funded ? '0.002285' : chain.nativeBalance;
      const items =
        funding === 'hidden'
          ? []
          : chain.items.map((item) =>
              funded
                ? {
                    ...item,
                    status: EKeylessMigrationItemStatus.Ready,
                    requiredEmergencyNativeGasAmount: undefined,
                  }
                : item,
            );
      const nativeId = 'evm--56::acc0::native';
      const retried = rechecked.has(nativeId);
      if (step7FeeIssues && step7HasNative)
        items.push({
          ...MOCK_CHAIN_READY.items[1],
          id: nativeId,
          networkId: chain.networkId,
          networkName: chain.networkName,
          symbol: 'BNB',
          name: 'BNB',
          balance: nativeBalance,
          balanceParsed: nativeBalance,
          fiatValue: funded ? '1.371' : '0.06',
          estimatedFeeNative: retried ? '0.00005' : chain.nativeBalance,
          estimatedFeeFiat: retried ? '0.03' : '0.06',
          estimatedFeeSymbol: 'BNB',
          status:
            funded || retried
              ? EKeylessMigrationItemStatus.Ready
              : EKeylessMigrationItemStatus.NativeGasReserved,
          nativeSkipReason:
            funded || retried ? undefined : 'nativeBalanceBelowFee',
        });
      chains.push(
        withGalleryDetails({
          ...chain,
          insufficientGas: step7ShowInsufficientGas,
          nativeBalance,
          requiredEmergencyNativeGasAmount: funded
            ? undefined
            : chain.requiredEmergencyNativeGasAmount,
          items,
        }),
      );
    }
    if (extraShortfall !== 'hidden') {
      // Enough ETH for one of three transfers. Exercise partial coverage
      // separately from the fully underfunded BNB address.
      chains.push(
        withGalleryDetails({
          ...MOCK_CHAIN_READY,
          groupKey: 'evm--1::acc2',
          sourceAccountId: 'acc2-evm',
          sourceAccountName: 'Account #3',
          sourceAddress: '0x4444444444444444444444444444444444444444',
          nativeBalance: extraShortfall === 'short' ? '0.00014' : '0.0005',
          estimatedTotalGasNative: '0.00042',
          insufficientGas: extraShortfall === 'short',
          items: ['USDC', 'DAI', 'TUSD'].map((symbol, index) => ({
            ...MOCK_CHAIN_READY.items[0],
            id: `evm--1::acc2::${symbol}`,
            symbol,
            name: symbol,
            tokenAddress: `0x${String(index + 5).repeat(40)}`,
            balance: String(80 - index * 10),
            balanceParsed: String(80 - index * 10),
            fiatValue: String(80 - index * 10),
          })),
        }),
      );
    }
    if (step7FeeIssues) {
      const issues = selectedExample(MOCK_FEE_ISSUES);
      const sample = MOCK_CHAIN_READY.items[0];
      chains.push({
        ...issues,
        items: issues.items.map((row) =>
          rechecked.has(row.id)
            ? {
                ...row,
                status: EKeylessMigrationItemStatus.Ready,
                estimatedFeeNative: sample.estimatedFeeNative,
                estimatedFeeFiat: sample.estimatedFeeFiat,
              }
            : row,
        ),
      });
    } else {
      chains.push(selectedExample(MOCK_VALUE_EXAMPLES));
    }
    if (fundedExamples)
      chains.push(...fundingExamples(MOCK_CHAIN_READY, fundedExamples));
    const selectedChains = chains.filter((chain) => chain.items.length);
    const baseItems = selectedChains.flatMap((c) => c.items);
    const hasAnyNonDirect = step7Defi || step7Perps || step7Nft;
    return {
      planId: galleryPlanId,
      sourceWalletId: MOCK_SOURCE_WALLET.id,
      sourceWalletName: MOCK_SOURCE_WALLET.name,
      sourceAccountCount: new Set(
        selectedChains.map((entry) => entry.sourceAccountName),
      ).size,
      targetWalletId: MOCK_TARGET_WALLETS[0].id,
      targetWalletName: MOCK_TARGET_WALLETS[0].name,
      targetIndexedAccountId: 'hd-target-1--0',
      targetAccountId: 'hd-target-1--0',
      targetAccountName: 'Account #1',
      targetAccountIdHash: MOCK_TARGET_ACCOUNTS[0].idHash,
      chains: selectedChains,
      items: baseItems,
      previousItems: fullPreview.previousItems,
      nonDirectHoldings: {
        defiFiatValue: step7Defi ? '1240.50' : '0',
        defiPositionCount: step7Defi ? 3 : 0,
        perpsEquityUsd: step7Perps ? '450.00' : '0',
        nftCount: step7Nft ? 7 : 0,
        hasAny: hasAnyNonDirect,
      },
      requiresOneKeyIdLoginForSubsidy:
        step7NeedLogin && selectedChains.some((chain) => chain.insufficientGas),
      hasNativeGasItems: baseItems.some((item) => item.isNative),
      hasNonNativeTokenItems: baseItems.some((item) => !item.isNative),
      totalItemCount: baseItems.length,
      readyItemCount: baseItems.filter(
        (i) => i.status === EKeylessMigrationItemStatus.Ready,
      ).length,
      insufficientGasChainCount: selectedChains.filter(
        (chain) => chain.insufficientGas,
      ).length,
      unsupportedChainCount: 0,
      totalFiatValue: sumPreviewValue(baseItems).toFixed(2),
      createdAt: Date.now(),
      isFeeEstimated: step7Stage === 'ready',
    };
  }, [
    galleryPlanId,
    nativeRound,
    fullPreview,
    funding,
    fundedExamples,
    extraShortfall,
    previewSelection.excluded,
    rechecked,
    step7Defi,
    step7FeeIssues,
    step7HasNative,
    step7NeedLogin,
    step7Nft,
    step7Perps,
    step7ShowInsufficientGas,
    step7ShowSubsidized,
    step7Stage,
  ]);

  const step8Progress = useMemo<IKeylessMigrationProgress>(() => {
    const success = signOnly
      ? EKeylessMigrationItemStatus.Signed
      : EKeylessMigrationItemStatus.Succeeded;
    const phases = {
      verifying: EKeylessMigrationPhase.Ready,
      running: EKeylessMigrationPhase.Executing,
      paused: EKeylessMigrationPhase.Paused,
      tokensCompleted: EKeylessMigrationPhase.Completed,
      completed: EKeylessMigrationPhase.Completed,
      partialFailed: EKeylessMigrationPhase.Completed,
      failed: EKeylessMigrationPhase.Failed,
      cancelled: EKeylessMigrationPhase.Cancelled,
    };
    const phase = phases[step8Mode];
    const ready = EKeylessMigrationItemStatus.Ready;
    const skipped = EKeylessMigrationItemStatus.Skipped;
    const failed = EKeylessMigrationItemStatus.Failed;
    const processing = signOnly
      ? EKeylessMigrationItemStatus.Signing
      : EKeylessMigrationItemStatus.Broadcasting;
    // Each gallery example uses the same token-only queue and a separate
    // native approval. Preset controls can still jump straight to any state.
    const participants = Array.from(
      { length: step8LongList ? 8 : 1 },
      (_, i) => i,
    );
    const fixtures = [MOCK_CHAIN_READY, MOCK_CHAIN_SUBSIDIZED].flatMap(
      (chain) =>
        participants.flatMap((sender) =>
          chain.items.map((item) =>
            sender
              ? {
                  ...item,
                  id: `${item.id}-${sender}`,
                  sourceAccountId: `${item.sourceAccountId}-${sender}`,
                  sourceAccountName: `Account #${sender + 1}`,
                  sourceAddress: `0x${String(sender + 2).repeat(40)}`,
                }
              : item,
          ),
        ),
    );
    const queue =
      batch?.queue ??
      fixtures.filter((item) => !item.isNative || step8Mode === 'completed');
    const retainedNative =
      batch?.retained ??
      fixtures.filter((item) => item.isNative && step8Mode !== 'completed');
    const statuses = {
      verifying: [ready],
      running:
        batch || queue.length < 2
          ? [processing, ready]
          : [success, processing, ready],
      paused: batch || queue.length < 2 ? [ready] : [success, ready],
      tokensCompleted: [success],
      completed: [success],
      partialFailed: [failed, success],
      failed: [failed],
      cancelled: [success, skipped],
    }[step8Mode];
    const ordered = getMigrationFeeOrder(queue);
    const rows = ordered.map((item, index) => {
      const status = statuses[Math.min(index, statuses.length - 1)];
      const result: IAsset = {
        ...(item.isNative ? migrationNetAsset(item) : item),
        status,
        errorMessage: undefined,
        failureReason: undefined,
      };
      if (status === EKeylessMigrationItemStatus.Succeeded)
        result.txid = `0xabc1234567890def0123456789abcde${index}`;
      if (status === failed) {
        if (signOnly) result.errorMessage = 'Signing failed';
        else result.failureReason = 'uncertain';
      }
      return result;
    });
    const baseItems = [...(batch?.history ?? []), ...rows];
    const succeededCount = baseItems.filter(isMigrationSubmitted).length;
    const failedCount = baseItems.filter(
      (item) => item.status === failed,
    ).length;
    const skippedCount = baseItems.filter(
      (item) => item.status === skipped,
    ).length;
    const inventory = batch?.inventory ?? [...fixtures, MOCK_OMITTED];
    const { omitted, failed: unsent } = migrationNativeRisks(
      retainedNative,
      inventory,
      new Map(baseItems.map((row) => [row.id, row])),
      new Set(ordered.map((row) => row.id)),
    );
    const reservedHintCounts: NonNullable<
      IKeylessMigrationProgress['reservedHintCounts']
    > = [];
    if (omitted.length)
      reservedHintCounts.push({ reason: 'unselected', count: omitted.length });
    if (unsent.length)
      reservedHintCounts.push({ reason: 'failed', count: unsent.length });
    const withReview = step8Review || step8Mode === 'partialFailed';
    const networks: IKeylessMigrationNetworkIssue[] = [];
    if (step8HasRemaining) {
      for (const network of [
        presetNetworksMap.cosmoshub,
        presetNetworksMap.arbitrum,
      ]) {
        networks.push({
          networkId: network.id,
          networkName: network.name,
          networkLogoURI: network.logoURI,
          failed: false,
          remaining: true,
        });
      }
    }
    if (withReview) {
      const network = presetNetworksMap.polygon;
      networks.push({
        networkId: network.id,
        networkName: network.name,
        networkLogoURI: network.logoURI,
        failed: true,
        remaining: false,
      });
    }
    return {
      phase,
      planId: galleryPlanId,
      signOnly,
      scanScannedCount: 0,
      scanTotalCount: 0,
      totalCount: baseItems.length,
      completedCount: succeededCount + failedCount + skippedCount,
      succeededCount,
      failedCount,
      skippedCount,
      items: baseItems,
      retainedNative,
      reservedHintCounts,
      currentItemId: rows.find(
        (row) => row.status === processing || row.status === ready,
      )?.id,
      runItemIds: ordered.map((item) => item.id),
      review: {
        networks,
        assets: withReview
          ? [
              MOCK_CHAIN_UNSUPPORTED.items[0],
              {
                id: 'review-sol',
                networkId: 'sol--101',
                networkName: 'Solana',
                networkLogoURI: presetNetworksMap.sol?.logoURI,
                sourceAccountName: 'Account #2',
                sourceAddress: 'SolDemo1111111111111117777',
                symbol: 'SOL',
                balanceParsed: '0.5',
                fiatValue: '72.53',
                status: EKeylessMigrationItemStatus.UnsupportedTarget,
                unsupportedTargetReason: 'skippedAutoCreateMissingAccounts',
              },
              MOCK_OMITTED,
            ]
          : [],
        holdings: withReview ? step7Plan.nonDirectHoldings : undefined,
      },
    };
  }, [
    batch,
    galleryPlanId,
    signOnly,
    step8LongList,
    step8Mode,
    step8HasRemaining,
    step8Review,
    step7Plan.nonDirectHoldings,
  ]);

  const feeProgress = useMemo<IKeylessMigrationProgress | undefined>(() => {
    if (step7Stage !== 'estimating' && !refresh) return undefined;
    const ordered = getMigrationFeeOrder(
      refresh
        ? step7Plan.items.filter((row) => refresh.ids.includes(row.id))
        : step7Plan.items,
    );
    const items = ordered.slice(
      0,
      refresh?.done ?? Math.floor(ordered.length / 2),
    );
    const currentItemId = ordered[items.length]?.id;
    const failedCount = items.filter(
      (item) => item.status === EKeylessMigrationItemStatus.FeeEstimateFailed,
    ).length;
    return {
      phase: EKeylessMigrationPhase.Estimating,
      planId: step7Plan.planId,
      scanScannedCount: 0,
      scanTotalCount: 0,
      totalCount: ordered.length,
      completedCount: items.length,
      succeededCount: items.length - failedCount,
      failedCount,
      skippedCount: 0,
      currentItemId,
      items,
    };
  }, [step7Stage, step7Plan, refresh]);

  const fees = useFeeSelection(step7Plan);
  const reviewAssets = () => {
    setReturnPlan({
      previousItems: step8Progress.items.filter(
        (row) =>
          isMigrationSubmitted(row) ||
          row.status === EKeylessMigrationItemStatus.Failed,
      ),
      excludedItemIds: Array.from(fullSelection.excluded),
    });
    setNativeRound(undefined);
    setActiveStep('step6b');
  };
  const startExample = (
    queue: IAsset[],
    retained: IAsset[],
    inventory: IAsset[],
    previous: IAsset[] = fullPreview.previousItems ?? [],
  ) => {
    const pending = new Set(queue.map((row) => row.id));
    setNativeRound(undefined);
    setBatch({
      queue,
      retained,
      inventory,
      history: previous.filter((row) => !pending.has(row.id)),
    });
    setStep8Mode('running');
    setActiveStep('step8');
  };
  const reviewExample = (
    coins: IAsset[],
    inventory: IAsset[],
    previous: IAsset[] = fullPreview.previousItems ?? [],
  ) => {
    const info = migrationNativeRisks(
      coins,
      inventory,
      new Map(previous.map((row) => [row.id, row])),
    );
    const fromResults = activeStep === 'step8';
    const review = {
      ...info,
      id: 'gallery',
      send: fromResults ? coins : coins.map(migrationNetAsset),
      blocked: [],
      feeEstimatedAt: expired && !fromResults ? 0 : Date.now(),
    };
    showNativeApproval({
      copy: transferCopy,
      risksOnly: fromResults,
      review,
      onRefreshReview: fromResults
        ? undefined
        : async () => ({ ...review, feeEstimatedAt: Date.now() }),
      onBack: fromResults ? reviewAssets : () => setActiveStep('step6b'),
      onApprove: () => {
        if (!fromResults) {
          startExample(coins, [], inventory, previous);
          return;
        }
        reviewAssets();
        setNativeRound({ retained: coins, inventory, history: previous });
        setStep7Stage('ready');
      },
    });
  };
  const inventory = batch?.inventory ?? [...step8Progress.items, MOCK_OMITTED];
  const notifyAction = (label: string) => {
    Toast.message({ title: `[Gallery] ${label}` });
  };

  let stepControls;
  if (showFooterAudit) {
    stepControls = (
      <KeylessMigrationFooterAuditControls
        width={footerAuditWidth}
        onWidthChange={setFooterAuditWidth}
        issuesOnly={footerIssuesOnly}
        onIssuesOnlyChange={setFooterIssuesOnly}
      />
    );
  } else if (inFundingPage) {
    stepControls = (
      <Button
        size="small"
        variant="secondary"
        icon="ChevronLeftSmallOutline"
        onPress={() => reviewState.setReview('refreshed')}
      >
        {transferCopy.returnToReview}
      </Button>
    );
  } else {
    stepControls = (
      <>
        {activeStep === 'step1' ||
        activeStep === 'step2' ||
        activeStep === 'step3' ||
        activeStep === 'step4' ? (
          <>
            <ToggleRow
              label="Loading"
              value={listLoading}
              onChange={setListLoading}
            />
            <ToggleRow
              label="Empty"
              value={listEmpty}
              onChange={setListEmpty}
            />
          </>
        ) : null}

        {activeStep === 'step5' ? addresses.controls : null}

        {activeStep === 'step6a' ? scan.controls : null}

        {activeStep === 'step6b' ? (
          <>
            <ToggleRow
              label="Empty Assets"
              value={step6bEmpty}
              onChange={setStep6bEmpty}
            />
            <ToggleRow
              label="Ready Chain"
              value={step6bShowReady}
              onChange={setStep6bShowReady}
            />
            <ToggleRow
              label="Unsupported Target"
              value={step6bShowUnsupported}
              onChange={setStep6bShowUnsupported}
            />
            <ToggleRow
              label="OneKey ID signed out"
              value={step6bLoggedOut}
              onChange={setStep6bLoggedOut}
            />
          </>
        ) : null}

        {activeStep === 'step7' ? (
          <>
            {(
              [
                ['login_gate', 'Login'],
                ['estimating', 'Estimating'],
                ['estimate_failed', 'Failed'],
                ['ready', 'Ready'],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                testID={`gallery-fees-${mode}`}
                size="small"
                px="$2"
                variant={
                  step7Stage === mode && !expired ? 'primary' : 'secondary'
                }
                onPress={() => {
                  setRefresh(undefined);
                  setExpired(false);
                  setFeePaused(false);
                  reviewState.setReview(undefined);
                  setStep7Stage(mode);
                }}
              >
                {label}
              </Button>
            ))}
            <Button
              testID="gallery-fees-expired"
              size="small"
              px="$2"
              variant={expired ? 'primary' : 'secondary'}
              onPress={() => {
                setFeePaused(false);
                setExpired(true);
                setRefresh(undefined);
                reviewState.setReview(undefined);
                setStep7Stage('ready');
              }}
            >
              Expired
            </Button>
            <ToggleRow
              label="Network fee subsidy"
              value={step7ShowSubsidized}
              onChange={setStep7ShowSubsidized}
            />
            <ToggleRow
              label="Low fee balance"
              value={step7ShowInsufficientGas}
              onChange={(checked) => setFunding(checked ? 'short' : 'hidden')}
            />
            <ToggleRow
              label="Shared fee balance"
              value={extraShortfall === 'short'}
              onChange={(checked) =>
                setExtraShortfall(checked ? 'short' : 'hidden')
              }
            />
            <ToggleRow
              label="Many addresses"
              value={!!fundedExamples}
              onChange={(enabled) => {
                reviewState.setReview(undefined);
                setFundedExamples(enabled ? new Set() : undefined);
              }}
            />
            <ToggleRow
              label="Fee issues"
              value={step7FeeIssues}
              onChange={(value) => {
                setRechecked(new Set());
                setStep7FeeIssues(value);
              }}
            />
            <ToggleRow label="DeFi" value={step7Defi} onChange={setStep7Defi} />
            <ToggleRow
              label="Perps"
              value={step7Perps}
              onChange={setStep7Perps}
            />
            <ToggleRow label="NFT" value={step7Nft} onChange={setStep7Nft} />
            <ToggleRow
              label="OneKey ID"
              value={step7NeedLogin}
              onChange={setStep7NeedLogin}
            />
            <ToggleRow
              label="Native tokens"
              value={step7HasNative}
              onChange={setStep7HasNative}
            />
          </>
        ) : null}

        {activeStep === 'step8' ? (
          <>
            {(
              [
                'verifying',
                'running',
                'paused',
                'tokensCompleted',
                'completed',
                'partialFailed',
                'failed',
                'cancelled',
              ] as const
            ).map((mode) => (
              <Button
                key={mode}
                size="small"
                variant={step8Mode === mode ? 'primary' : 'secondary'}
                onPress={() => {
                  // Finish the actual queue when navigating here from a transfer or a retry.
                  if (mode !== 'completed') setBatch(undefined);
                  setStep8Mode(mode);
                }}
              >
                {mode}
              </Button>
            ))}
            <ToggleRow
              label={copy.preTransfer.simulate}
              value={signOnly}
              onChange={(next) => {
                setBatch(undefined);
                setReturnPlan(undefined);
                setSignOnly(next);
              }}
            />
            <ToggleRow
              label="Long list"
              value={step8LongList}
              onChange={(next) => {
                setBatch(undefined);
                setStep8LongList(next);
              }}
            />
            <ToggleRow
              label="Remaining Networks"
              value={step8HasRemaining}
              onChange={setStep8HasRemaining}
            />
            {step8Mode !== 'partialFailed' ? (
              <ToggleRow
                label="Review items"
                value={step8Review}
                onChange={setStep8Review}
              />
            ) : null}
          </>
        ) : null}
      </>
    );
  }
  const controls = (
    <>
      <Button
        testID="gallery-footer-audit-toggle"
        size="small"
        width="100%"
        variant={showFooterAudit ? 'primary' : 'secondary'}
        onPress={() => setShowFooterAudit((prev) => !prev)}
      >
        {showFooterAudit ? 'Exit Footer Scenarios' : 'Footer 左下角全场景'}
      </Button>
      {stepControls}
    </>
  );
  const changeStep = (step: IKeylessMigrationGalleryStep) => {
    setShowFooterAudit(false);
    if (step !== 'step6b' && step !== 'step7') setNativeRound(undefined);
    if (activeStep !== step) {
      reviewState.setReview(undefined);
      setRefresh(undefined);
      setExpired(false);
    }
    setActiveStep(step);
  };
  return (
    <KeylessMigrationGalleryLayout
      steps={STEP_TABS}
      activeStep={activeStep}
      onChange={changeStep}
      onShowAll={applyShowAllPreset}
      controls={controls}
    >
      {showFooterAudit ? (
        <KeylessMigrationFooterExamples
          width={footerAuditWidth}
          issuesOnly={footerIssuesOnly}
        />
      ) : (
        <>
          <KeylessMigrationGalleryHeader
            step={activeStep}
            scan={scan.content}
            addressReview={addresses.allReady || addresses.checking}
            estimating={step7Stage === 'estimating'}
            funding={inFundingPage}
            phase={step8Progress.phase}
            onBack={(step) => {
              if (activeStep === 'step8') reviewAssets();
              else if (activeStep === 'step6b' && nativeRound)
                setNativeRound(undefined);
              else if (activeStep === 'step6b' && scan.autoAdvanced)
                changeStep('step4');
              else changeStep(step);
            }}
            onReturnToReview={() => reviewState.setReview('refreshed')}
            onPause={() => setStep8Mode('paused')}
          />
          {inFundingPage ? null : (
            <KeylessMigrationStepBar currentStep={currentTab.stepNum} />
          )}
          <Stack flex={1} minHeight={0} overflow="hidden">
            {activeStep === 'step1' ? (
              <KeylessMigrationSourceAccountsContent
                accounts={listEmpty ? [] : MOCK_SOURCE_ACCOUNTS}
                wallet={MOCK_SOURCE_WALLET}
                loading={listLoading}
                selectedIds={step1Selected}
                onSelect={(id) =>
                  setStep1Selected((prev) =>
                    prev.includes(id)
                      ? prev.filter((x) => x !== id)
                      : [...prev, id],
                  )
                }
                onSelectAll={setStep1Selected}
                onManageAccounts={() => notifyAction('Manage Source')}
                addAccountFooter={
                  <AddListItem
                    testID="gallery-add-source-account"
                    title={intl.formatMessage({
                      id: ETranslations.global_add_account,
                    })}
                    onPress={() => notifyAction('Add Source Account')}
                  />
                }
              />
            ) : null}

            {activeStep === 'step2' ? (
              <KeylessMigrationTargetSetupContent
                wallets={listEmpty ? [] : MOCK_TARGET_WALLETS}
                selectedWalletId={step2Selected}
                loading={listLoading}
                onSelectWallet={setStep2Selected}
                onAddWallet={() => notifyAction('Add Target Wallet')}
              />
            ) : null}

            {activeStep === 'step3' ? (
              <KeylessMigrationTargetAccountContent
                accounts={listEmpty ? [] : MOCK_TARGET_ACCOUNTS}
                wallet={targetWallet}
                loading={listLoading}
                selectedIds={step3Selected ? [step3Selected] : []}
                onSelect={setStep3Selected}
                onManageAccounts={() => notifyAction('Manage Target')}
                addAccountFooter={
                  <AddListItem
                    testID="gallery-add-target-account"
                    title={intl.formatMessage({
                      id: ETranslations.global_add_account,
                    })}
                    onPress={() => notifyAction('Add Target Account')}
                  />
                }
              />
            ) : null}

            {activeStep === 'step4' ? (
              <KeylessMigrationNetworksContent
                networks={listEmpty ? [] : MOCK_NETWORKS}
                selectedIds={step4Selected}
                searchKey=""
                loading={listLoading}
                onToggleNetwork={(id) =>
                  setStep4Selected((prev) =>
                    prev.includes(id)
                      ? prev.filter((x) => x !== id)
                      : [...prev, id],
                  )
                }
                onToggleAllVisible={(ids) =>
                  setStep4Selected((prev) =>
                    ids.every((id) => prev.includes(id)) ? [] : ids,
                  )
                }
                onResetToEnabled={() =>
                  setStep4Selected(['evm--1', 'evm--10', 'sol--101'])
                }
              />
            ) : null}

            {activeStep === 'step5' ? (
              <ScrollView flex={1} contentContainerStyle={{ flexGrow: 1 }}>
                <KeylessMigrationAddressSetupContent
                  checking={addresses.checking}
                  cards={step5Cards}
                  sourceWallet={MOCK_SOURCE_WALLET}
                  targetWallet={targetWallet}
                  sourceIndexedAccountIds={step1Selected}
                  targetIndexedAccountId={step3Selected}
                />
              </ScrollView>
            ) : null}

            {activeStep === 'step6a' ? (
              <KeylessMigrationScanningContent
                {...scan.content}
                sourceWallet={MOCK_SOURCE_WALLET}
                scanCurrentIndexedAccountId={MOCK_SOURCE_ACCOUNTS[0].id}
                scanCurrentAccountIdHash={MOCK_SOURCE_ACCOUNTS[0].idHash}
                scanCurrentNetworkId={MOCK_NETWORKS[0].id}
                scanCurrentNetworkLogoURI={MOCK_NETWORKS[0].logoURI}
              />
            ) : null}

            {activeStep === 'step6b' ? (
              <KeylessMigrationPreviewContent
                loading={false}
                plan={step6bPlan}
                selection={previewSelection}
                incompleteScan={
                  !!(
                    scan.content.failedScans.length ||
                    scan.content.remainingNetworkIds.length
                  )
                }
              />
            ) : null}

            {activeStep === 'step7' ? (
              <KeylessMigrationPreTransferContent
                nativeOnly={!!nativeRound}
                reviewState={reviewState}
                embedded
                stage={step7Stage}
                plan={step7Plan}
                fees={fees}
                feeProgress={feeProgress}
                quoteStale={expired}
                retryItemIds={refresh?.ids}
                onRefreshQuotes={(ids) => {
                  setFeePaused(false);
                  setRefresh({ ids, done: 0 });
                }}
                estimatePaused={feePaused}
                onToggleEstimate={() => setFeePaused((value) => !value)}
                onRetryFailedFees={(ids) =>
                  setRechecked(new Set([...rechecked, ...ids]))
                }
                onLoginForSubsidy={() => simulateLoginChoice(true)}
                onSkipLoginForSubsidy={() => simulateLoginChoice(false)}
                onRetryEstimate={() =>
                  setStep7Stage(
                    step7Stage === 'estimate_failed' ? 'ready' : 'estimating',
                  )
                }
                estimateErrorMessage="RPC timeout while estimating network fees"
                onConfirmStart={() => {
                  const tokens = fees.payable.filter((row) => !row.isNative);
                  const native = fees.payable.filter((row) => row.isNative);
                  if (nativeRound) {
                    const chosen = new Set(native.map((row) => row.id));
                    startExample(
                      native,
                      nativeRound.retained.filter((row) => !chosen.has(row.id)),
                      nativeRound.inventory,
                      nativeRound.history,
                    );
                  } else if (tokens.length)
                    startExample(tokens, native, step7Plan.items);
                  else reviewExample(native, step7Plan.items);
                }}
                onRefreshFunding={(ids, origin) => {
                  if (fundedExamples) {
                    const requested = new Set(ids);
                    const paid = step7Plan.chains
                      .filter((chain) =>
                        chain.items.some((row) => requested.has(row.id)),
                      )
                      .map((chain) => chain.groupKey);
                    setFundedExamples(new Set([...fundedExamples, ...paid]));
                  }
                  if (ids.some((id) => id.startsWith('evm--1::acc2::')))
                    setExtraShortfall('funded');
                  if (ids.includes('evm--56::acc0::busd')) {
                    fees.change(
                      fees.rows.filter(
                        (row) =>
                          row.nativeSkipReason === 'nativeBalanceBelowFee',
                      ),
                      false,
                    );
                    setFunding('funded');
                  }
                  if (origin === 'review') reviewState.setReview('refreshed');
                }}
              />
            ) : null}

            {activeStep === 'step8' ? (
              <TransferProgress
                embedded
                progress={step8Progress}
                remainingCount={step8HasRemaining ? 2 : 0}
                pausing={false}
                onPause={() => setStep8Mode('paused')}
                onResume={() => setStep8Mode('running')}
                onRetry={(items) =>
                  startExample(
                    items,
                    step8Progress.retainedNative ?? [],
                    inventory,
                    step8Progress.items,
                  )
                }
                onBack={reviewAssets}
                onScanRemaining={() => notifyAction('Scan Remaining')}
                onNative={(coins) =>
                  reviewExample(coins, inventory, step8Progress.items)
                }
              />
            ) : null}
          </Stack>

          {activeStep === 'step6a' ? (
            <KeylessMigrationScanningFooter
              stage={scan.content.stage}
              foundAssetCount={scan.content.foundAssetCount}
              canStop={
                scan.content.phase === EKeylessMigrationPhase.Scanning &&
                scan.content.stage === 'scanning'
              }
              hasFailedScans={scan.content.failedScans.length > 0}
              onStopScan={() => scan.choose('stopped')}
              onNext={() => {
                setStep6bEmpty(false);
                goNext();
              }}
              onRetryScan={scan.content.onRetryScan}
              onReselectNetworks={() => setActiveStep('step4')}
              onClose={() => navigation.pop()}
            />
          ) : null}
          {activeStep === 'step6b' && step6bPlan.chains.length > 0 ? (
            <PreviewFooter
              selection={previewSelection}
              onNext={() => void handlePreviewNext()}
            />
          ) : null}
          {footerSelection ? (
            <MigrationSelectionFooterActions
              selection={footerSelection}
              {...footerProps}
            />
          ) : null}
          {activeStep === 'step5' ? addresses.footer : null}
        </>
      )}
    </KeylessMigrationGalleryLayout>
  );
}

export default KeylessMigrationGallery;
