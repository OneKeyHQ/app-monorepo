import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import { buyback, checkout, validatePurchase } from './renaissCheckout';
import {
  GACHA_ERROR_CODES,
  createGachaApiError,
  networks,
  permit2,
  renaiss,
} from './renaissNetwork';
import {
  buildPendingKey,
  clearActivePendingLocksForTest,
} from './renaissPendingStore';

// Required because renaissNetwork.ts imports devSettings -> jotaiStorage.
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({}));
jest.mock('@onekeyhq/shared/src/config/endpointsMap', () => ({
  getEndpointsMap: jest.fn().mockResolvedValue({
    utility: 'https://utility.onekey.test',
  }),
}));

const memoryStorage = new Map<string, string>();
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => memoryStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      memoryStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      memoryStorage.delete(key);
    }),
  },
}));

const id = '99999999-50cc-4e00-8000-000000000001';
const buyer = `0x${'1'.repeat(40)}`;
const pack = {
  id,
  onChainPackId: `0x${'a'.repeat(64)}`,
  name: 'Test pack',
  slug: 'test',
  price: '1',
};
const builder = `0x${'b'.repeat(64)}`;
const price = '1000000000000000000';
const total = '2000000000000000000';
const cfg = networks.testnet;

beforeEach(() => {
  memoryStorage.clear();
  clearActivePendingLocksForTest();
  jest.clearAllMocks();
});

function preparation() {
  const deadline = Math.floor(Date.now() / 1000) + 300;
  return {
    expectedBuilderCode: builder,
    chainId: 97,
    buyerWalletAddress: buyer,
    pack: {
      id,
      onChainPackId: pack.onChainPackId,
      priceInUsdt: price,
      vendingMachineAddress: cfg.machine,
    },
    approval: { token: cfg.usdt, spender: permit2, requiredAmount: total },
    unsignedPullPayload: {
      packId: id,
      numOfTokens: 2,
      builderCode: builder,
      amountPerToken: price,
      nonce: '3',
      deadline,
    },
    permit2TypedData: {
      domain: { name: 'Permit2', chainId: 97, verifyingContract: permit2 },
      primaryType: 'PermitWitnessTransferFrom',
      types: {
        PermitWitnessTransferFrom: [
          { name: 'permitted', type: 'TokenPermissions' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
          { name: 'witness', type: 'PermitFundWitness' },
        ],
        TokenPermissions: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint256' },
        ],
        PermitFundWitness: [
          { name: 'packId', type: 'bytes32' },
          { name: 'builder', type: 'bytes32' },
          { name: 'numOfTokens', type: 'uint256' },
        ],
      },
      message: {
        permitted: { token: cfg.usdt, amount: total },
        spender: cfg.machine,
        nonce: '3',
        deadline: String(deadline),
        witness: { packId: pack.onChainPackId, builder, numOfTokens: '2' },
      },
    },
  };
}

it('binds the wallet signature and exact approval to the reviewed purchase', () => {
  const validate = (data: ReturnType<typeof preparation>) =>
    validatePurchase(data, 'testnet', buyer, pack, 2);
  expect(validate(preparation()).approval.requiredAmount).toBe(total);
  const cases: Array<(p: ReturnType<typeof preparation>) => void> = [
    (p) => {
      p.permit2TypedData.message.witness.builder = pack.onChainPackId;
    },
    (p) => {
      p.approval.spender = cfg.machine;
    },
    (p) => {
      p.approval.requiredAmount = price;
    },
    (p) => {
      p.permit2TypedData.message.permitted.amount = price;
    },
    (p) => {
      p.permit2TypedData.domain.chainId = 56;
    },
    (p) => {
      p.permit2TypedData.types.PermitFundWitness.reverse();
    },
    (p) => {
      p.unsignedPullPayload.deadline -= 600;
    },
    (p) => {
      p.buyerWalletAddress = cfg.usdt;
    },
  ];
  for (const mutate of cases) {
    const data = preparation();
    mutate(data);
    expect(() => validate(data)).toThrow();
  }
});

it.each([
  { quantity: 1, approved: false },
  { quantity: 2, approved: true },
  { quantity: 10, approved: false },
])(
  'requests the chosen allowance and signs one exact order for $quantity pack(s)',
  async ({ quantity, approved }) => {
    const data = preparation();
    const cost = (BigInt(price) * BigInt(quantity)).toString();
    data.approval.requiredAmount = cost;
    data.unsignedPullPayload.numOfTokens = quantity;
    data.permit2TypedData.message.permitted.amount = cost;
    data.permit2TypedData.message.witness.numOfTokens = String(quantity);
    const fresh = {
      ...data,
      unsignedPullPayload: { ...data.unsignedPullPayload, nonce: '4' },
      permit2TypedData: {
        ...data.permit2TypedData,
        message: { ...data.permit2TypedData.message, nonce: '4' },
      },
    };
    const post = jest.spyOn(renaiss, 'post').mockResolvedValueOnce({ data });
    if (approved) post.mockResolvedValueOnce({ data: fresh });
    const rejected = new Error('User rejected the signature');
    const wallet = {
      owner: buyer,
      network: 'testnet' as const,
      check: jest.fn(),
      approve: jest.fn().mockResolvedValue(approved),
      sign: jest.fn().mockRejectedValue(rejected),
    };
    const onPhaseChange = jest.fn();
    try {
      await expect(
        checkout(wallet, pack).pull(quantity, onPhaseChange),
      ).rejects.toBe(rejected);
      expect(onPhaseChange.mock.calls).toEqual([['authorizing']]);
      expect(onPhaseChange.mock.invocationCallOrder[0]).toBeLessThan(
        wallet.approve.mock.invocationCallOrder[0],
      );
      expect(wallet.approve).toHaveBeenCalledWith(cost);
      expect(wallet.sign).toHaveBeenCalledTimes(1);
      expect(wallet.sign).toHaveBeenCalledWith(
        (approved ? fresh : data).permit2TypedData,
      );
      expect(post.mock.calls.map(([url]) => url.split('/').pop())).toEqual(
        approved ? ['prepare', 'prepare'] : ['prepare'],
      );
    } finally {
      jest.restoreAllMocks();
    }
  },
);

it('persists signed pull locally and replays it after network failure without re-signing', async () => {
  const data = preparation();
  data.approval.requiredAmount = price;
  data.unsignedPullPayload.numOfTokens = 1;
  data.permit2TypedData.message.permitted.amount = price;
  data.permit2TypedData.message.witness.numOfTokens = '1';

  const post = jest
    .spyOn(renaiss, 'post')
    .mockResolvedValueOnce({ data })
    .mockRejectedValueOnce(new Error('network timeout'))
    .mockResolvedValueOnce({ data: { requestId: id } });
  const get = jest.spyOn(renaiss, 'get').mockResolvedValueOnce({
    data: {
      requestId: id,
      packId: id,
      status: 'RESOLVED',
      buyerWalletAddress: buyer,
      numOfTokens: 1,
      result: {
        draws: [
          {
            tokenId: '4',
            tier: 'C',
            settlementId: builder,
            name: 'Card',
            frontImageUrl: 'https://example.org/card.jpg',
            buybackBaseValueInUSD: '120',
          },
        ],
      },
    },
  });
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    sign: jest.fn().mockResolvedValue(`0x${'55'.repeat(65)}`),
    approve: jest.fn().mockResolvedValue(false),
    check: jest.fn(),
  };

  try {
    await expect(checkout(wallet, pack).pull(1)).rejects.toThrow(
      'network timeout',
    );
    expect(wallet.sign).toHaveBeenCalledTimes(1);

    const resumed = await checkout(wallet, pack).pull(1);
    expect(resumed.cards[0].buybackBaseValueInUsd).toBe('120');
    // Replayed signed payload without re-approving or re-signing
    expect(wallet.sign).toHaveBeenCalledTimes(1);
    expect(wallet.approve).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/utility/v1/gacha/testnet/pulls/prepare',
      '/utility/v1/gacha/testnet/pulls/submit',
      '/utility/v1/gacha/testnet/pulls/submit',
    ]);
    await resumed.finish();
    expect(memoryStorage.size).toBe(0);
  } finally {
    post.mockRestore();
    get.mockRestore();
  }
});

it('resumes an accepted purchase from local storage before requesting an approval or a fresh signature', async () => {
  const key = buildPendingKey({
    network: 'testnet',
    kind: 'pull',
    owner: buyer,
    item: id,
    quantity: 1,
  });
  await appStorage.setItem(
    key,
    JSON.stringify({ kind: 'pull', requestId: id, updatedAt: Date.now() }),
  );
  const post = jest.spyOn(renaiss, 'post');
  const get = jest.spyOn(renaiss, 'get');
  const resolved = {
    requestId: id,
    packId: id,
    status: 'RESOLVED',
    buyerWalletAddress: buyer,
    numOfTokens: 1,
    result: {
      draws: [
        {
          tokenId: '4',
          tier: 'C',
          settlementId: builder,
          name: 'Card',
          frontImageUrl: 'https://example.org/card.jpg',
          buybackBaseValueInUSD: '120',
        },
      ],
    },
  };
  get.mockResolvedValue({ data: resolved });
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    sign: jest.fn(),
    approve: jest.fn(),
    check: jest.fn(),
  };
  try {
    const onPhaseChange = jest.fn();
    const result = await checkout(wallet, pack).pull(1, onPhaseChange);
    expect(onPhaseChange.mock.calls).toEqual([['processing']]);
    expect(result.cards[0].buybackBaseValueInUsd).toBe('120');
    expect(post).not.toHaveBeenCalled();

    get.mockResolvedValueOnce({
      data: {
        ...resolved,
        numOfTokens: 3,
        result: { draws: Array(3).fill(resolved.result.draws[0]) },
      },
    });
    await expect(checkout(wallet, pack).pull(1)).rejects.toThrow(
      '订单数量与本次选择不符',
    );
    expect(wallet.sign).not.toHaveBeenCalled();
    expect(wallet.approve).not.toHaveBeenCalled();
  } finally {
    jest.restoreAllMocks();
  }
});

it('only signs the reviewed collection offer while it is eligible at that price', async () => {
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    check: jest.fn(),
    sign: jest.fn(),
    approve: jest.fn(),
  };
  const future = new Date(Date.now() + 60_000).toISOString();
  const offer = {
    settlementId: builder,
    tokenId: '22',
    amountInUsdt: total,
    expiresAt: future,
  };
  const get = jest.spyOn(renaiss, 'get');
  try {
    const api = buyback(wallet, id);
    get.mockResolvedValueOnce({ data: { offer } });
    const quote = await api.findOffer('22');
    expect(quote?.amountInUsdt).toEqual(total);
    expect(get).toHaveBeenLastCalledWith(
      `/utility/v1/gacha/testnet/wallets/${encodeURIComponent(buyer)}/buyback-offer`,
      expect.objectContaining({
        params: { cardPackId: id, tokenId: '22' },
      }),
    );

    get.mockResolvedValueOnce({
      data: { offer: { ...offer, amountInUsdt: price } },
    });
    await expect(api.sell(offer, total)).rejects.toThrow('回购报价已变化');
    expect(get).toHaveBeenLastCalledWith(
      `/utility/v1/gacha/testnet/wallets/${encodeURIComponent(buyer)}/buyback-offer`,
      expect.objectContaining({
        params: {
          cardPackId: id,
          tokenId: '22',
          settlementId: builder,
          fresh: true,
        },
      }),
    );
    expect(wallet.sign).not.toHaveBeenCalled();

    get.mockResolvedValueOnce({
      data: { offer: { ...offer, expiresAt: new Date(0).toISOString() } },
    });
    await expect(api.findOffer('22')).resolves.toBeUndefined();
  } finally {
    jest.restoreAllMocks();
  }
});

it('blocks duplicate buyback retries after unknown submission outcome and clears on explicit 32400 rejection', async () => {
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    check: jest.fn(),
    sign: jest.fn().mockResolvedValue(`0x${'66'.repeat(65)}`),
    approve: jest.fn(),
  };
  const future = new Date(Date.now() + 60_000).toISOString();
  const offer = {
    settlementId: builder,
    tokenId: '22',
    amountInUsdt: total,
    expiresAt: future,
  };
  const get = jest.spyOn(renaiss, 'get').mockResolvedValue({ data: { offer } });
  const post = jest.spyOn(renaiss, 'post');
  try {
    const api = buyback(wallet, id);

    // Explicit client error (32400) clears local marker so user can retry.
    post.mockRejectedValueOnce(
      createGachaApiError(
        'Offer expired',
        GACHA_ERROR_CODES.UPSTREAM_CLIENT_ERROR,
      ),
    );
    await expect(api.sell(offer, total)).rejects.toThrow('Offer expired');
    expect(memoryStorage.size).toBe(0);

    // Deterministic 32503 (NOT_CONFIGURED) also clears local marker.
    post.mockRejectedValueOnce(
      createGachaApiError('Not configured', GACHA_ERROR_CODES.NOT_CONFIGURED),
    );
    await expect(api.sell(offer, total)).rejects.toThrow('Not configured');
    expect(memoryStorage.size).toBe(0);

    // Network loss leaves submitted:true marker and blocks auto-retry.
    post.mockRejectedValueOnce(new Error('connection reset'));
    await expect(api.sell(offer, total)).rejects.toThrow('connection reset');
    expect(memoryStorage.size).toBe(1);

    await expect(
      api.offerForReview(offer, new AbortController().signal),
    ).resolves.toBe('unknown');
    await expect(api.isUnknownBuyback(builder)).resolves.toBe(true);
    await expect(api.sell(offer, total)).rejects.toThrow('回购提交结果未知');
    expect(post).toHaveBeenCalledTimes(3);

    // Explicit clearUnknown escape hatch unblocks after user verifies wallet activity.
    await expect(api.clearUnknown(builder)).resolves.toBe(true);
    await expect(api.isUnknownBuyback(builder)).resolves.toBe(false);
    expect(memoryStorage.size).toBe(0);
  } finally {
    get.mockRestore();
    post.mockRestore();
  }
});

it('drops an expired persisted pull payload instead of permanently locking pack × quantity', async () => {
  const key = buildPendingKey({
    network: 'testnet',
    kind: 'pull',
    owner: buyer,
    item: id,
    quantity: 1,
  });
  await appStorage.setItem(
    key,
    JSON.stringify({
      kind: 'pull',
      payload: { packId: id, numOfTokens: 1, deadline: 1000 },
      deadline: 1000,
      updatedAt: Date.now() - 7_200_000,
    }),
  );

  const data = preparation();
  data.approval.requiredAmount = price;
  data.unsignedPullPayload.numOfTokens = 1;
  data.permit2TypedData.message.permitted.amount = price;
  data.permit2TypedData.message.witness.numOfTokens = '1';

  const post = jest
    .spyOn(renaiss, 'post')
    .mockResolvedValueOnce({ data })
    .mockResolvedValueOnce({ data: { requestId: id } });
  const get = jest.spyOn(renaiss, 'get').mockResolvedValueOnce({
    data: {
      requestId: id,
      packId: id,
      status: 'RESOLVED',
      buyerWalletAddress: buyer,
      numOfTokens: 1,
      result: {
        draws: [
          {
            tokenId: '4',
            tier: 'C',
            settlementId: builder,
            name: 'Card',
            frontImageUrl: 'https://example.org/card.jpg',
            buybackBaseValueInUSD: '120',
          },
        ],
      },
    },
  });
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    sign: jest.fn().mockResolvedValue(`0x${'77'.repeat(65)}`),
    approve: jest.fn().mockResolvedValue(false),
    check: jest.fn(),
  };

  try {
    const res = await checkout(wallet, pack).pull(1);
    expect(res.cards).toHaveLength(1);
    expect(wallet.sign).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/utility/v1/gacha/testnet/pulls/prepare',
      '/utility/v1/gacha/testnet/pulls/submit',
    ]);
  } finally {
    post.mockRestore();
    get.mockRestore();
  }
});

it('returns the confirmed USDT payout when resuming a completed buyback', async () => {
  const key = buildPendingKey({
    network: 'testnet',
    kind: 'buyback',
    owner: buyer,
    item: builder,
  });
  await appStorage.setItem(
    key,
    JSON.stringify({ kind: 'buyback', requestId: id, updatedAt: Date.now() }),
  );
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    check: jest.fn(),
    sign: jest.fn(),
    approve: jest.fn(),
  };
  const get = jest.spyOn(renaiss, 'get').mockResolvedValue({
    data: {
      requestId: id,
      status: 'COMPLETED',
      buyerWalletAddress: buyer,
      cardPackId: id,
      settlementIds: [builder],
      totalAmountInUsdt: total,
    },
  });
  try {
    await expect(
      buyback(wallet, id).sell(
        { settlementId: builder, tokenId: '22' },
        undefined,
      ),
    ).resolves.toBe(total);
    expect(wallet.sign).not.toHaveBeenCalled();
    expect(memoryStorage.size).toBe(0);
  } finally {
    get.mockRestore();
  }
});

it('clears pending buyback on terminal receipt mismatch and accepts case-insensitive settlementId', async () => {
  const key = buildPendingKey({
    network: 'testnet',
    kind: 'buyback',
    owner: buyer,
    item: builder,
  });
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    check: jest.fn(),
    sign: jest.fn(),
    approve: jest.fn(),
  };

  // Case-insensitive settlementId match succeeds
  await appStorage.setItem(
    key,
    JSON.stringify({ kind: 'buyback', requestId: id, updatedAt: Date.now() }),
  );
  const get = jest
    .spyOn(renaiss, 'get')
    .mockResolvedValueOnce({
      data: {
        requestId: id,
        status: 'COMPLETED',
        buyerWalletAddress: buyer,
        cardPackId: id,
        settlementIds: [builder.toUpperCase().replace(/^0X/, '0x')],
        totalAmountInUsdt: total,
      },
    })
    .mockResolvedValueOnce({
      data: {
        requestId: id,
        status: 'COMPLETED',
        buyerWalletAddress: buyer,
        cardPackId: 'wrong-pack-id',
        settlementIds: [builder],
        totalAmountInUsdt: total,
      },
    });
  try {
    await expect(
      buyback(wallet, id).sell(
        { settlementId: builder, tokenId: '22' },
        undefined,
      ),
    ).resolves.toBe(total);
    expect(memoryStorage.size).toBe(0);

    // Receipt mismatch clears pending record instead of permanently locking the card
    await appStorage.setItem(
      key,
      JSON.stringify({ kind: 'buyback', requestId: id, updatedAt: Date.now() }),
    );
    await expect(
      buyback(wallet, id).sell(
        { settlementId: builder, tokenId: '22' },
        undefined,
      ),
    ).rejects.toThrow('回购回执与所选卡片不符');
    expect(memoryStorage.size).toBe(0);
  } finally {
    get.mockRestore();
  }
});

it('clears pending order on track requestId mismatch and auto-cleans corrupt storage records', async () => {
  const key = buildPendingKey({
    network: 'testnet',
    kind: 'buyback',
    owner: buyer,
    item: builder,
  });
  // Corrupt shape is auto-deleted rather than locking buyback forever
  await appStorage.setItem(key, JSON.stringify({ legacy: true }));
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    check: jest.fn(),
    sign: jest.fn(),
    approve: jest.fn(),
  };
  const api = buyback(wallet, id);
  await expect(api.isUnknownBuyback(builder)).resolves.toBe(false);
  expect(memoryStorage.size).toBe(0);

  // Track requestId mismatch clears pending order
  await appStorage.setItem(
    key,
    JSON.stringify({ kind: 'buyback', requestId: id, updatedAt: Date.now() }),
  );
  const get = jest.spyOn(renaiss, 'get').mockResolvedValueOnce({
    data: {
      requestId: 'other-request-id',
      status: 'PENDING',
      buyerWalletAddress: buyer,
    },
  });
  try {
    await expect(
      api.sell({ settlementId: builder, tokenId: '22' }, undefined),
    ).rejects.toThrow('订单编号不匹配');
    expect(memoryStorage.size).toBe(0);
  } finally {
    get.mockRestore();
  }
});
