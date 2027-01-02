/* cspell:ignore Infini */
import type { IAdaAmount } from '@onekeyhq/core/src/chains/ada/types';
import type { IXrpMemoField } from '@onekeyhq/core/src/chains/xrp/types';
import type {
  EAddressEncodings,
  ECoreApiExportedSecretKeyType,
  ICoreApiGetAddressItem,
  ICoreApiPrivateKeysMap,
  ICoreApiSignBasePayload,
  ICoreImportedCredentialEncryptHex,
  ICurveName,
  IEncodedTx,
  ISignedTxPro,
  IUnsignedMessage,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import type { ICoinSelectAlgorithm } from '@onekeyhq/core/src/utils/coinSelectUtils';
import type { IAirGapAccount } from '@onekeyhq/qr-wallet-sdk';
import type { IPbkdf2KdfParams } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import type { IOneKeyHardwareErrorPayload } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type {
  ETranslations,
  ETranslationsMock,
} from '@onekeyhq/shared/src/locale';
import type { IMemoAddressPolicy } from '@onekeyhq/shared/src/utils/memoAddressPolicyUtils';
import type { IPrivacyChainBlockTime } from '@onekeyhq/shared/src/utils/privacyChainSyncPolicy';
import type { IWcPayPreBroadcastRecord } from '@onekeyhq/shared/src/walletConnect/payTypes';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import type { IDBCustomRpc } from '@onekeyhq/shared/types/customRpc';
import type {
  EHardwareVendor,
  IDeviceSharedCallParams,
} from '@onekeyhq/shared/types/device';
import type { IStakingConfig } from '@onekeyhq/shared/types/earn';
import type {
  IFeeInfoUnit,
  IGasAccountUiState,
  ISendSelectedFeeInfo,
  ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';
import type {
  IAccountHistoryTx,
  IAllNetworkHistoryExtraItem,
  IOnChainHistoryTx,
  IOnChainHistoryTxNFT,
  IOnChainHistoryTxToken,
} from '@onekeyhq/shared/types/history';
import type { ILNURLPaymentInfo } from '@onekeyhq/shared/types/lightning';
import type { ENFTType } from '@onekeyhq/shared/types/nft';
import type { IPrimeFreeTrialBroadcastUsage } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
import type { EUtxoSelectionStrategy } from '@onekeyhq/shared/types/send';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { IStrk20TransferKind } from '@onekeyhq/shared/types/starknetPrivacy';
import type {
  ESwapTabSwitchType,
  EWrappedType,
  IFetchBuildTxResult,
  ILMTronObject,
  IOKXTransactionObject,
  ISwapTokenBase,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';
import type { EApproveType, IReplaceTxInfo } from '@onekeyhq/shared/types/tx';

import type {
  IAccountDeriveInfoMapBtc,
  IAccountDeriveTypesBtc,
} from './impls/btc/settings';
import type { IAccountDeriveInfoMapCosmos } from './impls/cosmos/settings';
import type {
  IAccountDeriveInfoMapEvm,
  IAccountDeriveTypesEvm,
} from './impls/evm/settings';
import type {
  IAccountDeriveInfoMapKaspa,
  IAccountDeriveTypesKaspa,
} from './impls/kaspa/settings';
import type {
  IAccountDeriveInfoMapStarknet,
  IAccountDeriveTypesStarknet,
} from './impls/starknet/settings';
import type {
  IAccountDeriveInfoMapXmr,
  IAccountDeriveTypesXmr,
} from './impls/xmr/settings';
import type { ILocalWalletPoolDescriptor } from './localWallet/types';
import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type { EDBAccountType } from '../dbs/local/consts';
import type { IDBAccount, IDBWalletId } from '../dbs/local/types';
import type { HardwareAllNetworkGetAddressResponse } from '../services/ServiceHardware/HardwareAllNetworkGetAddressResponse';
import type { IPerpsDepositOrderAtom } from '../states/jotai/atoms';
import type { AllNetworkAddressParams, IDeviceType } from '@onekeyfe/hd-core';
import type { HDNodeType } from '@onekeyfe/hd-transport';
import type { ChainForFingerprint } from '@onekeyfe/hwk-adapter-core';
import type { SignClientTypes } from '@walletconnect/types';
import type { MessageDescriptor } from 'react-intl';

// Whether a signed payload that left this runtime can still execute on chain
// (OK-65147).
export enum ESignedTxBroadcastStatus {
  // The chain has seen the signature: it executed or is about to.
  Broadcast = 'broadcast',
  // The chain will never execute this payload: it was never seen and its
  // validity expired, or it executed with an error.
  NotBroadcast = 'notBroadcast',
  // The vault cannot tell.
  Unknown = 'unknown',
}

// What a send does with a tx, given an earlier attempt under its uuid. For
// a step that runs before the send and pays for the tx signed next (TRON
// rents energy for it, OK-67168).
export enum EEarlierBroadcastAttempt {
  // A new tx is signed: nothing is on record, the request is sign-only, or
  // the flow keeps signing again on a retry.
  None = 'none',
  // A node took the tx: its signed result is replayed and nothing is sent.
  OnNetwork = 'onNetwork',
  // The payload left the device with no verdict: it is sent again, or the
  // very tx that was signed is signed again.
  NoVerdict = 'noVerdict',
}

export enum EVaultKeyringTypes {
  hd = 'hd',
  qr = 'qr',
  hardware = 'hardware',
  imported = 'imported',
  watching = 'watching',
  external = 'external',
}

export { EUtxoSelectionStrategy } from '@onekeyhq/shared/types/send';
export type { IDeviceSharedCallParams } from '@onekeyhq/shared/types/device';

// AccountNameInfo
export type IAccountDeriveInfoItems = {
  value: string; // should as IAccountDeriveTypes
  label: string;
  item: IAccountDeriveInfo;
  description: string | undefined;
  descI18n?: {
    id: ETranslations | ETranslationsMock | undefined;
    data: Record<string | number, string>;
  };
};
export interface IAccountDeriveInfo {
  // because the first account path of ledger live template is the same as the bip44 account path, so we should set idSuffix to uniq them
  idSuffix?: string; // hd-1--m/44'/60'/0'/0/0--LedgerLive
  namePrefix: string; // accountNamePrefix: EVM #1, Ledger Live #2
  // addressPrefix?: string; // use presetNetworks.extensions.providerOptions.addressPrefix instead.

  // category: string; // `44'/${COINTYPE_ETH}'`,

  template: string; // template with INDEX_PLACEHOLDER
  coinType: string;
  coinName?: string;
  addressEncoding?: EAddressEncodings;
  useAddressEncodingDerive?: boolean;

  labelKey?: MessageDescriptor['id'];
  label?: string;

  descI18n?: {
    id: MessageDescriptor['id'];
    data: Record<string | number, string>;
  };
  desc?: string;
  subDesc?: string;

  // recommended?: boolean;
  // notRecommended?: boolean;
  enableConditions?: {
    // only available for certain networks
    networkId?: string[];
  }[];
}
export type IAccountDeriveInfoMapBase = {
  default: IAccountDeriveInfo; // default is required
};
export type IAccountDeriveInfoMap =
  | IAccountDeriveInfoMapEvm
  | IAccountDeriveInfoMapBtc
  | IAccountDeriveInfoMapCosmos
  | IAccountDeriveInfoMapKaspa
  | IAccountDeriveInfoMapXmr
  | IAccountDeriveInfoMapStarknet;
export type IAccountDeriveTypes =
  | 'default'
  | IAccountDeriveTypesEvm
  | IAccountDeriveTypesBtc
  | IAccountDeriveTypesKaspa
  | IAccountDeriveTypesXmr
  | IAccountDeriveTypesStarknet;

export type INetworkDeriveInfo = {
  deriveType: IAccountDeriveTypes;
  mergeDeriveAssetsEnabled: boolean;
  suffixToDeriveType?: Record<string, string>;
};

export type IVaultSettingsNetworkInfo = {
  addressPrefix: string;
  curve: ICurveName;
  nativeTokenAddress?: string;
  genesisHash?: string;
};

export type IVaultSettingsPrivacyPool = {
  /** Blocks a private tx must wait behind any tx its proof will read. */
  sequencingCooldownBlocks: number;
};

export type IVaultSettings = {
  impl: string;
  coinTypeDefault: string;

  importedAccountEnabled: boolean;
  watchingAccountEnabled: boolean;
  externalAccountEnabled: boolean;
  hardwareAccountEnabled: boolean;
  qrAccountEnabled?: boolean;
  publicKeyExportEnabled?: boolean;

  supportExportedSecretKeys?: ECoreApiExportedSecretKeyType[];

  dappInteractionEnabled?: boolean;

  softwareAccountDisabled?: boolean;

  supportedDeviceTypes?: IDeviceType[];

  /**
   * Third-party hardware vendors (e.g. Ledger) this network supports.
   * Consumed by `ServiceNetwork.getNetworkIdsCompatibleWithWalletId` to
   * hide networks from the chain selector when the current hw wallet
   * is a third-party vendor whose SDK doesn't sign this chain.
   *
   * Omit / leave undefined to mean "no third-party vendor supports this
   * network" — OneKey's own hardware wallets ignore this field.
   */
  supportedThirdPartyVendors?: EHardwareVendor[];

  addressBookDisabled?: boolean;
  copyAddressDisabled?: boolean;

  disabledSwapAction?: boolean;
  disabledSendAction?: boolean;

  isUtxo: boolean;
  isSingleToken: boolean;
  NFTEnabled: boolean;
  nonceRequired: boolean;
  feeUTXORequired: boolean;
  editFeeEnabled: boolean;
  defaultFeePresetIndex: number;
  checkFeeDetailEnabled?: boolean;
  replaceTxEnabled: boolean;
  cancelTxEnabled?: boolean;
  speedUpCancelEnabled?: boolean;
  coinControlEnabled?: boolean;
  // Get the interval time for polling the fee API, in seconds
  estimatedFeePollingInterval: number;

  minTransferAmount?: string;
  nativeMinTransferAmount?: string;
  utxoDustAmount?: string;

  accountType: EDBAccountType;
  /** Account options select a wallet contract and may share a derivation path. */
  accountDeriveMode?: 'walletContract';
  accountDeriveInfo: IAccountDeriveInfoMap;
  networkInfo: {
    default: IVaultSettingsNetworkInfo;
    [networkId: string]: IVaultSettingsNetworkInfo;
  };
  validationRequired?: boolean;
  hideAmountInputOnFirstEntry?: boolean;
  allowZeroFee?: boolean;

  onChainHistoryDisabled?: boolean;
  localWallet?: {
    // 'account-opt-in': scanning is costly, so each account enables it.
    activation: 'always' | 'account-opt-in';
    balanceShape: 'single' | 'pooled';
    // In this chain's blocks at `blockTimeSeconds`; `blockTimeChange` scales it to keep its time.
    tipLagWarningBlocks: number;
    // Fewer blocks left than this is Synced everywhere: the status, the light closing, a send
    // gated on sync. Scaled like `tipLagWarningBlocks`.
    syncedBelowBlocks: number;
    // Display order is tab order. At most one backend pool.
    pools: ILocalWalletPoolDescriptor[];
    // Pools history may name but that have no tab, balance or address.
    historyOnlyPools?: { id: number; label: string }[];
    accountSetup: {
      // Enabling asks the user for a recovery month or height.
      requiresBirthday: boolean;
      // The first supported date and height, also used for a full scan.
      earliestBirthday: { height: number; timestamp: number };
      // Enabling a hardware account asks its device for the view key (Monero);
      // otherwise the device gave it when the account was created.
      deviceExportsViewKey?: boolean;
    };
    // No `publicLabel` (Monero): the receive page shows no public/private switch.
    addressForms: {
      publicLabel?: ETranslations;
      privateLabel: ETranslations;
    };
    // RegExp sources, since settings cross the background bridge as JSON.
    // Addresses that may appear in a public flow; absent: every address.
    publicAddressPattern?: string;
    // Formats of wallet-known private recipients; never a public-chain claim.
    privateAddressPattern?: string;
    // Addresses eligible for watching/portfolio flows on this local-wallet chain.
    // Absent: falls back to `publicAddressPattern` if set, otherwise every address.
    watchingAddressPattern?: string;
    // Names a history endpoint the chain keeps private when its pool is not
    // known (an unknown counterparty). Absent: a generic "Shielded".
    hiddenEndpointLabelId?: ETranslations | ETranslationsMock;
    // Superset of valid addresses, to skip the runtime-backed validator for
    // input that cannot match. Absent: always validate.
    addressShapePattern?: string;
    // Receive is the only place showing an address, as in Monero wallets.
    hideAddressOnTokenDetails?: boolean;
    // Turns a block lag into elapsed time for the sync status line.
    blockTimeSeconds: number;
    // From this height the target block interval is `blockTimeSeconds` here instead (Zcash NU7:
    // 75s to 25s). Block counts that stand for time keep their time, as ZIP 218 does.
    blockTimeChange?: IPrivacyChainBlockTime['blockTimeChange'];
    // Height ranges worth naming while the scanner is inside them.
    scanRegionHints?: {
      fromHeight: number;
      toHeight: number;
      labelId: ETranslations;
    }[];
    // Address-scoped backend endpoints never receive this chain's addresses.
    withholdAddressFromBackend?: boolean;
  };
  /**
   * Descriptor for a shielded-pool feature. UI reads these fields and never
   * branches on a chain name. Absent means the chain has no privacy pool.
   */
  privacyPool?: IVaultSettingsPrivacyPool;
  saveConfirmedTxsEnabled?: boolean;

  cannotSendToSelf?: boolean;

  /**
   * xrp destination tag
   * cosmos memo
   * https://xrpl.org/source-and-destination-tags.html
   * https://support.ledger.com/hc/en-us/articles/4409603715217-What-is-a-Memo-Tag-?support=true
   */
  withMemo?: boolean;
  memoMaxLength?: number; // Fallback: character-based limit (legacy)
  numericOnlyMemo?: boolean;
  /**
   * When set, memos are only supported for recipient addresses matching this
   * policy (e.g. Zcash shielded `u1` addresses). UI hides the memo input for
   * unsupported addresses and validation rejects memos for them.
   */
  memoAddressPolicy?: IMemoAddressPolicy;
  /**
   * If true, Vault has implemented validateMemo() for precise validation
   * Form validation will call vault.validateMemo() instead of using memoMaxLength
   */
  supportMemoValidation?: boolean;

  // dnx
  withPaymentId?: boolean;

  // algo
  withNote?: boolean;
  noteMaxLength?: number;

  hideFeeInfoInHistoryList?: boolean;

  hasFrozenBalance?: boolean;

  hasResource?: boolean;
  hasRewardCenter?: boolean;

  withL1BaseFee?: boolean;

  hideBlockExplorer?: boolean;

  ignoreUpdateNativeAmount?: boolean;

  withoutBroadcastTxId?: boolean;

  transferZeroNativeTokenEnabled?: boolean;

  gasLimitValidationEnabled?: boolean;

  showAddressType?: boolean;

  hideTxUtxoListWhenPending?: boolean;

  maxSendFeeUpRatio?: {
    [networkId: string]: number;
  };

  maxSendCanNotSentFullAmount?: boolean;

  preCheckDappTxFeeInfoRequired?: boolean;

  activateTokenRequired?: boolean;
  customRpcEnabled?: boolean;
  // Shipped nodes for client-scanned chains, best first. [0] is the default
  // unless an enabled custom RPC overrides it; the rest are failover.
  builtInRpcUrls?: string[];
  mergeDeriveAssetsEnabled?: boolean;
  sendZeroWithZeroTokenBalanceDisabled?: boolean;

  stakingConfig?: IStakingConfig;
  stakingResultPollingInterval?: number;

  editApproveAmountEnabled?: boolean;
  useRemoteTxId?: boolean;
  isNativeTokenContractAddressEmpty?: boolean;

  canEditNonce?: boolean;
  canEditData?: boolean;

  withTxMessage?: boolean;

  fixConfirmedTxEnabled?: boolean;

  prepareSendConfirmation?: boolean;

  // true uses the server batch endpoint; 'local' uses the chain vault's estimator.
  supportBatchEstimateFee?: Record<string, boolean | 'local'>;

  afterSendTxActionEnabled?: boolean;

  createAllDeriveTypeAccountsByDefault?: boolean;

  shouldFixMaxSendAmount?: boolean;

  skipFixFeeInfoDecimal?: boolean;

  payWithTokenEnabled?: boolean;

  maxRetryBroadcastTxCount?: number;
  minRetryBroadcastTxInterval?: number;

  enabledInternalSignAndVerify?: boolean;

  nativeBatchTransferEnabled?: boolean;

  // Max recipients per OneToMany bulk send tx (contract call or native batch).
  // Larger lists are split into multiple txs to stay under per-tx limits.
  // Leave unset when the vault splits by other means (e.g. SOL tx size).
  // An account may allow fewer: read vault.getBulkSendMaxTransfersPerTx().
  bulkSendMaxTransfersPerTx?: number;
};

export type IVaultFactoryOptions = {
  networkId: string;
  accountId: string;
  walletId?: IDBWalletId;
  isChainOnly?: boolean;
  isWalletOnly?: boolean;
  hardwareVendor?: EHardwareVendor;
};
export type IVaultOptions = IVaultFactoryOptions & {
  backgroundApi: IBackgroundApi;
};

// PrepareAccounts ----------------------------------------------
export type IGetDefaultPrivateKeyParams = ICoreApiSignBasePayload;
export type IGetDefaultPrivateKeyResult = {
  privateKeyRaw: string; // encrypted privateKey hex of default full path
};
export type IGetPrivateKeysParams = {
  password: string;
  relPaths?: string[] | undefined;
  // chains whose derive types share a template resolve the key per encoding
  addressEncoding?: EAddressEncodings;
};
export type IGetPrivateKeysResult = ICoreApiPrivateKeysMap;

export type IPrepareExternalAccountsParams = {
  name: string;
  networks?: string[];
  wcTopic?: string;
  wcPeerMeta?: SignClientTypes.Metadata;
};
export type IPrepareWatchingAccountsParams = {
  // target: string; // address, xpub TODO remove
  address: string;
  networks?: string[]; // onlyAvailableOnCertainNetworks
  createAtNetwork: string;
  pub?: string;
  xpub?: string;
  name: string;
  template?: string; // TODO use deriveInfo, for BTC taproot address importing
  deriveInfo?: IAccountDeriveInfo;
  isUrlAccount?: boolean;
  addresses?: Record<string, string>;
};
export type IPrepareImportedAccountsParams = {
  password: string;
  importedCredential: ICoreImportedCredentialEncryptHex;
  networks?: string[]; // onlyAvailableOnCertainNetworks
  createAtNetwork: string;
  allowRetiredNetwork?: boolean;
  name: string;
  template?: string; // TODO use deriveInfo
  deriveInfo?: IAccountDeriveInfo;
  debugCryptoProbeId?: string;
} & IPbkdf2KdfParams;
export type IPrepareHDOrHWAccountChainExtraParams = {
  localWalletAddressForm?: 'public' | 'private';
  receiveAddressPath?: string;
  expectedAddress?: string;
};
export type IPrepareHdAccountsParamsBase = {
  indexes: Array<number>;
  names?: Array<string>; // custom names
  deriveInfo: IAccountDeriveInfo;
  skipCheckAccountExist?: boolean; // BTC required
  isVerifyAddressAction?: boolean;
};
export type IPrepareHdAccountsParams = IPrepareHdAccountsParamsBase & {
  password: string;
  hdCredentialCacheScopeId?: string;
};
export type IPrepareQrAccountsParams = IPrepareHdAccountsParamsBase & {
  // isVerifyAddress?: boolean;
};
export type IPrepareHdAccountsOptions = {
  checkIsAccountUsed?: (query: {
    xpub: string;
    xpubSegwit?: string;
    address: string;
  }) => Promise<{ isUsed: boolean }>;
  buildAddressesInfo: (payload: {
    usedIndexes: number[];
  }) => Promise<ICoreApiGetAddressItem[]>;
};
export type IPrepareHardwareAccountsParams = IPrepareHdAccountsParamsBase & {
  deviceParams: IDeviceSharedCallParams;
  hwAllNetworkPrepareAccountsResponse?: IHwAllNetworkPrepareAccountsResponse;
  chainExtraParams?: IPrepareHDOrHWAccountChainExtraParams;
  // Auto multi-network fill scene flag; HW auto-install is derived from it.
  isAutoCreateMultiNetwork?: boolean;
};
export type IPrepareAccountsParams =
  | IPrepareWatchingAccountsParams
  | IPrepareImportedAccountsParams
  | IPrepareHdAccountsParams
  | IPrepareHardwareAccountsParams
  | IPrepareQrAccountsParams
  | IPrepareExternalAccountsParams;

// PrepareAccountByAddressIndex
export type IPrepareAccountByAddressIndexParams = {
  password: string;
  template: string;
  accountIndex: number;
  addressIndex: number;
};

export type IExportAccountSecretKeysParams = {
  password: string;
  keyType: ECoreApiExportedSecretKeyType;
  relPaths?: string[]; // used for get privateKey of other utxo address
};

export type IBuildHwAllNetworkPrepareAccountsParams = {
  path: string; // full path
  template: string;
  index: number;
  addressEncoding?: EAddressEncodings;
};

export type IBuildPrepareAccountsPrefixedPathParams = {
  template: string;
  index: number;
};

export type INormalizeGetMultiAccountsPathParams = {
  path: string;
};

export type IHwSdkNetwork = AllNetworkAddressParams['network'];

type IHwAllNetworkPrepareAccountsItemErrorPayload = Pick<
  IOneKeyHardwareErrorPayload,
  'appName' | 'recovery'
> & {
  error: string;
  code: number;
  errorCode: string | number; // TODO use code instead
  connectId: string;
  deviceId: string;
  params?: any;
};

type IHwAllNetworkPrepareAccountsItemCommon = {
  path: string;
  network: IHwSdkNetwork;
  chainName?: string;
  prefix?: string;
};
export type IHwAllNetworkPrepareAccountsItem =
  IHwAllNetworkPrepareAccountsItemCommon & {
    success: boolean;

    payload?: IHwAllNetworkPrepareAccountsItemErrorPayload & {
      address?: string;
      /** Keystone account selected from an explicit device-export scan. */
      accountExport?: boolean;
      path?: string;
      rootFingerprint?: number;
      /** Keystone: the unsigned account-level key the address was derived from. */
      accountKey?: {
        path: string;
        publicKey: string;
        chainCode?: string;
        xpub?: string;
      };
      deviceIdentity?:
        | {
            vendor: 'ledger';
            type: 'chainFingerprint';
            chain: ChainForFingerprint;
            value: string;
          }
        | {
            vendor: 'trezor';
            type: 'deviceId';
            value: string;
          }
        | {
            vendor: 'keystone';
            type: 'walletId';
            value: string;
          };
      chainFingerprint?: string;
      chainFingerprintChain?: ChainForFingerprint;

      pub?: string;
      publicKey?: string; // cosmos, sui, aptos 缺
      publickey?: string; // nostr

      npub?: string; // nostr

      xpub?: string;
      xpubSegwit?: string;

      node?: HDNodeType; // btc

      serializedPath?: string; // ada
      stakeAddress?: string; // ada

      derivedPath?: string; // alph

      ufvk?: string; // zcash
      seedFingerprint?: string; // zcash
    };

    useTweak?: boolean; // kaspa
  };

export type IHwAllNetworkPrepareAccountsResponse =
  HardwareAllNetworkGetAddressResponse;
// IHwAllNetworkPrepareAccountsItem[];

export type IExportAccountSecretKeysResult = string;
// GetAddress ----------------------------------------------
export type IHardwareGetAddressParams = {
  path: string;
  showOnOneKey: boolean;
  /**
   * for btc like chain, when isTemplatePath is true, param path is whole path
   * e.g., isTemplatePath = false, then the path is m/44'/0'/0'
   *       isTemplatePath = true, then the path is m/44'/0'/0'/0/0
   */
  isTemplatePath?: boolean;
};

export type IGetAddressParams = IHardwareGetAddressParams;

export type IBuildAccountAddressDetailParams = {
  networkId: string;
  networkInfo: IVaultSettingsNetworkInfo;
  account: IDBAccount;
  externalAccountAddress?: string;
};

// Internal txInfo ----------------------------------------------
// Scan start for a local-wallet rescan.
export type IRescanLocalWalletFrom =
  | { type: 'height'; height: number }
  | { type: 'timestamp'; timestamp: number }
  | { type: 'daysAgo'; daysAgo: number };

export type ITransferInfo = {
  from: string;
  to: string;
  amount: string;

  tokenInfo?: IToken;

  nftInfo?: {
    nftId: string;
    nftType: ENFTType;
    nftAddress: string;
  };

  useCustomAddressesBalance?: boolean;
  opReturn?: string;
  coinSelectAlgorithm?: ICoinSelectAlgorithm;
  starknetPrivacyKind?: IStrk20TransferKind;
  zcashMemoHex?: string; // Canonical ZIP 302 field; never EVM call data.
  memo?: string; // Ripple chain destination tag, Cosmos chain memo
  keepAlive?: boolean; // Polkadot chain keep alive

  // Lightning network
  lnurlPaymentInfo?: ILNURLPaymentInfo;
  lightningAddress?: string;
  lnurl?: string;

  paymentId?: string; // Dynex chain paymentId

  // Local-wallet chains; pool keys come from settings.localWallet.pools.
  // Sweep the public balance into the account's own private pool.
  localWalletShield?: boolean;
  // Withdraw: restrict input selection to this private pool key.
  localWalletSpendSource?: string;
  // Pool key chosen on the pool screen or the send-pool picker.
  localWalletSourcePool?: string;

  note?: string; // Algo chain note

  hexData?: string; // evm tx hex data

  xrpMemoFields?: IXrpMemoField[]; // https://xrpl.org/docs/references/protocol/transactions/common-fields#memos-field

  // BTC Coin Control
  selectedUtxoKeys?: string[]; // Format: "txid:vout" for manually selected UTXOs
  utxoSelectionStrategy?: EUtxoSelectionStrategy; // Strategy for UTXO selection
  // BTC forks: the amount was picked with "Max". Kept on the transfer, which is all a fee change rebuilds the
  // transaction from.
  isMaxSend?: boolean;
  // BTC forks: the coins that "Max" send swept when it was first built, as "txid:vout". A rebuild sweeps the same
  // ones, whatever has confirmed or arrived since.
  maxSendUtxoKeys?: string[];

  // Bulk send: fee-on-transfer tokens require direct transferFrom per recipient
  isFeeOnTransferToken?: boolean;
};

export type IApproveInfo = {
  owner: string;
  spender: string;
  amount: string;
  isMax?: boolean;
  tokenInfo?: IToken;
  swapApproveRes?: IFetchBuildTxResult;
  permit2Info?: {
    permit2Address: string;
    expirationSeconds: string;
  };
};

export type ITransferPayload = {
  amountToSend: string;
  isMaxSend: boolean;
  isNFT: boolean;
  // utxo coin-control: total amount (in token units) of the user-selected
  // UTXOs backing this tx. When present the tx can only spend these UTXOs,
  // so confirm-page balance checks must use it as the spendable balance
  // instead of the account-level balance — find-address claimed UTXOs are
  // excluded from balance aggregation and would otherwise read as 0.
  selectedUtxoTotalAmount?: string;
  isPrivateSend?: boolean;
  privateSend?: {
    orderId?: string;
    rocketXOrderId?: string;
    payinAddress?: string;
    provider?: string;
    providerName?: string;
    providerLogo?: string;
    supportUrl?: string;
  };
  originalRecipient: string;
  isToContract?: boolean;
  memo?: string;
  paymentId?: string;
  note?: string;
  tokenInfo?: IToken;
  // The token's price as the send form showed it: the confirmation shows the amount's worth before the request is read.
  tokenPrice?: string;
  isCustomHexData?: boolean;
  tronResourceLoginTxUuid?: string;
  isTronResourceAutoClaimed?: boolean;
  txOriginalFee?: {
    totalNative: string;
    totalFiat: string;
  };
};

export type IWrappedInfo = {
  from: string;
  amount: string;
  contract: string;
  type: EWrappedType;
};

export type IUtxoInfo = {
  txid: string;
  vout: number;
  value: string;
  height: number;
  confirmations: number;
  address: string;
  path: string;
  blockTime?: number;
  // btc find-address feature: UTXO of a user-claimed off-gap address,
  // only used for coin-control display and gating, never balance aggregation
  isCustomClaimed?: boolean;
  // Use for Cardano UTXO info
  txIndex?: number;
  amount?: IAdaAmount[];
  datumHash?: string | null;
  referenceScriptHash?: string | null;
  scriptPublicKey?: {
    scriptPublicKey: string;
    version: number;
  };
  // Use for Dynex UTXO info
  globalIndex: number;
  prevOutPubkey: string;
  txPubkey: string;
};

export type INativeAmountInfo = {
  amount?: string;
  maxSendAmount?: string;
};

// Send ------------
export interface IBuildEncodedTxParams {
  transfersInfo?: ITransferInfo[];
  transferPayload?: ITransferPayload;
  approveInfo?: IApproveInfo;
  wrappedInfo?: IWrappedInfo;
  specifiedFeeRate?: string;
}
export interface IBuildDecodedTxParams {
  unsignedTx: IUnsignedTxPro;
  feeInfo?: ISendSelectedFeeInfo;
  transferPayload?: ITransferPayload;
  saveToLocalHistory?: boolean;
  isToContract?: boolean;
  sourceInfo?: IDappSourceInfo;
  // The new confirm page shows what activating a TRON recipient costs: only it waits for that network lookup.
  withRecipientActivation?: boolean;
}
export type ISendConfirmationPreparation = {
  unsignedTxs: IUnsignedTxPro[];
  prerequisite?: {
    transfersInfo: ITransferInfo[];
    unsignedTx?: IUnsignedTxPro;
    pendingTxid?: string;
  };
};

// Goes with the transaction of a Perps deposit, so that the background can
// follow the deposit without the form that started it.
export type IPerpsDepositInfo = Omit<
  IPerpsDepositOrderAtom,
  'fromTxId' | 'toTxId' | 'status' | 'time' | 'keepForHistoryConfirmation'
> & {
  // The Perps account that gets the money, whatever network it comes from.
  receiverAddress: string;
  fromAmount: string;
};

export interface IBuildUnsignedTxParams {
  unsignedTx?: IUnsignedTxPro;
  encodedTx?: IEncodedTx;
  transfersInfo?: ITransferInfo[];
  approveInfo?: IApproveInfo;
  wrappedInfo?: IWrappedInfo;
  swapInfo?: ISwapTxInfo;
  stakingInfo?: IStakingInfo;
  perpsDepositInfo?: IPerpsDepositInfo;
  specifiedFeeRate?: string;
  prevNonce?: number;
  prefetchedOnChainNonce?: {
    nonce: number;
    fetchedAt: number;
    accountId: string;
    networkId: string;
    accountAddress: string;
  };
  feeInfo?: IFeeInfoUnit;
  transferPayload?: ITransferPayload;
  isInternalSwap?: boolean;
  isInternalTransfer?: boolean;
  disableMev?: boolean;
  withoutNonce?: boolean;
  withUuid?: boolean;
}

export type ITokenApproveInfo = {
  allowance: string;
  isUnlimited: boolean;
  // Preserved across re-encode so increaseAllowance/increaseApproval are not
  // silently rewritten as approve(); undefined defaults to absolute approve.
  approveType?: EApproveType;
};
export interface IUpdateUnsignedTxParams {
  unsignedTx: IUnsignedTxPro;
  feeInfo?: IFeeInfoUnit;
  // Native Max transfers that spend the entire gas coin must bind the
  // resolved payment to the approved balance (including fees).
  approvedGrossBalance?: string;
  feeInfoEditable?: boolean;
  nonceInfo?: { nonce: number };
  tokenApproveInfo?: ITokenApproveInfo;
  nativeAmountInfo?: INativeAmountInfo;
  dataInfo?: { data: string };
  tronResourceRentalInfo?: ITronResourceRentalInfo;
}
export interface IBroadcastTransactionParams {
  migrationRunId?: string;
  accountId: string;
  networkId: string;
  accountAddress: string;
  signedTx: ISignedTxPro;
  // First dispatch only. A later preflight failure cannot rule out a prior send.
  twapWrapDispatch?: 'initial' | 'relay';
  signature?: string;
  rawTxType?: 'json' | 'hex';
  tronResourceRentalInfo?: ITronResourceRentalInfo;
  gasAccountUiState?: IGasAccountUiState;
  // The Gas Account submit this broadcast belongs to. An id rather than the
  // abort signal itself, so the params stay serializable: the transport looks
  // the submit's controller up and sends nothing once it was cancelled.
  gasAccountSubmitId?: string;
  isPrivateSend?: boolean;
  useDefaultRpc?: boolean;
  reviewQuoteValidUntil?: number;
}

export interface IBroadcastTransactionByCustomRpcParams extends IBroadcastTransactionParams {
  customRpcInfo: IDBCustomRpc;
}

export interface IPreCheckFeeInfoParams {
  encodedTx: IEncodedTx;
  feeTokenSymbol: string;
  feeAmount: string;
  networkId: string;
  accountAddress: string;
}

export interface ISignTransactionParamsBase {
  unsignedTx: IUnsignedTxPro;
  // TODO rename externalSignOnly
  signOnly: boolean; // external account use this field to indicate sign only or sign and send
  rawTxType?: 'json' | 'hex';
  useDefaultRpc?: boolean;
}

// Credentials collected once by a caller that signs several transactions in a
// row (batch psbt signing): passing them into signTransaction skips its
// per-call password prompt, so the no-re-prompt window stays bounded by that
// caller's own loop instead of a global password security session that
// unrelated transactions could piggyback on.
export type ISignTransactionPrefetchedCredentials = {
  password: string;
  deviceParams: IDeviceSharedCallParams | undefined;
};

export type ISignAndSendTransactionParams = ISignTransactionParams;
export type ISignTransactionParams = ISignTransactionParamsBase & {
  // Request-local to the background. Never included in the provider payload.
  externalSendAttempt?: { dispatched: boolean };
  password: string;
  deviceParams: IDeviceSharedCallParams | undefined;
  // addressEncoding other derive address
  addressEncoding?: EAddressEncodings;
};

export interface IBatchSignTransactionParamsBase {
  unsignedTxs: IUnsignedTxPro[];
  preserveBatchTxIds?: boolean;
  feeInfos?: ISendSelectedFeeInfo[];
  nativeAmountInfo?: INativeAmountInfo;
  signOnly?: boolean;
  sourceInfo?: IDappSourceInfo;
  replaceTxInfo?: IReplaceTxInfo;
  transferPayload: ITransferPayload | undefined;
  // UI-generated id, stable across retries of one confirm screen. The
  // background records broadcast tx uuids under it so a retry never broadcasts
  // them again. It is an id rather than a mutable array because params are
  // serialized on split runtimes (extension, native background thread), where
  // background-side mutations never reach the UI.
  sentTxsTrackingId?: string;
  tronResourceRentalInfo?: ITronResourceRentalInfo;
  gasAccountUiState?: IGasAccountUiState;
  // UI-generated token that identifies a single submit attempt. The background
  // retry loop registers an AbortController against this id so the UI can
  // cancel an in-flight 90212 retry via ServiceSend.abortGasAccountSubmit.
  gasAccountSubmitId?: string;
  broadcastDeadline?: number;
  reviewQuoteValidUntil?: number;
  beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
  // WalletConnect Pay only: identity of the durable progress slot the
  // background writes the txid into between signing and broadcast
  // (duplicate-payment boundary, see ServiceSend.signAndSendTransaction)
  wcPayPreBroadcastRecord?: IWcPayPreBroadcastRecord;
  useDefaultRpc?: boolean;
  // Free-trial usage of a bulk tool; ServiceSend marks it consumed right
  // after a broadcast succeeds. Omitted for Prime users and other callers.
  freeTrialUsage?: IPrimeFreeTrialBroadcastUsage;
  // When set, emits BatchSignTxProgress before signing each tx so the UI can
  // show which tx of the batch is being signed.
  progressEventId?: string;
  // Set by the tx confirm page when the developer setting waived its
  // insufficient balance check. The background then signs only while
  // developer sign-only holds on its side too and the account can sign
  // without sending.
  devSignOnlyRequired?: boolean;
  // What the caller's confirmation decided for each tx: the uuids listed
  // were left out as already broadcast, and this call may only finish their
  // record; every other tx was shown as a payment. The call rejects at a tx
  // for which that no longer holds, before signing it: one left out that
  // would have to be signed or sent again (the chain ruled the earlier
  // payload out, or the record of it is gone), or one shown as a payment
  // that turns out to be on the network already. Omitted: nothing is
  // checked.
  replayOnlyTxUuids?: string[];
}

// What a vault's pre-send step gets. `signOnly` and the two pre-broadcast
// bindings are handed over as the send that follows will receive them: they
// decide whether that send signs a new tx or settles an earlier attempt.
export type IPreActionsBeforeSendingParams = Pick<
  IBatchSignTransactionParamsBase,
  | 'unsignedTxs'
  | 'tronResourceRentalInfo'
  | 'signOnly'
  | 'beforeBroadcastAction'
  | 'wcPayPreBroadcastRecord'
  | 'reviewQuoteValidUntil'
>;

// Background-only. Never pass callbacks or promises across the UI bridge.
export interface IExternalSignGuard {
  assertActive: () => void;
  interrupted: Promise<never>;
}

export interface ISignMessageParams extends IPbkdf2KdfParams {
  externalSignGuard?: IExternalSignGuard;
  messages: IUnsignedMessage[];
  password: string;
  deviceParams: IDeviceSharedCallParams | undefined;
  chainExtraParams?: IPrepareHDOrHWAccountChainExtraParams;

  // addressEncoding other derive address
  addressEncoding?: EAddressEncodings;
}

export interface IBuildHistoryTxParams {
  accountId: string;
  networkId: string;
  accountAddress: string;
  xpub?: string;
  onChainHistoryTx: IOnChainHistoryTx;
  tokens: Record<string, IOnChainHistoryTxToken>;
  nfts: Record<string, IOnChainHistoryTxNFT>;
  localHistoryPendingTxs?: IAccountHistoryTx[];
  index?: number;
  allNetworkHistoryExtraItems?: IAllNetworkHistoryExtraItem[];
  dbAccountCache?: {
    [accountId: string]: IDBAccount;
  };
}

export type IGetPrivateKeyFromImportedParams = {
  input: string;
};
export type IGetPrivateKeyFromImportedResult = {
  privateKey: string;
};
export type IValidateGeneralInputParams = {
  input: string;
  validateAddress?: boolean;
  validateXpub?: boolean;
  validateXprvt?: boolean;
  validatePrivateKey?: boolean;
};

export type IGetChildPathTemplatesParams = {
  airGapAccount: IAirGapAccount;
  index: number;
};

export type IGetChildPathTemplatesResult = {
  childPathTemplates: string[];
};

export type IQrWalletGetVerifyAddressChainParamsQuery = {
  fullPath: string;
};

export type IQrWalletGetVerifyAddressChainParamsResult = {
  scriptType?: string; // BTC only
  chainId?: string; // EVM only
};

export type IBuildOkxSwapEncodedTxParams = {
  okxTx: IOKXTransactionObject;
  fromTokenInfo: ISwapTokenBase;
  type: ESwapTabSwitchType;
};

export type IBuildLMSwapEncodedTxParams = {
  lmTx: ILMTronObject;
};
