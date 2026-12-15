/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';
import { positionPendingTag } from './myPortfolio.utils';
import {
  resetSentDepositsForTest,
  useSentDepositCards,
} from './useSentDepositCards';

import type { IEarnPositionView, IEarnProtocolView } from './earnPositionModel';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';

const mockGetLocalHistoryTxById = jest.fn();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      getLocalHistoryTxById: (params: unknown): unknown =>
        mockGetLocalHistoryTxById(params),
    },
  },
}));

const BASE = 'evm--8453';
const morpho = fixtureOf({
  networkId: BASE,
  chain: 'base',
  protocol: 'morpho',
  protocolName: 'Morpho',
  category: 'yield',
  groupId: 'morpho:base:pangolins',
  name: 'Pangolins USDC',
  assets: [tokenOf({ symbol: 'USDC', amount: '50', price: 1 })],
  earn: { vault: '0xpangolins' },
});
const aave = fixtureOf({
  networkId: 'evm--1',
  chain: 'eth',
  protocol: 'aave',
  protocolName: 'Aave',
  category: 'lending',
  groupId: 'aave:eth:usdt',
  name: 'USDT',
  assets: [tokenOf({ symbol: 'USDT', amount: '5', price: 1 })],
});

function cardOf(source: IEarnPortfolioPosition): IEarnProtocolView {
  const holding: IEarnPositionView = {
    key: source.groupId,
    value: { value: 0, hasAvailableValue: false, hasUnavailableValue: false },
    sections: [],
    principalClaims: [],
    claimableRewards: [],
    hasDeposit: true,
    hasRewards: false,
    hasPendingWithdrawal: false,
    hasClaimable: false,
    source,
    sources: [source],
  };
  return {
    key: `${source.networkId}-${source.protocol}`,
    protocol: source.protocol,
    networkId: source.networkId,
    name: source.protocolName,
    value: { value: 1, hasAvailableValue: true, hasUnavailableValue: false },
    positions: [holding],
  };
}

const deposit: IStakePendingTx = {
  id: 'tx-1',
  decodedTx: {
    txid: '0xtx-1',
    owner: '0xowner',
    signer: '0xowner',
    actions: [],
    status: EDecodedTxStatus.Pending,
    networkId: BASE,
    accountId: 'hd-1--evm',
    extraInfo: null,
  },
  stakingInfo: {
    protocol: 'Morpho',
    label: EEarnLabels.Stake,
    tags: [positionPendingTag(morpho)],
    send: {
      amount: '50',
      token: {
        decimals: 6,
        name: 'USD Coin',
        symbol: 'USDC',
        address: '0xusdc',
        isNative: false,
      },
    },
  },
};

type IProps = Parameters<typeof useSentDepositCards>[0];

const NO_TXS: IStakePendingTx[] = [];
const NO_POSITIONS: IEarnPortfolioPosition[] = [];
const NO_CARDS: IEarnProtocolView[] = [];
const base: IProps = {
  accountKey: 'hd-1',
  pendingTxs: NO_TXS,
  positions: NO_POSITIONS,
  protocols: NO_CARDS,
  isSettled: true,
};

beforeEach(() => {
  mockGetLocalHistoryTxById.mockReset();
  // The page keeps an account's deposits for the runtime (PORT-08)
  resetSentDepositsForTest();
});

describe('useSentDepositCards', () => {
  it('flashes the first cards once when they come into a page that settled empty, and not on later reads', () => {
    const { result, rerender } = renderHook(
      (props: IProps) => useSentDepositCards(props),
      { initialProps: base },
    );
    expect(result.current.landing).toBeUndefined();
    const first = [cardOf(morpho)];
    rerender({ ...base, positions: [morpho], protocols: first });
    expect(result.current.landing?.cardKeys).toEqual([`${BASE}-morpho`]);
    const landing = result.current.landing;
    rerender({
      ...base,
      positions: [morpho, aave],
      protocols: [...first, cardOf(aave)],
    });
    expect(result.current.landing).toBe(landing);
  });

  it('does not flash the cards a first read brings', () => {
    const { result, rerender } = renderHook(
      (props: IProps) => useSentDepositCards(props),
      { initialProps: { ...base, isSettled: false } },
    );
    rerender({ ...base, positions: [morpho], protocols: [cardOf(morpho)] });
    expect(result.current.landing).toBeUndefined();
  });

  it('keeps a sent deposit on its Pending card until its holding is read, then flashes that card', async () => {
    mockGetLocalHistoryTxById.mockResolvedValue({
      decodedTx: { status: EDecodedTxStatus.Confirmed },
    });
    const { result, rerender } = renderHook(
      (props: IProps) => useSentDepositCards(props),
      { initialProps: { ...base, pendingTxs: [deposit] } },
    );
    expect(result.current.deposits).toMatchObject([
      { tx: { id: 'tx-1' }, isPending: true },
    ]);
    // Confirmed: off the pending list, its holding not read yet
    rerender(base);
    expect(result.current.deposits).toMatchObject([
      { tx: { id: 'tx-1' }, isPending: false },
    ]);
    await waitFor(() =>
      expect(mockGetLocalHistoryTxById).toHaveBeenCalledWith({
        accountId: 'hd-1--evm',
        networkId: BASE,
        historyId: 'tx-1',
      }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.deposits).toHaveLength(1);
    rerender({ ...base, positions: [morpho], protocols: [cardOf(morpho)] });
    expect(result.current.deposits).toEqual([]);
    expect(result.current.landing?.cardKeys).toEqual([`${BASE}-morpho`]);
  });

  it('takes the card away when the deposit did not go through', async () => {
    mockGetLocalHistoryTxById.mockResolvedValue({
      decodedTx: { status: EDecodedTxStatus.Failed },
    });
    const { result, rerender } = renderHook(
      (props: IProps) => useSentDepositCards(props),
      { initialProps: { ...base, pendingTxs: [deposit] } },
    );
    rerender(base);
    await waitFor(() => expect(result.current.deposits).toEqual([]));
  });

  it('starts over with another account', () => {
    const { result, rerender } = renderHook(
      (props: IProps) => useSentDepositCards(props),
      { initialProps: { ...base, pendingTxs: [deposit] } },
    );
    expect(result.current.deposits).toHaveLength(1);
    rerender({
      ...base,
      accountKey: 'hd-2',
      isSettled: false,
    });
    expect(result.current.deposits).toEqual([]);
  });

  it('keeps a confirmed deposit on its Pending card when the page opens again within the wait (PORT-08)', async () => {
    mockGetLocalHistoryTxById.mockResolvedValue({
      decodedTx: { status: EDecodedTxStatus.Confirmed },
    });
    const first = renderHook((props: IProps) => useSentDepositCards(props), {
      initialProps: { ...base, pendingTxs: [deposit] },
    });
    first.rerender(base);
    await waitFor(() => expect(mockGetLocalHistoryTxById).toHaveBeenCalled());
    first.unmount();
    // Opened again: the pending list no longer has the deposit
    const again = renderHook((props: IProps) => useSentDepositCards(props), {
      initialProps: base,
    });
    expect(again.result.current.deposits).toMatchObject([
      { tx: { id: 'tx-1' }, isPending: false },
    ]);
    again.rerender({
      ...base,
      positions: [morpho],
      protocols: [cardOf(morpho)],
    });
    expect(again.result.current.deposits).toEqual([]);
  });
});
