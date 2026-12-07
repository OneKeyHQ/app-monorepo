import { ECoreApiExportedSecretKeyType } from '@onekeyhq/core/src/types';
import {
  COINTYPE_TRON,
  IMPL_TRON,
  INDEX_PLACEHOLDER,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { EDBAccountType } from '../../../dbs/local/consts';

import type { IAccountDeriveInfoMapBase, IVaultSettings } from '../../types';

const accountDeriveInfo: IAccountDeriveInfoMapBase = {
  default: {
    namePrefix: 'TRON',
    labelKey: ETranslations.bip44__standard,
    template: `m/44'/${COINTYPE_TRON}'/0'/0/${INDEX_PLACEHOLDER}`,
    coinType: COINTYPE_TRON,
  },
};

const settings: IVaultSettings = {
  impl: IMPL_TRON,
  coinTypeDefault: COINTYPE_TRON,
  accountType: EDBAccountType.SIMPLE,

  importedAccountEnabled: true,
  hardwareAccountEnabled: true,
  externalAccountEnabled: false,
  watchingAccountEnabled: true,
  qrAccountEnabled: true,

  supportedThirdPartyVendors: [
    EHardwareVendor.ledger,
    EHardwareVendor.trezor,
    EHardwareVendor.keystone,
  ],

  supportExportedSecretKeys: [
    ECoreApiExportedSecretKeyType.privateKey,
    // ECoreApiExportedSecretKeyType.publicKey,
  ],

  dappInteractionEnabled: true,

  defaultFeePresetIndex: 0,

  isUtxo: false,
  isSingleToken: false,
  NFTEnabled: false,
  nonceRequired: false,
  feeUTXORequired: false,
  editFeeEnabled: false,
  checkFeeDetailEnabled: true,
  replaceTxEnabled: false,
  allowZeroFee: true,
  estimatedFeePollingInterval: 6,
  editApproveAmountEnabled: true,

  customRpcEnabled: true,

  accountDeriveInfo,
  networkInfo: {
    default: {
      curve: 'secp256k1',
      addressPrefix: '',
    },
  },

  cannotSendToSelf: true,

  hasResource: true,
  hasRewardCenter: true,
  resourceKey: ETranslations.global_energy_bandwidth,

  payWithTokenEnabled: true,

  // A tx may run for 80 ms (chain parameter getMaxCpuTimeOfOneTx) and one
  // that runs out burns its whole fee limit. A USDT batch starts to time
  // out near 100 recipients that hold no USDT yet (OK-68314).
  bulkSendMaxTransfersPerTx: 50,
};

export default Object.freeze(settings);
