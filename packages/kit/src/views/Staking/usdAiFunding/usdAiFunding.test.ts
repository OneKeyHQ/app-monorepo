import {
  USD_AI_ARBITRUM_ADDRESSES,
  USD_AI_DEFAULT_USDC_FUNDING_ROUTE,
  createUSDaiFundingPlan,
  evaluateUSDaiSwapLiquidityRisk,
  reconcileUSDaiFundingRecovery,
  runUSDaiFundingFlow,
} from '.';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ESwapQuoteSource } from '@onekeyhq/shared/types/swap/types';

import type { IUSDaiFundingAdapter, IUSDaiFundingRecord } from './types';

const ARBITRUM_NETWORK_ID = 'evm--42161';
const ACCOUNT_ID = 'hd-1--m/44/60/0/0/0';
const ACCOUNT_ADDRESS = '0x1111111111111111111111111111111111111111';

function createMockAdapter(
  overrides: Partial<IUSDaiFundingAdapter> = {},
): IUSDaiFundingAdapter & {
  balances: Record<string, string>;
  allowances: Record<string, string>;
  persisted: IUSDaiFundingRecord[];
} {
  const balances: Record<string, string> = {
    [USD_AI_ARBITRUM_ADDRESSES.pyusd]: '0',
    [USD_AI_ARBITRUM_ADDRESSES.usdAi]: '0',
    [USD_AI_ARBITRUM_ADDRESSES.sUSDai]: '0',
  };
  const allowances: Record<string, string> = {};
  const persisted: IUSDaiFundingRecord[] = [];

  return {
    balances,
    allowances,
    persisted,
    isAccountCurrent: jest.fn(() => true),
    assertStakeAmount: jest.fn(async () => undefined),
    readReceiptCredit: jest.fn(
      async ({ tokenAddress }) => balances[tokenAddress],
    ),
    readTokenBalance: jest.fn(async ({ tokenAddress }) => {
      const val = balances[tokenAddress.toLowerCase()];
      if (val === undefined) {
        throw new OneKeyLocalError(`Missing mock balance for ${tokenAddress}`);
      }
      return val;
    }),
    readTokenAllowance: jest.fn(
      async ({ tokenAddress, spenderAddress }) =>
        allowances[
          `${tokenAddress.toLowerCase()}:${spenderAddress.toLowerCase()}`
        ] ?? '0',
    ),
    executeSwap: jest.fn(async ({ toTokenAddress }) => {
      if (toTokenAddress === USD_AI_ARBITRUM_ADDRESSES.pyusd) {
        // Simulate actual slipped onchain receipt lower than 100 USDC input.
        balances[USD_AI_ARBITRUM_ADDRESSES.pyusd] = '99.180123';
      } else if (toTokenAddress === USD_AI_ARBITRUM_ADDRESSES.usdAi) {
        balances[USD_AI_ARBITRUM_ADDRESSES.usdAi] = '99.812345000000000001';
      } else if (toTokenAddress === USD_AI_ARBITRUM_ADDRESSES.sUSDai) {
        balances[USD_AI_ARBITRUM_ADDRESSES.sUSDai] = '88.503791';
      }
      return { txId: '0xswap1' };
    }),
    executeApprove: jest.fn(
      async ({ tokenAddress, spenderAddress, amount }) => {
        allowances[
          `${tokenAddress.toLowerCase()}:${spenderAddress.toLowerCase()}`
        ] = amount;
        return { txId: `0xapprove_${tokenAddress.slice(2, 6)}` };
      },
    ),
    executeMintUSDai: jest.fn(async ({ pyusdAmount }) => {
      // Exact 1:1 PYUSD -> USDai mint.
      balances[USD_AI_ARBITRUM_ADDRESSES.usdAi] = pyusdAmount;
      return { txId: '0xmint1' };
    }),
    executeStakeUSDai: jest.fn(async () => ({
      txId: '0xstake1',
      orderId: 'order-9001',
    })),
    waitForTxConfirmed: jest.fn(async () => undefined),
    onPersist: jest.fn((record) => {
      persisted.push(record);
    }),
    ...overrides,
  };
}

describe('USD.AI multi-step funding engine', () => {
  it('rejects a different vault before spending USDC or approving USDai', () => {
    expect(() =>
      createUSDaiFundingPlan({
        id: 'invalid-vault',
        route: 'route_c_pyusd_mint',
        accountId: ACCOUNT_ID,
        accountAddress: ACCOUNT_ADDRESS,
        networkId: ARBITRUM_NETWORK_ID,
        vault: ACCOUNT_ADDRESS,
        amount: '5',
      }),
    ).toThrow('Unsupported USD.AI vault');
  });

  it('runs Route C end-to-end with actual onchain received amounts and EARN swap source', async () => {
    const adapter = createMockAdapter();
    const plan = createUSDaiFundingPlan({
      id: 'task-c-1',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });

    const completed = await runUSDaiFundingFlow({
      initialRecord: plan,
      adapter,
    });

    expect(adapter.executeSwap).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      fromTokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdc,
      toTokenAddress: USD_AI_ARBITRUM_ADDRESSES.pyusd,
      amount: '100',
      swapSource: ESwapQuoteSource.EARN,
    });
    expect(adapter.executeApprove).toHaveBeenNthCalledWith(1, {
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      tokenAddress: USD_AI_ARBITRUM_ADDRESSES.pyusd,
      spenderAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      amount: '99.180123',
    });
    expect(adapter.executeMintUSDai).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      vault: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
      pyusdAmount: '99.180123',
      inputTokenAddress: USD_AI_ARBITRUM_ADDRESSES.pyusd,
      stakeType: 'mint',
    });
    expect(adapter.executeApprove).toHaveBeenNthCalledWith(2, {
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      tokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      spenderAddress: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
      amount: '99.180123',
    });
    expect(adapter.executeStakeUSDai).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      vault: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
      usdAiAmount: '99.180123',
      inputTokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      stakeType: 'normal',
    });
    expect(completed.steps.map((s) => s.status)).toEqual([
      'confirmed',
      'confirmed',
      'confirmed',
      'confirmed',
      'confirmed',
    ]);
    expect(completed.steps[4].orderId).toBe('order-9001');
  });

  it('skips approval transactions when existing allowances already cover required amounts', async () => {
    const adapter = createMockAdapter();
    adapter.allowances[
      `${USD_AI_ARBITRUM_ADDRESSES.pyusd}:${USD_AI_ARBITRUM_ADDRESSES.usdAi}`
    ] = '500';
    adapter.allowances[
      `${USD_AI_ARBITRUM_ADDRESSES.usdAi}:${USD_AI_ARBITRUM_ADDRESSES.sUSDai}`
    ] = '500';

    const plan = createUSDaiFundingPlan({
      id: 'task-c-2',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });

    const completed = await runUSDaiFundingFlow({
      initialRecord: plan,
      adapter,
    });

    expect(adapter.executeApprove).not.toHaveBeenCalled();
    expect(completed.steps.map((s) => s.status)).toEqual([
      'confirmed',
      'skipped',
      'confirmed',
      'skipped',
      'confirmed',
    ]);
  });

  it('supports switching to Route B (USDC -> USDai -> Stake) without PYUSD mint', async () => {
    const adapter = createMockAdapter();
    const plan = createUSDaiFundingPlan({
      id: 'task-b-1',
      route: 'route_b_direct_usdai',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });

    const completed = await runUSDaiFundingFlow({
      initialRecord: plan,
      adapter,
    });

    expect(adapter.executeMintUSDai).not.toHaveBeenCalled();
    expect(adapter.executeSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        toTokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
        swapSource: ESwapQuoteSource.EARN,
      }),
    );
    expect(adapter.executeStakeUSDai).toHaveBeenCalledWith(
      expect.objectContaining({
        usdAiAmount: '99.812345000000000001',
        stakeType: 'normal',
      }),
    );
    expect(completed.steps.map((s) => s.kind)).toEqual([
      'swap',
      'approve_usdai',
      'stake',
    ]);
  });

  it('resumes after mid-flow exit post-swap using clamped wallet PYUSD balance without re-swapping', async () => {
    const initialAdapter = createMockAdapter({
      executeMintUSDai: jest.fn(async () => {
        throw new OneKeyLocalError('User closed app before signing mint');
      }),
    });
    const plan = createUSDaiFundingPlan({
      id: 'task-resume-1',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });

    await expect(
      runUSDaiFundingFlow({ initialRecord: plan, adapter: initialAdapter }),
    ).rejects.toThrow('User closed app before signing mint');

    const saved = initialAdapter.persisted[initialAdapter.persisted.length - 1];
    const recovery = reconcileUSDaiFundingRecovery({
      persisted: saved,
      currentAccountId: ACCOUNT_ID,
      currentAccountAddress: ACCOUNT_ADDRESS,
      currentNetworkId: ARBITRUM_NETWORK_ID,
      // Wallet spent 10 PYUSD externally before returning.
      currentPyusdBalance: '89.180123',
      currentUSDaiBalance: '0',
    });

    expect(recovery).toMatchObject({
      kind: 'resume',
      nextStepKind: 'mint_usdai',
      resumeAmount: '89.180123',
    });
    if (recovery.kind !== 'resume') {
      throw new OneKeyLocalError('Expected resume recovery decision');
    }

    const resumeAdapter = createMockAdapter();
    resumeAdapter.balances[USD_AI_ARBITRUM_ADDRESSES.pyusd] = '89.180123';
    const finished = await runUSDaiFundingFlow({
      initialRecord: recovery.record,
      adapter: resumeAdapter,
      resumeAmount: recovery.resumeAmount,
    });

    expect(resumeAdapter.executeSwap).not.toHaveBeenCalled();
    expect(resumeAdapter.executeMintUSDai).toHaveBeenCalledWith(
      expect.objectContaining({ pyusdAmount: '89.180123' }),
    );
    expect(resumeAdapter.executeStakeUSDai).toHaveBeenCalledWith(
      expect.objectContaining({ usdAiAmount: '89.180123' }),
    );
    expect(finished.steps[4].status).toBe('confirmed');
  });

  it('never re-broadcasts a step whose txId is already pending after a confirmation timeout', async () => {
    const firstAdapter = createMockAdapter({
      waitForTxConfirmed: jest.fn(async ({ txId }) => {
        if (txId === '0xstake1') {
          throw new OneKeyLocalError('RPC polling timeout');
        }
      }),
    });
    const plan = createUSDaiFundingPlan({
      id: 'task-pending-1',
      route: 'direct_usdai',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '50',
    });

    await expect(
      runUSDaiFundingFlow({ initialRecord: plan, adapter: firstAdapter }),
    ).rejects.toThrow('RPC polling timeout');

    const saved = firstAdapter.persisted[firstAdapter.persisted.length - 1];
    const recovery = reconcileUSDaiFundingRecovery({
      persisted: saved,
      currentAccountId: ACCOUNT_ID,
      currentAccountAddress: ACCOUNT_ADDRESS,
      currentNetworkId: ARBITRUM_NETWORK_ID,
      currentPyusdBalance: '0',
      currentUSDaiBalance: '0',
    });
    expect(recovery).toMatchObject({
      kind: 'awaiting_confirmation',
      stepKind: 'stake',
      txId: '0xstake1',
    });

    const retryAdapter = createMockAdapter();
    const confirmed = await runUSDaiFundingFlow({
      initialRecord: saved,
      adapter: retryAdapter,
    });
    expect(retryAdapter.executeStakeUSDai).not.toHaveBeenCalled();
    expect(retryAdapter.waitForTxConfirmed).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      txId: '0xstake1',
    });
    expect(confirmed.steps[1].status).toBe('confirmed');
  });

  it('ignores recovery records from another account and aborts if account switches mid-flow', async () => {
    let isCurrent = true;
    const adapter = createMockAdapter({
      isAccountCurrent: jest.fn(() => isCurrent),
      executeSwap: jest.fn(async () => {
        adapter.balances[USD_AI_ARBITRUM_ADDRESSES.pyusd] = '99.5';
        isCurrent = false;
        return { txId: '0xswap1' };
      }),
    });
    const plan = createUSDaiFundingPlan({
      id: 'task-switch-1',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });

    await expect(
      runUSDaiFundingFlow({ initialRecord: plan, adapter }),
    ).rejects.toThrow('Active account changed');
    expect(adapter.executeApprove).not.toHaveBeenCalled();
    expect(adapter.executeMintUSDai).not.toHaveBeenCalled();

    const saved = adapter.persisted[adapter.persisted.length - 1];
    expect(
      reconcileUSDaiFundingRecovery({
        persisted: saved,
        currentAccountId: 'other-account',
        currentAccountAddress: ACCOUNT_ADDRESS,
        currentNetworkId: ARBITRUM_NETWORK_ID,
        currentPyusdBalance: '99.5',
        currentUSDaiBalance: '0',
      }),
    ).toEqual({ kind: 'none' });
  });

  it('fails closed on RPC errors and flags Arbitrum swap liquidity risk tiers', async () => {
    const brokenAdapter = createMockAdapter({
      readTokenBalance: jest.fn(async () => {
        throw new OneKeyLocalError('Arbitrum RPC unavailable');
      }),
    });
    const plan = createUSDaiFundingPlan({
      id: 'task-rpc-fail',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });

    await expect(
      runUSDaiFundingFlow({ initialRecord: plan, adapter: brokenAdapter }),
    ).rejects.toThrow('Arbitrum RPC unavailable');
    expect(brokenAdapter.executeSwap).not.toHaveBeenCalled();

    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_c_pyusd_mint',
        amountUsdc: '10000',
      }).level,
    ).toBe('ok');
    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_c_pyusd_mint',
        amountUsdc: '30000',
      }).level,
    ).toBe('caution');
    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_b_direct_usdai',
        amountUsdc: '50000',
      }).level,
    ).toBe('high_slippage');
    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_c_pyusd_mint',
        amountUsdc: '100000',
      }).level,
    ).toBe('exceeds_pool_depth');
    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'direct_usdai',
        amountUsdc: '250000',
      }).level,
    ).toBe('ok');
  });

  it('runs Route A (USDC -> sUSDai) as the default single-step swap without mint or stake handlers', async () => {
    expect(USD_AI_DEFAULT_USDC_FUNDING_ROUTE).toBe('route_a_direct_susdai');
    const balances: Record<string, string> = {
      [USD_AI_ARBITRUM_ADDRESSES.sUSDai]: '10',
    };
    const executeSwap = jest.fn(async () => {
      balances[USD_AI_ARBITRUM_ADDRESSES.sUSDai] = '98.503791';
      return { txId: '0xswap_route_a' };
    });
    const persisted: IUSDaiFundingRecord[] = [];
    const routeAAdapter: IUSDaiFundingAdapter = {
      isAccountCurrent: () => true,
      assertStakeAmount: jest.fn(async () => undefined),
      readTokenBalance: jest.fn(
        async ({ tokenAddress }) => balances[tokenAddress.toLowerCase()] ?? '0',
      ),
      executeSwap,
      readReceiptCredit: jest.fn(async () => '88.503791'),
      waitForTxConfirmed: jest.fn(async () => undefined),
      onPersist: (rec) => {
        persisted.push(rec);
      },
    };

    const plan = createUSDaiFundingPlan({
      id: 'task-a-1',
      route: USD_AI_DEFAULT_USDC_FUNDING_ROUTE,
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });
    expect(plan.steps.map((s) => s.kind)).toEqual(['swap']);

    const completed = await runUSDaiFundingFlow({
      initialRecord: plan,
      adapter: routeAAdapter,
    });
    expect(routeAAdapter.assertStakeAmount).not.toHaveBeenCalled();
    expect(executeSwap).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: ARBITRUM_NETWORK_ID,
      fromTokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdc,
      toTokenAddress: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
      amount: '100',
      swapSource: ESwapQuoteSource.EARN,
    });
    expect(completed.steps[0]).toMatchObject({
      kind: 'swap',
      status: 'confirmed',
      txId: '0xswap_route_a',
      receivedAmount: '88.503791',
    });
    expect(
      reconcileUSDaiFundingRecovery({
        persisted: completed,
        currentAccountId: ACCOUNT_ID,
        currentAccountAddress: ACCOUNT_ADDRESS,
        currentNetworkId: ARBITRUM_NETWORK_ID,
        currentPyusdBalance: '0',
        currentUSDaiBalance: '0',
      }),
    ).toEqual({ kind: 'completed', record: completed });

    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_a_direct_susdai',
        amountUsdc: '250000',
      }),
    ).toEqual({ level: 'ok', recommendedMaxSingleUsdc: '250000' });
    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_a_direct_susdai',
        amountUsdc: '300000',
      }),
    ).toEqual({ level: 'caution', recommendedMaxSingleUsdc: '250000' });
    expect(
      evaluateUSDaiSwapLiquidityRisk({
        route: 'route_a_direct_susdai',
        amountUsdc: '500000',
      }),
    ).toEqual({ level: 'high_slippage', recommendedMaxSingleUsdc: '250000' });
  });

  it.each([undefined, '0', 'NaN', '-1'])(
    'stops when the receipt cannot prove a credit (%s)',
    async (credit) => {
      const adapter = createMockAdapter({
        readReceiptCredit: async () => credit,
      });
      const plan = createUSDaiFundingPlan({
        id: 'missing',
        route: 'route_c_pyusd_mint',
        accountId: ACCOUNT_ID,
        accountAddress: ACCOUNT_ADDRESS,
        networkId: ARBITRUM_NETWORK_ID,
        amount: '100',
      });
      await expect(
        runUSDaiFundingFlow({ initialRecord: plan, adapter }),
      ).rejects.toThrow('Unverified transaction output');
      expect(adapter.executeApprove).not.toHaveBeenCalled();
      expect(adapter.executeMintUSDai).not.toHaveBeenCalled();
    },
  );

  it('never spends unrelated wallet credits when minting or staking', async () => {
    const adapter = createMockAdapter({
      readTokenBalance: async () => '9000',
      readReceiptCredit: async ({ txId }) =>
        txId === '0xswap1' ? '87.123456' : '86.123456789012345678',
    });
    const plan = createUSDaiFundingPlan({
      id: 'extra',
      route: 'route_c_pyusd_mint',
      accountId: ACCOUNT_ID,
      accountAddress: ACCOUNT_ADDRESS,
      networkId: ARBITRUM_NETWORK_ID,
      amount: '100',
    });
    await runUSDaiFundingFlow({ initialRecord: plan, adapter });
    expect(adapter.executeMintUSDai).toHaveBeenCalledWith(
      expect.objectContaining({ pyusdAmount: '87.123456' }),
    );
    expect(adapter.executeStakeUSDai).toHaveBeenCalledWith(
      expect.objectContaining({ usdAiAmount: '86.123456789012345678' }),
    );
  });
});
