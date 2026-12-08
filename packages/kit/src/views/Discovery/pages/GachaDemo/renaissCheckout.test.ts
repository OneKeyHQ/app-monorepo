import { buyback, checkout, validatePurchase } from './renaissCheckout';
import { networks, permit2, renaiss } from './renaissNetwork';

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({}));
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
    const post = jest
      .spyOn(renaiss, 'post')
      .mockResolvedValueOnce({ data: { requestId: null } })
      .mockResolvedValueOnce({ data });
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
        approved ? ['pull', 'prepare', 'prepare'] : ['pull', 'prepare'],
      );
    } finally {
      jest.restoreAllMocks();
    }
  },
);
it('resumes an accepted purchase before requesting an approval or a fresh signature', async () => {
  const post = jest
    .spyOn(renaiss, 'post')
    .mockResolvedValue({ data: { requestId: id } });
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
    expect(post.mock.calls[0][2]?.params).toMatchObject({ quantity: 1 });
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
    expect(post).toHaveBeenCalledTimes(2);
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
  const offer = {
    settlementId: builder,
    tokenId: '22',
    cardPackId: id,
    vendingMachineAddress: cfg.machine,
    buybackTiers: [
      {
        amountInUsdt: total,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    ],
  };
  const post = jest
    .spyOn(renaiss, 'post')
    .mockResolvedValue({ data: { requestId: null } });
  const get = jest.spyOn(renaiss, 'get');
  try {
    const api = buyback(wallet, id);
    get.mockResolvedValueOnce({
      data: { offers: [{ ...offer, cardPackId: 'different-pack' }, offer] },
    });
    const quote = await api.findOffer('22');
    expect(quote?.amountInUsdt).toEqual(total);
    get.mockResolvedValueOnce({
      data: {
        offers: [
          {
            ...offer,
            buybackTiers: [{ ...offer.buybackTiers[0], amountInUsdt: price }],
          },
        ],
      },
    });
    await expect(api.sell(offer, total)).rejects.toThrow('回购报价已变化');
    expect(wallet.sign).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce({
      data: {
        offers: [
          {
            ...offer,
            buybackTiers: [
              {
                ...offer.buybackTiers[0],
                expiresAt: new Date(0).toISOString(),
              },
            ],
          },
        ],
      },
    });
    await expect(api.findOffer('22')).resolves.toBeUndefined();
  } finally {
    jest.restoreAllMocks();
  }
});

it('returns the confirmed USDT payout when resuming a completed buyback', async () => {
  const wallet = {
    owner: buyer,
    network: 'testnet' as const,
    check: jest.fn(),
    sign: jest.fn(),
    approve: jest.fn(),
  };
  jest.spyOn(renaiss, 'post').mockResolvedValue({ data: { requestId: id } });
  jest.spyOn(renaiss, 'get').mockResolvedValue({
    data: {
      requestId: id,
      status: 'COMPLETED',
      buyerWalletAddress: buyer,
      cardPackId: id,
      settlementIds: [builder],
      totalAmountInUsdt: total,
    },
  });
  jest.spyOn(renaiss, 'delete').mockResolvedValue({ data: {} });
  try {
    await expect(
      buyback(wallet, id).sell(
        { settlementId: builder, tokenId: '22' },
        undefined,
      ),
    ).resolves.toBe(total);
    expect(wallet.sign).not.toHaveBeenCalled();
  } finally {
    jest.restoreAllMocks();
  }
});
