import type { IEncodedTx } from '@onekeyhq/core/src/types';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';

export enum ESendFeeStatus {
  Loading = 'Loading',
  Idle = 'Idle',
  Success = 'Success',
  Error = 'Error',
}

export enum ESendFeeDiscountStatus {
  None = 'None',
  Discounted = 'Discounted',
  Free = 'Free',
}

export enum EFeeType {
  Standard = 'Standard',
  Custom = 'Custom',
}

export enum ETronResourceRentalPayType {
  Native = 'native',
  Token = 'token',
}

export type ITronResourceRentalInfo = {
  payType: ETronResourceRentalPayType;
  payTokenInfo?: {
    symbol: string;
    price: string;
    trxRatio: string;
    exchangeFee: number;
    payTxFeeAmount: string;
    payPurchaseTrxAmount: string;
    extraTrxNum: number;
    totalAmount: string;
  };
  resourcePrice: {
    price: number;
    minutes: number;
  };
  saveTRX?: string;
  isResourceRentalNeeded: boolean;
  isResourceRentalEnabled: boolean;
  isSwapTrxEnabled: boolean;
  createOrderParams?: {
    fromAddress: string;
    pledgeAddress: string;
    pledgeMinute: number;
    pledgeNum: number;
    pledgeBandwidthNum: number;
    extraTrxNum?: number;
  };
  isResourceClaimed?: boolean;
  isResourceRedeemed?: boolean;
};

// What the txs an account signs one after another take together, on a network
// where they share the account's resources (TRON: energy and bandwidth), and
// the one rental that pays for all of them.
export type IBatchResourceFee = {
  nativeSymbol: string;
  // Fiat price of the native token.
  nativeTokenPrice?: number;
  requiredEnergy: number;
  requiredBandwidth: number;
  // Native token the txs burn when nothing is rented.
  selfPaidFee: string;
  rental?: {
    // Switched on, as the estimate offers it.
    rentalInfo: ITronResourceRentalInfo;
    // What the order costs, in which coin, and that coin's fiat price.
    payAmount: string;
    paySymbol: string;
    payPrice: string;
    // How much of that coin the account holds, when it is not the native
    // token.
    payTokenBalance?: string;
    // Native token that still burns once the rented resources are there.
    feeAfterRental: string;
    // Native token to keep on top: the quote leaves out the bandwidth the
    // payment itself takes, which the txs may then have to burn for.
    paymentReserve: string;
  };
};

export type IGasEIP1559 = {
  baseFeePerGas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  gasLimit: string;
  gasLimitForDisplay: string;
  gasPrice?: string;
  confidence?: number;
};

export type IGasLegacy = {
  gasPrice: string;
  gasLimit: string;
  gasLimitForDisplay?: string;
};

export type IFeeUTXO = {
  feeRate?: string;
  feeValue?: string;
};

export type IFeeTron = {
  accountInfo: {
    energyTotal: number;
    energyUsed: number;
    freeEnergyTotal: number;
    freeEnergyUsed: number;
    // Bandwidth the account has and has used, sent with a batch estimate.
    netTotal?: number;
    netUsed?: number;
  };
  requiredBandwidth: number;
  requiredEnergy: number;
  originalFee: number;
  // Only on the summary of a batch estimate, for all of its txs together:
  // what the account's own energy and bandwidth leave uncovered, and what
  // still burns once the quoted rental has arrived. The quote leaves out what
  // the rental payment itself takes (`rentalPaymentResourcesIncluded` false).
  energyDeficit?: number;
  bandwidthDeficit?: number;
  baseFeeAfterRental?: string;
  rentalPaymentResourcesIncluded?: boolean;
  saveTRX?: string;
  payWithUSDT?: boolean;
  balances: Record<string, string>;
  tokenPrices: Record<string, string>;
  info: {
    orderPrice: number;
    prices: Record<string, string>;
    ratio: string;
    pledgeMinute: number;
    payCoinAmt: number;
    payCoinCode: string;
    extraTrxNum: number;
    purchaseTRXFee: number;
    exchangeFee: number;
  };
  createOrderParams?: {
    fromAddress: string;
    pledgeAddress: string;
    pledgeMinute: number;
    pledgeNum: number;
    pledgeBandwidthNum: number;
    payToken: string;
  };
};

export type IFeeSol = {
  computeUnitPrice: string;
};

export type IFeeDot = {
  extraTipInDot: string; // number
};

export type IFeeSui = {
  proposalBudgetPayer?: 'signer' | 'other';
  proposalSignerIsSender?: boolean;
  budget: string;
  gasPrice: string;
  computationCost?: string;
  computationCostBase?: string;
  storageCost?: string;
  storageRebate?: string;
  gasLimit?: string;
};

export type IFeeCkb = {
  feeRate?: string;
  gasLimit?: string;
  gasPrice?: string;
};

export type IFeeAlgo = {
  minFee: string;
  baseFee: string;
};

export type IFeeFil = {
  gasFeeCap: string;
  gasPremium: string;
  gasLimit: string;
};

export type IFeeNeoN3 = {
  networkFee: string;
  priorityFee: string;
  systemFee: string;
};

export type IFeeStarknetResourceBound = {
  maxAmount: string;
  maxPricePerUnit: string;
  estimatedPricePerUnit?: string;
};

// Amounts are decimal strings in FRI (STRK base unit).
export type IFeeStarknet = {
  l1Gas: IFeeStarknetResourceBound;
  l2Gas: IFeeStarknetResourceBound;
  l1DataGas: IFeeStarknetResourceBound;
  // Node's overall_fee estimate before the resource-bounds overhead; used as the display minimum.
  overallFee?: string;
  // Present only on the first outgoing tx of an account (DEPLOY_ACCOUNT leg).
  deployAccountFee?: string;
  // The node's overall_fee for that leg; the display value, deployAccountFee its bound.
  deployAccountOverallFee?: string;
};

export type INetworkFeeInfo =
  | IGasLegacy
  | IGasEIP1559
  | IFeeUTXO
  | IFeeTron
  | IFeeSol
  | IFeeCkb
  | IFeeAlgo
  | IFeeDot
  | IFeeSui
  | IFeeFil
  | IFeeNeoN3
  | IFeeStarknet;

export type IBatchEstimateFeeParams = {
  accountId: string;
  networkId: string;
  encodedTxs: IEncodedTx[];
  // Gas Account sponsorship of the whole sequence (OK-68612). The backend only
  // evaluates it when all four fields are present, so a caller that omits any
  // of them gets the plain batch estimate.
  accountAddress?: string;
  gasAccountEnabled?: boolean;
  lockedUserNonce?: number;
  scenario?: IGasAccountApiScenario;
};

// Gas Account scenario codes maintained as a frontend contract enum.
// Backend intentionally does not expose these; new values land via coordinated
// PR with the onchain server team (see scenario-gate.types.ts on backend).
// Note: internal-account transfers intentionally share the 'send' scenario —
// the backend scenario gate does not differentiate them at this time.
export const GAS_ACCOUNT_SCENARIOS = [
  'send',
  'swap',
  'perps',
  'earn',
  'dapp',
  'privateSend',
] as const;
// Frontend-only scenario codes that intentionally opt out of Gas Account.
// These must not be sent to backend estimate-fee as scenario values.
export const GAS_ACCOUNT_DISABLED_SCENARIOS = ['defi'] as const;
export type IGasAccountApiScenario = (typeof GAS_ACCOUNT_SCENARIOS)[number];
export type IGasAccountDisabledScenario =
  (typeof GAS_ACCOUNT_DISABLED_SCENARIOS)[number];
export type IGasAccountScenario =
  | IGasAccountApiScenario
  | IGasAccountDisabledScenario;

export type IEstimateGasParams = {
  accountId: string;
  networkId: string;
  accountAddress: string;
  encodedTx?: IEncodedTx;
  transfersInfo?: ITransferInfo[];
  lockedUserNonce?: number;
  gasAccountEnabled?: boolean;
  scenario?: IGasAccountApiScenario;
};

export type IGasPayer = 'user' | 'gasAccount';

export type IGasAccountQuote = {
  quoteId: string;
  maxFee: string;
  expiresAt: string;
  // Who the sponsored quote is bound to (OK-64746 member dimension).
  // `ownerType === 'member'` means Prime will re-check the OneKey ID member
  // at execute time, so a login change after this estimate needs a re-quote.
  // A missing quote never implies an anonymous quote.
  identity?: {
    ownerType?: string;
  };
  // Present on a batch quote (OK-68612): the quote pays for every leg of the
  // sequence it names, although only the first leg carries it.
  sequenceId?: string;
  sequenceLegCount?: number;
};

export type IGasAccountUiState = {
  payer?: IGasPayer;
  gasAccountEligible?: boolean;
  gasAccountQuote?: IGasAccountQuote;
  selectedPayer?: 'user' | 'gasAccount';
  lockedUserNonce?: number;
  idempotencyKey?: string;
  // L3 scenario gate reason from backend when gasAccountEligible=false due to
  // business-scenario policy (vs L2 chain-level degradation).
  gasAccountScenarioReason?: string;
  // Backend reason the estimate came back self-paid (see IEstimateGasResp).
  gasAccountSkipReason?: string;
};

export type IFeesInfoUnit = {
  common: {
    baseFee?: string;
    feeDecimals: number;
    feeSymbol: string;
    nativeDecimals: number;
    nativeSymbol: string;
    nativeTokenPrice?: number;
  };
  gas?: IGasLegacy[];
  gasEIP1559?: IGasEIP1559[];
  feeUTXO?: IFeeUTXO[];
  feeTron?: IFeeTron[];
  feeSol?: IFeeSol[];
  feeCkb?: IFeeCkb[];
  feeAlgo?: IFeeAlgo[];
  feeDot?: IFeeDot[];
  feeBudget?: IFeeSui[];
  feeNeoN3?: IFeeNeoN3[];
  feeStarknet?: IFeeStarknet[];
};

export type IFeeInfoUnit = {
  common: {
    baseFee?: string;
    feeDecimals: number;
    feeSymbol: string;
    nativeDecimals: number;
    nativeSymbol: string;
    nativeTokenPrice?: number;
  };
  gas?: IGasLegacy;
  gasEIP1559?: IGasEIP1559;
  feeUTXO?: IFeeUTXO;
  feeTron?: IFeeTron;
  feeSol?: IFeeSol;
  feeCkb?: IFeeCkb;
  feeAlgo?: IFeeAlgo;
  feeDot?: IFeeDot;
  feeBudget?: IFeeSui;
  feeNeoN3?: IFeeNeoN3;
  feeStarknet?: IFeeStarknet;
};

export type IEstimateFeeParamsSol = {
  computeUnitLimit: string;
  baseFee: string; // lamports
  computeUnitPriceDecimals: number;
  // microLamports per CU carried by the tx itself; '0' when it has no
  // SetComputeUnitPrice. Used to display dApp-built txs read-only instead of
  // the server estimate.
  computeUnitPriceInTx?: string;
};

export type IEstimateFeeParams = {
  estimateFeeParamsSol?: IEstimateFeeParamsSol;
};

export type ISendSelectedFeeInfo = {
  feeInfo: IFeeInfoUnit;
  total: string;
  totalNative: string;
  totalFiat: string;
  totalNativeForDisplay: string;
  totalFiatForDisplay: string;
};

export type IEstimateGasResp = {
  isEIP1559: boolean;
  feeDecimals: number;
  feeSymbol: string;
  nativeDecimals: number;
  nativeSymbol: string;
  baseFee?: string;
  computeUnitPrice?: string;
  gas?: IGasLegacy[];
  gasEIP1559?: IGasEIP1559[];
  feeUTXO?: IFeeUTXO[];
  feeTron?: IFeeTron[];
  gasFil?: IFeeFil[];
  feeCkb?: IFeeCkb[];
  feeAlgo?: IFeeAlgo[];
  nativeTokenPrice?: {
    price: number;
    price24h: number;
  };
  feeData?: {
    extraTip: string; // dot extraTip
  }[];
  feeBudget?: IFeeSui[];
  feeNeoN3?: IFeeNeoN3[];
  feeStarknet?: IFeeStarknet[];

  payer?: IGasPayer;
  gasAccountEligible?: boolean;
  gasAccountQuote?: IGasAccountQuote;
  // L3 scenario gate reason — present when eligible=false due to scenario policy.
  // Unbounded string (backend uses this to observe unknown client values); frontend
  // does prefix checks like startsWith('scenario_disabled_').
  gasAccountScenarioReason?: string;
  // Why the backend returned payer=user instead of a sponsored quote
  // (OK-64746). Open string; known values: member_required, member_pending,
  // member_unavailable (OnChain) and eligibility_unavailable,
  // eligibility_rejected (BFF). Unknown values are plain self-pay; absence
  // carries no meaning (e.g. no quote, GA check disabled).
  gasAccountSkipReason?: string;
};

export type IServerBatchEstimateFeeResponse = {
  data: {
    isEIP1559: boolean;
    feeDecimals: number;
    feeSymbol: string;
    nativeDecimals: number;
    nativeSymbol: string;
    baseFee?: string;
    computeUnitPrice?: string;
    nativeTokenPrice?: {
      price: number;
      price24h: number;
    };
    // TRON: one entry for the whole batch. Its txs share the account's
    // energy and bandwidth, and a rental is quoted for all of them at once.
    feeTron?: IFeeTron[];
    // The Gas Account decision of a sequence is carried by its first leg only;
    // the later legs of a sponsored sequence come back as `payer: 'user'`.
    result: ({
      gas: IGasLegacy[];
      gasEIP1559: IGasEIP1559[];
      feeStarknet?: IFeeStarknet[];
    } & Pick<
      IEstimateGasResp,
      | 'payer'
      | 'gasAccountEligible'
      | 'gasAccountQuote'
      | 'gasAccountScenarioReason'
      | 'gasAccountSkipReason'
    >)[];
  };
};

export type IServerEstimateFeeResponse = {
  data: {
    data: IEstimateGasResp;
  };
};

export type IFeeSelectorItem = {
  label: string;
  icon: string;
  value: number;
  feeInfo: IFeeInfoUnit;
  type: EFeeType;
};

export type IMultiTxsFeeSelectorItem = {
  label: string;
  icon: string;
  value: number;
  feeInfos: IFeeInfoUnit[];
  type: EFeeType;
};

export interface IServerGasPriceParams {
  networkId: string;
}

export interface IServerGasPriceItem {
  gasPrice: string;
  gasLimit?: string;
  gasLimitForDisplay?: string;
}

export interface IServerGasEIP1995Item {
  baseFeePerGas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  gasLimit?: string;
  gasLimitForDisplay?: string;
  gasPrice?: string;
  confidence?: number;
}

export interface IServerGasPriceResponse {
  isEIP1559?: boolean;
  gas?: IServerGasPriceItem[];
  gasEIP1559?: IServerGasEIP1995Item[];
  feeUTXO?: IFeeUTXO[];
}

export interface IServerGasFeeParams {
  networkId: string;
  encodedTx: IEncodedTx;
}

export interface IServerGasFeeResponse {
  baseFee?: string;
}

export interface IServerGasLimitParams {
  networkId: string;
  encodedTx: IEncodedTx;
}

export interface IServerGasLimitResponse {
  gasLimit: string;
  estimateGasLimit?: string;
}
