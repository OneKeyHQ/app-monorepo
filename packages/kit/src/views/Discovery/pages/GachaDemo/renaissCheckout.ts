import BigNumber from 'bignumber.js';
import { isEqual } from 'lodash';
import { z } from 'zod';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';
import { MAX_GACHA_PACK_QUANTITY } from '@onekeyhq/shared/src/routes/discovery';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { networks, permit2, proxyUrl, renaiss } from './renaissNetwork';

import type { IRenaissNetwork } from './renaissNetwork';

const uint = z.string().regex(/^\d+$/);
const bytes32 = z.string().regex(/^0x[0-9a-f]{64}$/i);
const address = z
  .string()
  .regex(/^0x[0-9a-f]{40}$/i)
  .transform((v) => v.toLowerCase());
const types = {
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
};
const prepSchema = z.object({
  expectedBuilderCode: bytes32,
  chainId: z.number(),
  buyerWalletAddress: address,
  pack: z.object({
    id: z.string().uuid(),
    onChainPackId: bytes32,
    vendingMachineAddress: address,
    priceInUsdt: uint,
  }),
  approval: z.object({
    token: address,
    spender: address,
    requiredAmount: uint,
  }),
  permit2TypedData: z.object({
    primaryType: z.literal('PermitWitnessTransferFrom'),
    types: z.record(z.array(z.object({ name: z.string(), type: z.string() }))),
    domain: z.object({
      name: z.literal('Permit2'),
      chainId: z.number(),
      verifyingContract: address,
    }),
    message: z.object({
      permitted: z.object({ token: address, amount: uint }),
      spender: address,
      nonce: uint,
      deadline: uint,
      witness: z.object({
        packId: bytes32,
        builder: bytes32,
        numOfTokens: uint,
      }),
    }),
  }),
  unsignedPullPayload: z.object({
    packId: z.string().uuid(),
    builderCode: bytes32,
    numOfTokens: z.number().int(),
    amountPerToken: uint,
    nonce: uint,
    deadline: z.number().int().safe(),
  }),
});
const BUYBACK_AUTH_TYPES = {
  BuybackUserAuthorization: [
    { name: 'buybackIds', type: 'bytes32[]' },
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint256' },
  ],
};
const pendingOrderSchema = z.object({
  requestId: z.string().uuid().nullable(),
});
const submittedOrderSchema = z.object({
  requestId: z.string().uuid(),
});
const orderStatusSchema = z.object({
  requestId: z.string(),
  status: z.string(),
  buyerWalletAddress: address,
  error: z.object({ code: z.string() }).nullish(),
});
export type IEIP712TypedData = {
  domain: {
    name: string;
    version?: string;
    chainId: number;
    verifyingContract: string;
  };
  types: Record<string, { name: string; type: string }[]>;
  primaryType: string;
  message: object;
};

export function validatePurchase(
  data: unknown,
  network: IRenaissNetwork,
  owner: string,
  pack: IGachaDemoPack,
  quantity: number,
) {
  const cfg = networks[network];
  const prepared = prepSchema.parse(data);
  const {
    permit2TypedData: typed,
    unsignedPullPayload: p,
    approval,
    expectedBuilderCode,
  } = prepared;
  const { message, domain } = typed;
  const price = new BigNumber(pack.price).shiftedBy(18);
  const priceWei = price.toFixed();
  const total = price.times(quantity).toFixed();
  const expectedBuilder = expectedBuilderCode.toLowerCase();
  const nowSeconds = Date.now() / 1000;
  if (
    !price.isPositive() ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_GACHA_PACK_QUANTITY ||
    prepared.buyerWalletAddress !== owner.toLowerCase() ||
    prepared.chainId !== cfg.chainId ||
    domain.chainId !== cfg.chainId ||
    domain.verifyingContract !== permit2 ||
    prepared.pack.id !== pack.id ||
    prepared.pack.onChainPackId !== pack.onChainPackId ||
    prepared.pack.vendingMachineAddress !== cfg.machine ||
    prepared.pack.priceInUsdt !== priceWei ||
    approval.token !== cfg.usdt ||
    approval.spender !== permit2 ||
    approval.requiredAmount !== total ||
    !isEqual(typed.types, types) ||
    message.permitted.token !== cfg.usdt ||
    message.permitted.amount !== total ||
    message.spender !== cfg.machine ||
    message.witness.packId !== pack.onChainPackId ||
    message.witness.builder.toLowerCase() !== expectedBuilder ||
    message.witness.numOfTokens !== String(quantity) ||
    p.builderCode.toLowerCase() !== expectedBuilder ||
    p.packId !== pack.id ||
    p.numOfTokens !== quantity ||
    p.amountPerToken !== priceWei ||
    message.nonce !== p.nonce ||
    message.deadline !== String(p.deadline) ||
    p.deadline <= nowSeconds ||
    p.deadline > nowSeconds + 3600
  ) {
    throw new OneKeyLocalError(
      '开包签名与所选卡包、价格、网络或 Builder Code 不符，请刷新卡包。',
    );
  }
  return prepared;
}
const drawSchema = z
  .object({
    settlementId: bytes32,
    tokenId: uint,
    name: z.string(),
    tier: z.string(),
    frontImageUrl: z.string().url().startsWith('https://'),
    buybackBaseValueInUSD: uint,
  })
  .transform(({ buybackBaseValueInUSD, ...card }) => ({
    ...card,
    buybackBaseValueInUsd: buybackBaseValueInUSD,
  }));
export type IRenaissCard = z.infer<typeof drawSchema>;
const offerSchema = z.object({
  settlementId: bytes32,
  tokenId: uint,
  cardPackId: z.string(),
  vendingMachineAddress: address,
  buybackTiers: z.array(
    z.object({ expiresAt: z.string().datetime(), amountInUsdt: uint }),
  ),
});

const pullResultSchema = z.object({
  packId: z.string(),
  numOfTokens: z.number().int().positive(),
  result: z.object({ draws: z.array(drawSchema).nonempty() }),
});
const offersPageSchema = z.object({
  offers: z.array(offerSchema),
});
const buybackReceiptSchema = z.object({
  totalAmountInUsdt: uint,
  cardPackId: z.string(),
  settlementIds: z.tuple([z.string()]),
});

type IWallet = {
  owner: string;
  network: IRenaissNetwork;
  sign: (typed: IEIP712TypedData) => Promise<string>;
  approve: (total: string) => Promise<boolean>;
  check: () => void;
};
function orderTracker(wallet: IWallet) {
  const { owner, network, check } = wallet;
  const ownerLower = owner.toLowerCase();
  const base = proxyUrl(network);
  const localBase = base.replace(/\/v2$/, '/local/');
  async function findPending(
    kind: 'pull' | 'buyback',
    item: string,
    signal?: AbortSignal,
    quantity?: number,
  ) {
    const params = { owner, item, quantity };
    const { data: pending } = await renaiss.post<unknown>(
      `${localBase}${kind}`,
      null,
      { params, signal },
    );
    return pendingOrderSchema.parse(pending).requestId;
  }
  async function track(
    kind: 'pull' | 'buyback',
    item: string,
    body: () => Promise<object>,
    {
      quantity,
      onProcessing,
    }: { quantity?: number; onProcessing?: () => void } = {},
  ) {
    const params = { owner, item, quantity };
    const local = `${localBase}${kind}`;
    let requestId = await findPending(kind, item, undefined, quantity);
    if (!requestId) {
      const payload = await body();
      check();
      onProcessing?.();
      const response = await renaiss.post<unknown>(
        `${base}/gacha/${kind}/request`,
        payload,
        { params: { quantity } },
      );
      requestId = submittedOrderSchema.parse(response.data).requestId;
    } else {
      onProcessing?.();
    }
    const finish = async () =>
      renaiss.delete(local, { params: { ...params, requestId } });
    const end = Date.now() + 600_000;
    const doneStatus = kind === 'pull' ? 'RESOLVED' : 'COMPLETED';
    do {
      check();
      const { data } = await renaiss.get<unknown>(
        `${base}/gacha/${kind}/status`,
        { params: { requestId } },
      );
      const status = orderStatusSchema.parse(data);
      if (status.requestId !== requestId)
        throw new OneKeyLocalError('订单编号不匹配');
      if (status.buyerWalletAddress !== ownerLower)
        throw new OneKeyLocalError('订单账户不匹配');
      if (status.status === 'FAILED') {
        await finish();
        throw new OneKeyLocalError(status.error?.code ?? 'Renaiss 请求失败');
      }
      if (status.status === doneStatus) return { data, finish };
      await timerUtils.wait(1200);
    } while (Date.now() < end);
    throw new OneKeyLocalError(
      `订单仍在处理中，再次进入可继续查询 · ${requestId}`,
    );
  }
  return { findPending, track };
}

export type IRenaissPullPhase = 'authorizing' | 'processing';

export function checkout(wallet: IWallet, pack: IGachaDemoPack) {
  const { owner, network, check } = wallet;
  const base = proxyUrl(network);
  const tracker = orderTracker(wallet);
  return {
    async pull(
      quantity: number,
      onPhaseChange?: (phase: IRenaissPullPhase) => void,
    ) {
      if (!pack.id) throw new OneKeyLocalError('请刷新卡包');
      const order = await tracker.track(
        'pull',
        pack.id,
        async () => {
          const prepare = async () =>
            validatePurchase(
              (
                await renaiss.post<unknown>(`${base}/gacha/pull/prepare`, {
                  packId: pack.id,
                  quantity,
                  buyerWalletAddress: owner,
                })
              ).data,
              network,
              owner,
              pack,
              quantity,
            );
          const quote = await prepare();
          check();
          onPhaseChange?.('authorizing');
          const approved = await wallet.approve(quote.approval.requiredAmount);
          check();
          const refresh =
            approved ||
            quote.unsignedPullPayload.deadline <= Date.now() / 1000 + 30;
          const final = refresh ? await prepare() : quote;
          const { builderCode: _builder, ...payload } =
            final.unsignedPullPayload;
          check();
          return {
            ...payload,
            buyerWalletAddress: owner,
            permitSignature: await wallet.sign(final.permit2TypedData),
          };
        },
        { quantity, onProcessing: () => onPhaseChange?.('processing') },
      );
      const result = pullResultSchema.parse(order.data);
      if (result.packId !== pack.id)
        throw new OneKeyLocalError('开包结果与所选卡包不符，请查看开包记录。');
      if (result.numOfTokens !== quantity)
        throw new OneKeyLocalError('订单数量与本次选择不符，请查看开包记录。');
      if (result.result.draws.length !== result.numOfTokens)
        throw new OneKeyLocalError('开包结果未齐，请重试');
      return { cards: result.result.draws, finish: order.finish };
    },
    ...buyback(wallet, pack.id, tracker),
  };
}

export function buyback(
  wallet: IWallet,
  packId: string | undefined,
  tracker = orderTracker(wallet),
) {
  const { owner, network, check } = wallet;
  const base = proxyUrl(network);
  const cfg = networks[network];
  const { findPending, track } = tracker;
  async function findOffer(
    tokenId: string,
    settlementId?: string,
    signal?: AbortSignal,
  ) {
    check();
    for (let offset = 0; offset <= 10_000; offset += 100) {
      const { data } = await renaiss.get<unknown>(
        `${base}/gacha/buyback/offers`,
        { signal, params: { buyerWalletAddress: owner, limit: 100, offset } },
      );
      check();
      const { offers } = offersPageSchema.parse(data);
      const offer = offers.find(
        (o) =>
          (!settlementId || o.settlementId === settlementId) &&
          o.cardPackId === packId &&
          o.tokenId === tokenId &&
          o.vendingMachineAddress === cfg.machine,
      );
      if (offer) {
        const now = Date.now();
        const tier = offer.buybackTiers.find(
          (t) => Date.parse(t.expiresAt) >= now,
        );
        if (!tier || !new BigNumber(tier.amountInUsdt).isPositive()) break;
        return { ...tier, settlementId: offer.settlementId, tokenId };
      }
      if (offers.length < 100) break;
    }
    return undefined;
  }
  async function currentOffer(
    card: Pick<IRenaissCard, 'tokenId' | 'settlementId'>,
  ) {
    const offer = await findOffer(card.tokenId, card.settlementId);
    if (!offer) throw new OneKeyLocalError('这张卡当前没有可用的回购报价');
    return offer.amountInUsdt;
  }
  return {
    findOffer,
    async offerForReview(
      card: Pick<IRenaissCard, 'tokenId' | 'settlementId'>,
      signal: AbortSignal,
    ) {
      if (await findPending('buyback', card.settlementId, signal))
        return 'pending' as const;
      return (await findOffer(card.tokenId, card.settlementId, signal)) ?? null;
    },
    async sell(
      card: Pick<IRenaissCard, 'tokenId' | 'settlementId'>,
      reviewed: string | undefined,
      onProcessing?: () => void,
    ) {
      const order = await track(
        'buyback',
        card.settlementId,
        async () => {
          const amount = await currentOffer(card);
          if (amount !== reviewed)
            throw new OneKeyLocalError('回购报价已变化，请重新查看。');
          const buybackAuth = {
            buybackIds: [card.settlementId],
            token: cfg.usdt,
            amount,
          };
          check();
          const userSignature = await wallet.sign({
            domain: {
              name: 'TokenVendingMachineV3',
              version: '1',
              chainId: cfg.chainId,
              verifyingContract: cfg.machine,
            },
            primaryType: 'BuybackUserAuthorization',
            types: BUYBACK_AUTH_TYPES,
            message: buybackAuth,
          });
          return {
            buyerWalletAddress: owner,
            cardPackId: packId,
            buybackAuth,
            userSignature,
          };
        },
        { onProcessing },
      );
      const receipt = buybackReceiptSchema.parse(order.data);
      if (
        receipt.cardPackId !== (packId ?? '') ||
        receipt.settlementIds[0] !== card.settlementId
      ) {
        throw new OneKeyLocalError('回购回执与所选卡片不符');
      }
      await order.finish();
      return receipt.totalAmountInUsdt;
    },
  };
}
