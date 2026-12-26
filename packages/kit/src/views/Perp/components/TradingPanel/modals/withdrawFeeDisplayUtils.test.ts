import {
  type IUsdcWithdrawFeeQuote,
  USDC_WITHDRAW_DESTINATIONS,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import {
  formatUsdcWithdrawFeeText,
  getWithdrawFeeState,
} from './withdrawFeeDisplayUtils';

const cctpQuote: IUsdcWithdrawFeeQuote = {
  components: [
    {
      kind: 'cctpForwarding',
      amount: '0.2',
      token: 'USDC',
      debitedFrom: 'withdrawAmount',
      isEstimate: false,
    },
  ],
  quotedAt: 1,
};

describe('formatUsdcWithdrawFeeText', () => {
  it('shows an account-specific reserve with the CCTP forwarding fee', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: cctpQuote,
        reserve: '1',
        includeReserve: true,
      }),
    ).toBe('$1.20');
  });

  it('marks a fallback reserve as estimated alongside the CCTP fee', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: cctpQuote,
        reserve: '1.01',
        includeReserve: true,
        isReserveEstimate: true,
      }),
    ).toBe('≈ $1.21');
  });

  it('does not apply a fallback estimate to a legacy bridge fee', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: {
          components: [
            {
              kind: 'legacyBridge',
              amount: '1',
              token: 'USDC',
              debitedFrom: 'withdrawAmount',
              isEstimate: false,
            },
          ],
          quotedAt: 1,
        },
        reserve: '1.01',
        includeReserve: false,
        isReserveEstimate: true,
      }),
    ).toBe('$1.00');
  });

  it('keeps the sub-cent indicator for the minimum reserve', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: cctpQuote,
        reserve: '0.01',
        includeReserve: true,
      }),
    ).toBe('< $0.21');
  });

  it('keeps the estimate indicator when summing an estimated forwarding fee', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: {
          ...cctpQuote,
          components: cctpQuote.components.map((component) => ({
            ...component,
            isEstimate: true,
          })),
        },
        reserve: '0.01',
        includeReserve: true,
      }),
    ).toBe('≈ $0.21');
  });

  it('keeps a standalone fee unchanged without a reserve', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: cctpQuote,
        reserve: undefined,
        includeReserve: false,
      }),
    ).toBe('$0.20');
  });

  it('replaces the HyperEVM preview instead of showing it twice', () => {
    const hyperEvmQuote: IUsdcWithdrawFeeQuote = {
      components: [
        {
          kind: 'hyperEvmGas',
          amount: '0.01',
          token: 'USDC',
          debitedFrom: 'spotHypeOrSourceUsdc',
          isEstimate: true,
          displayAsLessThan: true,
        },
      ],
      quotedAt: 1,
    };

    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: hyperEvmQuote,
        reserve: '1.2345678',
        includeReserve: true,
      }),
    ).toBe('$1.23');
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: hyperEvmQuote,
        reserve: '1.01',
        includeReserve: true,
        isReserveEstimate: true,
      }),
    ).toBe('≈ $1.01');
  });

  it('shows an estimate while the account reserve is unknown', () => {
    expect(
      formatUsdcWithdrawFeeText({
        feeQuote: cctpQuote,
        reserve: undefined,
        includeReserve: true,
      }),
    ).toBe('≈ $0.21');
  });
});

describe('withdrawal preview and submission readiness', () => {
  const [ethereum, , , arbitrum, , hyperEvm] = USDC_WITHDRAW_DESTINATIONS;
  const preview = {
    destination: arbitrum,
    route: 'cctp' as const,
    routeReady: false,
  };
  const reserve = { reserve: '0.01', isEstimate: false };
  const confirmed = { ...preview, reserve, routeReady: true, quote: cctpQuote };

  it('uses the destination fallback and minimum gas while the form is cold', () => {
    expect(getWithdrawFeeState(preview)).toMatchObject({
      feeText: '≈ $0.21',
      ready: false,
    });
    expect(
      getWithdrawFeeState({ ...preview, destination: ethereum }),
    ).toMatchObject({
      feeText: '≈ $1.21',
      ready: false,
    });
  });

  it('shows a cached quote immediately without authorizing the amount', () => {
    const state = getWithdrawFeeState({
      ...preview,
      destination: ethereum,
      cachedQuote: cctpQuote,
      routeReady: true,
      reserve,
    });
    expect(state.feeText).toBe('≈ $0.21');
    expect(state.ready).toBe(false);
    expect(state.cctpFee).toBeUndefined();
  });

  it('requires a confirmed route, forwarding fee and matching reserve for CCTP', () => {
    expect(getWithdrawFeeState(confirmed)).toMatchObject({
      ready: true,
      feeText: '< $0.21',
      cctpFee: '0.2',
    });
    for (const change of [
      { routeReady: false },
      { reserve: undefined },
      { reserve: { reserve: '1.01', isEstimate: true } },
      {
        quote: {
          ...cctpQuote,
          components: cctpQuote.components.map((item) => ({
            ...item,
            isEstimate: true as const,
          })),
        },
      },
    ]) {
      const state = getWithdrawFeeState({ ...confirmed, ...change });
      expect(state.ready).toBe(false);
      expect(state.feeText).toMatch(/^≈ /);
    }
  });

  it('ignores CCTP data for the bridge and HyperEVM', () => {
    const bridge = { ...confirmed, route: 'bridge' as const };
    expect(getWithdrawFeeState(bridge)).toMatchObject({
      ready: true,
      feeText: '$1.00',
    });
    expect(getWithdrawFeeState({ ...bridge, routeReady: false })).toMatchObject(
      { ready: false, feeText: '≈ $1.00' },
    );
    expect(
      getWithdrawFeeState({ ...bridge, destination: ethereum }).ready,
    ).toBe(false);
    expect(
      getWithdrawFeeState({ ...preview, destination: hyperEvm }),
    ).toMatchObject({ ready: false, feeText: '≈ $0.01' });
    expect(
      getWithdrawFeeState({ ...bridge, destination: hyperEvm }),
    ).toMatchObject({ ready: true, feeText: '< $0.01' });
  });
});
