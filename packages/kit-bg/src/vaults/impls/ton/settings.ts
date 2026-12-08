import { EDeviceType } from '@onekeyfe/hd-shared';

import {
  EAddressEncodings,
  ECoreApiExportedSecretKeyType,
} from '@onekeyhq/core/src/types';
import {
  COINTYPE_TON,
  IMPL_TON,
  INDEX_PLACEHOLDER,
} from '@onekeyhq/shared/src/engine/engineConsts';
import {
  CLASSIC2_DEVICE_TYPE,
  NEO_DEVICE_TYPE,
} from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';

import { EDBAccountType } from '../../../dbs/local/consts';

import type {
  IAccountDeriveInfo,
  IAccountDeriveInfoMapBase,
  IVaultSettings,
} from '../../types';

export type IAccountDeriveInfoMapTon = IAccountDeriveInfoMapBase & {
  v5?: IAccountDeriveInfo;
};

const accountDeriveInfo: IAccountDeriveInfoMapTon = {
  default: {
    namePrefix: '',
    label: EAddressEncodings.TON_V4R2,
    template: `m/44'/${COINTYPE_TON}'/${INDEX_PLACEHOLDER}'`,
    coinType: COINTYPE_TON,
    addressEncoding: EAddressEncodings.TON_V4R2,
    idSuffix: EAddressEncodings.TON_V4R2,
  },
};

const settings: IVaultSettings = {
  impl: IMPL_TON,
  coinTypeDefault: COINTYPE_TON,
  accountType: EDBAccountType.SIMPLE,
  accountDeriveMode: 'walletContract',

  importedAccountEnabled: true,
  hardwareAccountEnabled: true,
  externalAccountEnabled: false,
  watchingAccountEnabled: true,

  defaultFeePresetIndex: 0,

  isUtxo: false,
  isSingleToken: false,
  NFTEnabled: true,
  nonceRequired: true,
  feeUTXORequired: false,
  editFeeEnabled: false,
  replaceTxEnabled: false,
  estimatedFeePollingInterval: 30,

  customRpcEnabled: true,

  supportExportedSecretKeys: [
    ECoreApiExportedSecretKeyType.privateKey,
    ECoreApiExportedSecretKeyType.mnemonic,
  ],

  supportedDeviceTypes: [
    EDeviceType.Touch,
    EDeviceType.Pro,
    EDeviceType.Pro2,
    NEO_DEVICE_TYPE,
    CLASSIC2_DEVICE_TYPE,
    EDeviceType.Classic1s,
    EDeviceType.ClassicPure,
  ],

  withMemo: true,
  memoMaxLength: 123,
  useRemoteTxId: true,
  fixConfirmedTxEnabled: true,

  accountDeriveInfo,
  networkInfo: {
    default: {
      curve: 'ed25519',
      addressPrefix: '',
    },
  },
};

export default Object.freeze(settings);
