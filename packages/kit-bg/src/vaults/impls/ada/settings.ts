import { EDeviceType } from '@onekeyfe/hd-shared';

import { ECoreApiExportedSecretKeyType } from '@onekeyhq/core/src/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { EMPTY_NATIVE_TOKEN_ADDRESS } from '@onekeyhq/shared/src/consts/addresses';
import {
  COINTYPE_ADA,
  IMPL_ADA,
  INDEX_PLACEHOLDER,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  CLASSIC2_DEVICE_TYPE,
  NEO_DEVICE_TYPE,
} from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';

import { EDBAccountType } from '../../../dbs/local/consts';

import type { IAccountDeriveInfoMapBase, IVaultSettings } from '../../types';

const accountDeriveInfo: IAccountDeriveInfoMapBase = {
  default: {
    namePrefix: 'CARDANO',
    // FIXME: change to Shelley
    labelKey: ETranslations.bip44__standard,
    template: `m/1852'/${COINTYPE_ADA}'/${INDEX_PLACEHOLDER}'/0/0`,
    coinType: COINTYPE_ADA,
  },
};

const settings: IVaultSettings = {
  impl: IMPL_ADA,
  coinTypeDefault: COINTYPE_ADA,
  accountType: EDBAccountType.UTXO,

  importedAccountEnabled: true,
  hardwareAccountEnabled: true,
  externalAccountEnabled: false,
  watchingAccountEnabled: true,

  supportExportedSecretKeys: [ECoreApiExportedSecretKeyType.xprvt],

  supportedDeviceTypes: [
    EDeviceType.Classic,
    EDeviceType.Classic1s,
    EDeviceType.ClassicPure,
    EDeviceType.Mini,
    EDeviceType.Touch,
    EDeviceType.Pro,
    EDeviceType.Pro2,
    NEO_DEVICE_TYPE,
    CLASSIC2_DEVICE_TYPE,
  ],

  dappInteractionEnabled: true,

  minTransferAmount: '1',
  defaultFeePresetIndex: 0,
  customRpcEnabled: true,

  hasFrozenBalance: true,

  isUtxo: true,
  isSingleToken: false,
  NFTEnabled: false,
  nonceRequired: false,
  feeUTXORequired: true,
  editFeeEnabled: false,
  replaceTxEnabled: false,
  estimatedFeePollingInterval: 600,
  maxSendCanNotSentFullAmount: true,

  accountDeriveInfo,
  networkInfo: {
    default: {
      curve: 'ed25519',
      addressPrefix: '',
    },
  },
  stakingConfig: {
    [getNetworkIdsMap().ada]: {
      providers: {
        [EEarnProviderEnum.Stakefish]: {
          supportedSymbols: ['ADA'],
          configs: {
            ADA: {
              enabled: true,
              tokenAddress: EMPTY_NATIVE_TOKEN_ADDRESS,
              displayProfit: true,
              withdrawWithTx: true,
              claimWithTx: false,
            },
          },
        },
      },
    },
  },
  stakingResultPollingInterval: 5,
};

export default Object.freeze(settings);
