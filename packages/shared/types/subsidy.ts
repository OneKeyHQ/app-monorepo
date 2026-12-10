// Network fee subsidy records of the signed-in OneKey ID, served by Prime:
//   GET /prime/v1/subsidy/history  (last 90 days, newest first)
//   GET /prime/v1/subsidy/summary  (all-time totals)
//
// The contract lets the server add fields and enum values without a version
// bump, so every enum-like field is typed as `string`: an unknown value must
// be rendered as a generic fallback, never treated as an error.

export enum ESubsidyRecordKind {
  GaSponsorship = 'ga_sponsorship',
  TronEnergy = 'tron_energy',
}

export enum ESubsidyTronOperation {
  FreeClaim = 'free_claim',
  CodeRedeem = 'code_redeem',
}

export enum ESubsidyTronState {
  Dispatching = 'dispatching',
  SupplierAccepted = 'supplier_accepted',
  SupplierRejected = 'supplier_rejected',
  Unknown = 'unknown',
}

export enum ESubsidyGaAmountStatus {
  Evidenced = 'evidenced',
  Pending = 'pending',
  Unavailable = 'unavailable',
}

export enum ESubsidySourceStatus {
  Ok = 'ok',
  Unavailable = 'unavailable',
}

export type ISubsidyFeeAmount = {
  // Integer string in the smallest unit of the network's native token.
  value: string;
  unit: string;
};

export type ISubsidyUsdAmount = {
  // Decimal string; the platform's cost valuation, not what the user saved.
  value: string;
  basis: string;
};

// The USD cost in the currency of the request (`x-onekey-request-currency`),
// converted at the rate of the response, so it moves with the rate while the
// USD cost does not.
export type ISubsidyFiatAmount = {
  // Decimal string of up to 12 significant digits; rounding is the App's.
  value: string;
  // The currency `value` is in, lowercase. Not always the one asked for: the
  // server answers in `usd` when it cannot convert, so the symbol must follow
  // this field and never the App's own setting.
  currency: string;
  // 1 USD in `currency`.
  rate: string;
  rateUpdatedAt: string | null;
  basis: string;
  // Present only when the server fell back to USD.
  fallback?: { requested: string; reason: string };
};

type ISubsidyRecordBase = {
  id: string;
  kind: string;
  operation: string;
  networkId: string;
  address: string | null;
  createdAt: string;
  resolvedAt: string | null;
  state: string;
};

export type ISubsidyGaRecord = ISubsidyRecordBase & {
  kind: ESubsidyRecordKind.GaSponsorship;
  transaction: { hash: string; blockNumber: number | null } | null;
  ga: {
    settlementStage: string | null;
    amountStatus: string;
    userTxFee: ISubsidyFeeAmount | null;
    fundingTxFee: ISubsidyFeeAmount | null;
    // null means "no evidenced amount"; it must never be displayed as 0.
    sponsorCostUsd: ISubsidyUsdAmount | null;
    // null whenever `sponsorCostUsd` is. Absent on a server that does not
    // convert yet.
    sponsorCostFiat?: ISubsidyFiatAmount | null;
    netSubsidy: null;
    // Gas Account scenario of the sponsored transaction. Agreed with the
    // backend but not returned yet; absent on every record until it ships.
    scenario?: string;
  };
};

// An issuance attempt, not a delivery record: `supplier_accepted` only means
// the supplier took the request. It carries no amount or energy quantity.
export type ISubsidyTronRecord = ISubsidyRecordBase & {
  kind: ESubsidyRecordKind.TronEnergy;
  transaction: null;
};

export type ISubsidyRecord = ISubsidyGaRecord | ISubsidyTronRecord;

export type ISubsidyHistory = {
  contractVersion: number;
  subjectScope: string;
  items: ISubsidyRecord[];
  nextCursor: string | null;
  // false when a source failed: the list is partial, not empty.
  complete: boolean;
  sources: { kind: string; status: string }[];
  // Records in the 90-day window that match the query's filter. Sent with the
  // first page only: later pages omit it and the first page's value stands.
  // 0 means no records; null means the count is temporarily unavailable.
  total?: number | null;
};

export type ISubsidyHistoryParams = {
  kind?: ESubsidyRecordKind;
  networkId?: string;
  address?: string;
  // 1-50, server default 20.
  limit?: number;
  // Two ways to move through the list, never both in one request (the server
  // answers 90001): `page` (1-based) jumps to any page, `cursor` continues
  // from the `nextCursor` of the previous response.
  page?: number;
  cursor?: string;
};

// The OneKey ID the caller is about to show a query's result for. When given,
// the request is sent only as that member and fails if the session changes
// before the response arrives. It is never sent to the server.
export type ISubsidyQueryOwner = {
  onekeyUserId?: string;
};

// The OneKey ID a TRON energy issuance the user starts by hand (free claim,
// code redemption) is made for. The request is sent only as that member. The
// field has to be stated even when the member is unknown: such an issuance is
// refused, never sent anonymously. It is never sent to the server.
export type ITronIssuanceOwner = {
  onekeyUserId: string | undefined;
};

export type ISubsidySummary = {
  contractVersion: number;
  subjectScope: string;
  asOf: string;
  // `ga` / `tron` are present only for the kinds the query selected; both are
  // returned when `kind` is omitted.
  ga?: {
    operations: number;
    // Records in the `settled` state.
    sponsoredCount: number;
    evidencedOperations: number;
    feeTotals: {
      networkId: string;
      userTxFee: ISubsidyFeeAmount;
      fundingTxFee: ISubsidyFeeAmount | null;
      operations: number;
    }[];
    // Covers `coveredCount` settled records only, which can be fewer than
    // `sponsoredCount`.
    sponsorCostUsd: (ISubsidyUsdAmount & { coveredCount: number }) | null;
    // The USD total converted once, not the sum of the converted records.
    // null whenever `sponsorCostUsd` is; absent on a server that does not
    // convert yet.
    sponsorCostFiat?: (ISubsidyFiatAmount & { coveredCount: number }) | null;
  };
  tron?: {
    attempts: number;
    byState: Partial<Record<ESubsidyTronState, number>>;
  };
};
