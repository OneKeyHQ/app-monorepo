/**
 * One side of a liquidation map, column by column: entry `i` of every array
 * describes the same price level.
 */
export type IHydromancerLiquidationMapSide = {
  /** Index of the level on the price grid. */
  k: number[];
  /** Open positions liquidated in the level. */
  count: number[];
  /** Notional of the level held on isolated margin, in whole USD. */
  iso: string[];
  /** Notional of the largest position in the level, in whole USD. */
  max: string[];
} & {
  /** Notional of the level, in whole USD, per position size tier (`tiers`). */
  [tier: `t${number}`]: string[] | undefined;
};

/**
 * Hydromancer's liquidation map of one market, as served via OneKey's
 * utility backend from Hydromancer's Charts frontend API.
 *
 * Level `k` of group size `g` covers prices from `(1 + levelWidth) ** k` up to
 * `(1 + levelWidth) ** (k + g)`.
 */
export interface IHydromancerLiquidationMap {
  market: string;
  revision: string;
  grid: {
    /** Width of one grid step as a share of price: `0.0005` is 0.05%. */
    levelWidth: string;
    /** Grid steps per level in each entry of `groups`. */
    groupSizes: number[];
  };
  szDecimals: number;
  collateral: string;
  markAtSnapshot: string;
  /** Lower bound of each position size tier, in USD. */
  tiers: string[];
  /** The same map at every group size, keyed by the size. */
  groups: Record<
    string,
    | {
        long: IHydromancerLiquidationMapSide;
        short: IHydromancerLiquidationMapSide;
      }
    | undefined
  >;
}

/**
 * Snapshot timing metadata from Hydromancer's liquidation map snapshot index.
 */
export interface IHydromancerLiquidationMapSnapshot {
  snapshotId: string;
  /** When the maps were taken, in epoch milliseconds. */
  asOf: number;
  /** When the next maps are expected, in epoch milliseconds. */
  nextAtEstimate: number;
}

export interface IPerpLiquidationMapBackendResponse {
  coin: string;
  status: 'ready' | 'noMarket';
  snapshot: IHydromancerLiquidationMapSnapshot;
  map: IHydromancerLiquidationMap | null;
  previousMap?: IHydromancerLiquidationMap | null;
}

/**
 * Why `ServiceHyperliquid.getPerpLiquidationMap` failed, as the `code` of the
 * error it throws, which the background bridge keeps. No server sends these.
 */
export enum EPerpLiquidationMapErrorCode {
  Timeout = 915_001,
  /** The Utility endpoint changed while the request was on its way. */
  EndpointChanged = 915_002,
  /** No HTTP answer. */
  Network = 915_003,
  /** A non-2xx answer; the error's `httpStatusCode` has its status. */
  HttpStatus = 915_004,
  /** The backend could not reach its data source. */
  UpstreamUnavailable = 915_005,
  InvalidResponse = 915_006,
}
