import { ECoreApiExportedSecretKeyType } from '@onekeyhq/core/src/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumUSDai,
  BaseUSDC,
  BinanceSmartChainBTW,
  BinanceSmartChainLISTA,
  BinanceSmartChainU,
  BinanceSmartChainUSDT,
  BinanceSmartChainXAUt,
  EMPTY_NATIVE_TOKEN_ADDRESS,
  EthereumCbBTC,
  EthereumDAI,
  EthereumEBTC,
  EthereumEETH,
  EthereumMORPHO,
  EthereumPol,
  EthereumStETH,
  EthereumUSDC,
  EthereumUSDF,
  EthereumUSDT,
  EthereumUSDe,
  EthereumWBTC,
  EthereumWETH,
  EthereumWeETH,
  KatanaVbUSDC,
  PlasmaNetworkId,
} from '@onekeyhq/shared/src/consts/addresses';
import {
  COINTYPE_ETH,
  IMPL_EVM,
  INDEX_PLACEHOLDER,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type {
  IStakingConfig,
  IStakingFlowConfig,
} from '@onekeyhq/shared/types/earn';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';

import { EDBAccountType } from '../../../dbs/local/consts';

import type {
  IAccountDeriveInfo,
  IAccountDeriveInfoMapBase,
  IVaultSettings,
} from '../../types';

export type IAccountDeriveInfoMapEvm = IAccountDeriveInfoMapBase & {
  default: IAccountDeriveInfo;
  // etcNative: IAccountDeriveInfo;
  ledgerLive: IAccountDeriveInfo;
  ledgerLegacy: IAccountDeriveInfo;
};
export type IAccountDeriveTypesEvm = keyof IAccountDeriveInfoMapEvm;

const networkIdMap = getNetworkIdsMap();

const commonStakeConfigs = {
  ETH: {
    enabled: true,
    tokenAddress: EMPTY_NATIVE_TOKEN_ADDRESS,
    displayProfit: true,
    stakingWithApprove: false,
  },
  POL: {
    enabled: true,
    tokenAddress: EthereumPol,
    displayProfit: true,
    stakingWithApprove: true,
  },
};

const lidoConfig: { ETH: IStakingFlowConfig } = {
  ETH: {
    ...commonStakeConfigs.ETH,
    enabled: true,
    unstakeWithSignMessage: true,
    claimWithAmount: true,
  },
};

export const pendleFlowConfig: IStakingFlowConfig = {
  enabled: true,
  tokenAddress: '',
  displayProfit: true,
  stakingWithApprove: true,
  withdrawWithTx: true,
  claimWithTx: true,
};

const stakingConfig: IStakingConfig = {
  [getNetworkIdsMap().eth]: {
    providers: {
      [EEarnProviderEnum.Lido]: {
        supportedSymbols: ['ETH'],
        configs: lidoConfig,
      },
      [EEarnProviderEnum.Everstake]: {
        supportedSymbols: ['ETH', 'POL'],
        configs: {
          ETH: {
            ...commonStakeConfigs.ETH,
            claimWithAmount: true,
          },
          POL: {
            ...commonStakeConfigs.POL,
            claimWithTx: true,
          },
        },
      },
      [EEarnProviderEnum.Morpho]: {
        supportedSymbols: [
          'USDC',
          'USDT',
          'DAI',
          'WETH',
          'cbBTC',
          'WBTC',
          'MORPHO',
        ],
        configs: {
          USDC: {
            enabled: true,
            tokenAddress: EthereumUSDC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          USDT: {
            enabled: true,
            tokenAddress: EthereumUSDT,
            displayProfit: true,
            stakingWithApprove: true,
          },
          DAI: {
            enabled: true,
            tokenAddress: EthereumDAI,
            displayProfit: true,
            stakingWithApprove: true,
          },
          WETH: {
            enabled: true,
            tokenAddress: EthereumWETH,
            displayProfit: true,
            stakingWithApprove: true,
          },
          cbBTC: {
            enabled: true,
            tokenAddress: EthereumCbBTC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          WBTC: {
            enabled: true,
            tokenAddress: EthereumWBTC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          MORPHO: {
            enabled: true,
            tokenAddress: EthereumMORPHO,
            displayProfit: true,
            stakingWithApprove: true,
          },
        },
      },
      [EEarnProviderEnum.Spark]: {
        supportedSymbols: ['USDC', 'USDT'],
        configs: {
          USDC: {
            enabled: true,
            tokenAddress: EthereumUSDC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          USDT: {
            enabled: true,
            tokenAddress: EthereumUSDT,
            displayProfit: true,
            stakingWithApprove: true,
          },
        },
      },
      [EEarnProviderEnum.Pendle]: {
        supportedSymbols: [],
        configs: {},
      },
      [EEarnProviderEnum.EtherFi]: {
        supportedSymbols: [
          'ETH',
          'WETH',
          'eETH',
          'weETH',
          'stETH',
          'USDC',
          'USDT',
          'WBTC',
          'cbBTC',
          'eBTC',
        ],
        configs: {
          ETH: commonStakeConfigs.ETH,
          WETH: {
            enabled: true,
            tokenAddress: EthereumWETH,
            displayProfit: true,
            stakingWithApprove: true,
          },
          eETH: {
            enabled: true,
            tokenAddress: EthereumEETH,
            displayProfit: true,
            stakingWithApprove: true,
          },
          weETH: {
            enabled: true,
            tokenAddress: EthereumWeETH,
            displayProfit: true,
            stakingWithApprove: true,
          },
          stETH: {
            enabled: true,
            tokenAddress: EthereumStETH,
            displayProfit: true,
            stakingWithApprove: true,
          },
          USDC: {
            enabled: true,
            tokenAddress: EthereumUSDC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          USDT: {
            enabled: true,
            tokenAddress: EthereumUSDT,
            displayProfit: true,
            stakingWithApprove: true,
          },
          WBTC: {
            enabled: true,
            tokenAddress: EthereumWBTC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          cbBTC: {
            enabled: true,
            tokenAddress: EthereumCbBTC,
            displayProfit: true,
            stakingWithApprove: true,
          },
          eBTC: {
            enabled: true,
            tokenAddress: EthereumEBTC,
            displayProfit: true,
            stakingWithApprove: true,
          },
        },
      },
      [EEarnProviderEnum.Native]: {
        supportedSymbols: ['WETH', 'USDT'],
        configs: {
          WETH: {
            enabled: true,
            tokenAddress: EthereumWETH,
            displayProfit: true,
            stakingWithApprove: true,
            withdrawWithTx: true,
            claimWithTx: true,
          },
          USDT: {
            enabled: true,
            tokenAddress: EthereumUSDT,
            displayProfit: true,
            stakingWithApprove: true,
            withdrawWithTx: true,
            claimWithTx: true,
          },
        },
      },
      [EEarnProviderEnum.Falcon]: {
        supportedSymbols: ['USDf'],
        configs: {
          USDf: {
            enabled: false,
            tokenAddress: EthereumUSDF,
            displayProfit: true,
            stakingWithApprove: true,
            withdrawWithTx: true,
          },
        },
      },
      [EEarnProviderEnum.Ethena]: {
        supportedSymbols: ['USDe'],
        configs: {
          USDe: {
            enabled: true,
            tokenAddress: EthereumUSDe,
            displayProfit: true,
            stakingWithApprove: false,
            withdrawWithTx: false,
          },
        },
      },
      [EEarnProviderEnum.Stakefish]: {
        supportedSymbols: ['ETH', 'POL'],
        configs: {
          ETH: {
            enabled: true,
            tokenAddress: EMPTY_NATIVE_TOKEN_ADDRESS,
            displayProfit: true,
            withdrawWithTx: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
          POL: {
            ...commonStakeConfigs.POL,
            claimWithTx: true,
          },
        },
      },
    },
  },
  [getNetworkIdsMap().arbitrum]: {
    providers: {
      [EEarnProviderEnum.Pendle]: {
        supportedSymbols: [],
        configs: {},
      },
      [EEarnProviderEnum.USDai]: {
        supportedSymbols: ['USDai'],
        configs: {
          USDai: {
            enabled: true,
            tokenAddress: ArbitrumUSDai,
            displayProfit: true,
            stakingWithApprove: true,
            withdrawWithTx: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
        },
      },
    },
  },
  [getNetworkIdsMap().base]: {
    providers: {
      [EEarnProviderEnum.Morpho]: {
        supportedSymbols: ['USDC', 'MORPHO'],
        configs: {
          USDC: {
            enabled: true,
            tokenAddress: BaseUSDC,
            displayProfit: true,
            stakingWithApprove: true,
          },
        },
      },
      [EEarnProviderEnum.Pendle]: {
        supportedSymbols: [],
        configs: {},
      },
    },
  },
  [getNetworkIdsMap().katana]: {
    providers: {
      [EEarnProviderEnum.Morpho]: {
        supportedSymbols: ['vbUSDC', 'MORPHO'],
        configs: {
          vbUSDC: {
            enabled: true,
            tokenAddress: KatanaVbUSDC,
            displayProfit: true,
            stakingWithApprove: true,
          },
        },
      },
    },
  },
  [getNetworkIdsMap().sepolia]: {
    providers: {
      [EEarnProviderEnum.Lido]: {
        supportedSymbols: ['ETH'],
        configs: {
          ...lidoConfig,
        },
      },
    },
  },
  [getNetworkIdsMap().bsc]: {
    providers: {
      [EEarnProviderEnum.Lista]: {
        supportedSymbols: ['USDT', 'LISTA'],
        configs: {
          USDT: {
            enabled: true,
            tokenAddress: BinanceSmartChainUSDT,
            displayProfit: true,
            stakingWithApprove: true,
          },
          LISTA: {
            enabled: true,
            tokenAddress: BinanceSmartChainLISTA,
            displayProfit: true,
            stakingWithApprove: true,
          },
        },
      },
      [EEarnProviderEnum.Pendle]: {
        supportedSymbols: [],
        configs: {},
      },
      [EEarnProviderEnum.Bitway]: {
        supportedSymbols: ['USDT', 'U', 'BTW'],
        configs: {
          USDT: {
            enabled: true,
            tokenAddress: BinanceSmartChainUSDT,
            displayProfit: true,
            stakingWithApprove: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
          U: {
            enabled: true,
            tokenAddress: BinanceSmartChainU,
            displayProfit: true,
            stakingWithApprove: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
          BTW: {
            enabled: true,
            tokenAddress: BinanceSmartChainBTW,
            displayProfit: true,
            stakingWithApprove: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
        },
      },
      // Unitas (OK-61790): USDT -> USDu vault, XAUt -> gold vault. Mint and
      // redeem are executed by Unitas (server-side order), the user only signs
      // approve / cooldown / claim.
      [EEarnProviderEnum.Unitas]: {
        supportedSymbols: ['USDT', 'XAUt'],
        configs: {
          USDT: {
            enabled: true,
            tokenAddress: BinanceSmartChainUSDT,
            displayProfit: true,
            stakingWithApprove: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
          XAUt: {
            enabled: true,
            tokenAddress: BinanceSmartChainXAUt,
            displayProfit: true,
            stakingWithApprove: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
        },
      },
    },
  },
  [getNetworkIdsMap().hyperevm]: {
    providers: {
      [EEarnProviderEnum.Pendle]: {
        supportedSymbols: [],
        configs: {},
      },
    },
  },
  [PlasmaNetworkId]: {
    providers: {
      [EEarnProviderEnum.Pendle]: {
        supportedSymbols: [],
        configs: {},
      },
    },
  },
  [getNetworkIdsMap().hoodi]: {
    providers: {
      [EEarnProviderEnum.Stakefish]: {
        supportedSymbols: ['ETH'],
        configs: {
          ETH: {
            enabled: true,
            tokenAddress: EMPTY_NATIVE_TOKEN_ADDRESS,
            displayProfit: true,
            withdrawWithTx: true,
            claimWithTx: true,
            allowPartialWithdraw: true,
          },
        },
      },
    },
  },
};

const accountDeriveInfo: IAccountDeriveInfoMapEvm = {
  default: {
    // category: `44'/${COINTYPE_ETH}'`,
    namePrefix: 'EVM',
    labelKey: ETranslations.bip44__standard,
    template: `m/44'/${COINTYPE_ETH}'/0'/0/${INDEX_PLACEHOLDER}`,
    coinType: COINTYPE_ETH,
    desc: `OneKey, MetaMask, Trezor, imToken, m/44'/60'/0'/0/*`,
  },
  // TODO
  // etcNative: {
  //   // category: `44'/${COINTYPE_ETH}'`,
  //   namePrefix: 'ETC-Native',
  //   labelKey: 'form__bip44_standard_cointype_61',
  //   template: `m/44'/${COINTYPE_ETC}'/0'/0/${INDEX_PLACEHOLDER}`,
  //   coinType: COINTYPE_ETC,
  //   desc: `m'/44'/61'/0'/*`,
  //   // ETC only, hide in other EVM chains
  //   enableConditions: [
  //     {
  //       networkId: [NETWORK_ID_ETC], // ETC
  //     },
  //   ],
  // },
  ledgerLive: {
    // category: `44'/${COINTYPE_ETH}'`,
    namePrefix: 'EVM Ledger Live',
    label: 'Ledger Live',
    idSuffix: 'LedgerLive', // hd-1--m/44'/60'/0'/0/0--LedgerLive
    template: `m/44'/${COINTYPE_ETH}'/${INDEX_PLACEHOLDER}'/0/0`,
    coinType: COINTYPE_ETH,
    desc: `m/44'/60'/*'/0/0`,
  },
  ledgerLegacy: {
    namePrefix: 'EVM Ledger Legacy',
    label: 'Ledger Legacy',
    idSuffix: 'LedgerLegacy', // hd-1--m/44'/60'/0'/0--LedgerLegacy
    template: `m/44'/${COINTYPE_ETH}'/0'/${INDEX_PLACEHOLDER}`,
    coinType: COINTYPE_ETH,
    desc: `m/44'/60'/0'/*`,
  },
};

const settings: IVaultSettings = {
  impl: IMPL_EVM,
  coinTypeDefault: COINTYPE_ETH,
  accountType: EDBAccountType.SIMPLE,

  importedAccountEnabled: true,
  hardwareAccountEnabled: true,
  externalAccountEnabled: true,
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

  defaultFeePresetIndex: 1,

  isUtxo: false,
  isSingleToken: false,
  NFTEnabled: true,
  nonceRequired: true,
  canEditNonce: true,
  canEditData: true,
  feeUTXORequired: false,
  editFeeEnabled: true,
  replaceTxEnabled: true,
  cancelTxEnabled: true,
  speedUpCancelEnabled: true,

  withL1BaseFee: true,
  transferZeroNativeTokenEnabled: true,
  gasLimitValidationEnabled: true,
  estimatedFeePollingInterval: 6,
  editApproveAmountEnabled: true,

  accountDeriveInfo,
  networkInfo: {
    default: {
      curve: 'secp256k1',
      addressPrefix: '',
    },
  },

  maxSendFeeUpRatio: {
    [networkIdMap.fevm]: 1.1,
    [networkIdMap.flare]: 1.1,
    [networkIdMap.mantle]: 1.2,
    [networkIdMap.mantapacific]: 1.2,
    [networkIdMap.hsk]: 1.2,
  },

  customRpcEnabled: true,

  stakingConfig,
  stakingResultPollingInterval: 5,

  withTxMessage: true,

  shouldFixMaxSendAmount: true,

  supportBatchEstimateFee: {
    [networkIdMap.eth]: true,
    [networkIdMap.sepolia]: true,
    [networkIdMap.arbitrum]: true,
    [networkIdMap.avalanche]: true,
    [networkIdMap.base]: true,
    [networkIdMap.optimism]: true,
    [networkIdMap.polygon]: true,
    [networkIdMap.bob]: true,
    [networkIdMap.taiko]: true,
    [networkIdMap.mantle]: true,
  },

  enabledInternalSignAndVerify: true,

  // ~200 token transfers stay well below the EIP-7825 per-tx gas cap (2^24)
  bulkSendMaxTransfersPerTx: 200,
};

export default Object.freeze(settings);
