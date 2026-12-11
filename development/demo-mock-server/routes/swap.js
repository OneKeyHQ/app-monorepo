const {
  DEMO_TOKENS_BY_NETWORK,
  normalizeAddress,
  toBaseUnits,
} = require('../ledgerState');

function ok(data) {
  return {
    code: 0,
    message: 'ok',
    data,
  };
}

function findTokenMeta(networkId, contractAddress) {
  const list =
    DEMO_TOKENS_BY_NETWORK[networkId] || DEMO_TOKENS_BY_NETWORK['evm--1'];
  const norm = normalizeAddress(networkId, contractAddress || '');
  return (
    list.find((t) => normalizeAddress(networkId, t.address) === norm) || {
      address: norm,
      name: norm ? 'Demo Token' : 'Ethereum',
      symbol: norm ? 'TOKEN' : 'ETH',
      decimals: norm ? 6 : 18,
      isNative: !norm,
      price: norm ? 1 : 2500,
      logoURI: 'https://uni.onekey-asset.com/static/chain/eth.png',
    }
  );
}

function buildSwapQuoteItem({
  eventId,
  fromNetworkId,
  toNetworkId,
  fromTokenAddress,
  toTokenAddress,
  fromTokenAmount,
}) {
  const fromToken = findTokenMeta(fromNetworkId, fromTokenAddress);
  const toToken = findTokenMeta(toNetworkId, toTokenAddress);

  const amountNum = Number(fromTokenAmount || '0');
  const fromPrice = Number(fromToken.price || 1);
  const toPrice = Number(toToken.price || 1);
  const rate = fromPrice / toPrice;
  const toAmountNum = amountNum * rate * 0.997; // 0.3% simulated fee/slippage
  const minToAmountNum = toAmountNum * 0.995;

  const toAmountStr =
    toAmountNum > 0 ? toAmountNum.toFixed(Math.min(6, toToken.decimals)) : '0';
  const minToAmountStr =
    minToAmountNum > 0
      ? minToAmountNum.toFixed(Math.min(6, toToken.decimals))
      : '0';

  const quoteId = `mock-quote-${Date.now()}`;

  return {
    quoteId,
    eventId,
    expiredTime: 60,
    protocol: 'Swap',
    info: {
      provider: 'onekey_demo_swap',
      providerName: 'OneKey Demo Aggregator',
      providerLogo: 'https://uni.onekey-asset.com/static/chain/eth.png',
    },
    fromAmount: String(fromTokenAmount || '0'),
    toAmount: toAmountStr,
    minToAmount: minToAmountStr,
    instantRate: rate.toFixed(6),
    estimatedTime: 15,
    estTime: 1,
    isBest: true,
    receivedBest: true,
    autoSuggestedSlippage: 0.5,
    slippage: 0.5,
    gasLimit: 180_000,
    approvedInfo: {
      isApproved: true,
    },
    fee: {
      protocolFees: '0',
      oneKeyFee: '0.1',
      percentageFee: 0.001,
      estimatedFeeFiatValue: '1.25',
    },
    fromTokenInfo: {
      networkId: fromNetworkId,
      contractAddress: fromToken.address,
      symbol: fromToken.symbol,
      name: fromToken.name,
      decimals: fromToken.decimals,
      logoURI: fromToken.logoURI,
      isNative: Boolean(fromToken.isNative),
      price: String(fromPrice),
    },
    toTokenInfo: {
      networkId: toNetworkId,
      contractAddress: toToken.address,
      symbol: toToken.symbol,
      name: toToken.name,
      decimals: toToken.decimals,
      logoURI: toToken.logoURI,
      isNative: Boolean(toToken.isNative),
      price: String(toPrice),
    },
    routesData: [
      {
        part: 100,
        subRoutes: [
          [
            {
              dexName: 'OneKey Demo Pool',
              percent: 100,
            },
          ],
        ],
      },
    ],
  };
}

function handleSwapRoute({
  method,
  pathname,
  query,
  body,
  res,
  ledger,
  fixtures,
}) {
  if (pathname === '/swap/v1/quote/events') {
    const fromNetworkId = query.get('fromNetworkId') || 'evm--1';
    const toNetworkId = query.get('toNetworkId') || fromNetworkId;
    const fromTokenAddress = query.get('fromTokenAddress') || '';
    const toTokenAddress = query.get('toTokenAddress') || '';
    const fromTokenAmount = query.get('fromTokenAmount') || '0.1';
    const eventId = `evt-${Date.now()}`;

    const quote = buildSwapQuoteItem({
      eventId,
      fromNetworkId,
      toNetworkId,
      fromTokenAddress,
      toTokenAddress,
      fromTokenAmount,
    });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`data: ${JSON.stringify({ totalQuoteCount: 1, eventId })}\n\n`);
    res.write(
      `data: ${JSON.stringify({ autoSuggestedSlippage: 0.5, eventId })}\n\n`,
    );
    res.write(`data: ${JSON.stringify(quote)}\n\n`);
    res.write(`event: done\ndata: {}\n\n`);
    res.end();
    return { handledRaw: true };
  }

  if (pathname === '/swap/v1/quote') {
    const fromNetworkId = query.get('fromNetworkId') || 'evm--1';
    const toNetworkId = query.get('toNetworkId') || fromNetworkId;
    const fromTokenAddress = query.get('fromTokenAddress') || '';
    const toTokenAddress = query.get('toTokenAddress') || '';
    const fromTokenAmount = query.get('fromTokenAmount') || '0.1';
    const quote = buildSwapQuoteItem({
      eventId: `evt-${Date.now()}`,
      fromNetworkId,
      toNetworkId,
      fromTokenAddress,
      toTokenAddress,
      fromTokenAmount,
    });
    return { status: 200, body: ok([quote]) };
  }

  if (pathname === '/swap/v1/popular/tokens') {
    const networkId = query.get('networkId') || 'evm--1';
    const tokens =
      DEMO_TOKENS_BY_NETWORK[networkId] || DEMO_TOKENS_BY_NETWORK['evm--1'];
    return {
      status: 200,
      body: ok(
        tokens.map((t) => ({
          networkId,
          contractAddress: t.address,
          name: t.name,
          symbol: t.symbol,
          decimals: t.decimals,
          logoURI: t.logoURI,
          isNative: Boolean(t.isNative),
          price: String(t.price),
          riskLevel: 1,
          supportProtocol: true,
        })),
      ),
    };
  }

  if (pathname === '/swap/v1/token/detail') {
    const networkId = query.get('networkId') || 'evm--1';
    const contractAddress = query.get('contractAddress') || '';
    const meta = findTokenMeta(networkId, contractAddress);
    return {
      status: 200,
      body: ok([
        {
          networkId,
          contractAddress: meta.address,
          name: meta.name,
          symbol: meta.symbol,
          decimals: meta.decimals,
          logoURI: meta.logoURI,
          riskLevel: 1,
          isNative: Boolean(meta.isNative),
          price: String(meta.price),
          supportProtocol: true,
        },
      ]),
    };
  }

  if (pathname === '/swap/v1/allowance') {
    return {
      status: 200,
      body: ok({
        isApproved: true,
        allowance: '1000000000000000000000000',
      }),
    };
  }

  if (pathname === '/swap/v1/build-tx') {
    const fromNetworkId = body?.fromNetworkId || 'evm--1';
    const toNetworkId = body?.toNetworkId || fromNetworkId;
    const fromTokenAddress = body?.fromTokenAddress || '';
    const toTokenAddress = body?.toTokenAddress || '';
    const fromTokenAmount = body?.fromTokenAmount || '0.1';
    const userAddress =
      body?.userAddress || '0x0000000000000000000000000000000000000001';
    const receivingAddress = body?.receivingAddress || userAddress;

    const quote = buildSwapQuoteItem({
      eventId: `evt-${Date.now()}`,
      fromNetworkId,
      toNetworkId,
      fromTokenAddress,
      toTokenAddress,
      fromTokenAmount,
    });
    const order = ledger.registerSwapOrder({
      networkId: fromNetworkId,
      userAddress,
      fromTokenAddress,
      toTokenAddress,
      fromAmountParsed: fromTokenAmount,
      toAmountParsed: quote.toAmount,
      provider: quote.info.provider,
    });

    const fromToken = findTokenMeta(fromNetworkId, fromTokenAddress);
    const valueHex = fromToken.isNative
      ? `0x${BigInt(toBaseUnits(fromTokenAmount, fromToken.decimals)).toString(16)}`
      : '0x0';

    return {
      status: 200,
      body: ok({
        orderId: order.orderId,
        result: quote,
        tx: {
          from: userAddress,
          to: receivingAddress,
          value: valueHex,
          data: '0x',
        },
      }),
    };
  }

  if (pathname === '/swap/v1/state-tx') {
    const settled = ledger.settleSwapOrder({
      orderId: body?.orderId,
      txId: body?.txId,
    });
    return {
      status: 200,
      body: ok({
        state: settled ? settled.state : 'success',
        txId: body?.txId || settled?.txId,
        dealReceiveAmount: settled?.toAmountParsed,
        timestamp: Date.now(),
      }),
    };
  }

  if (pathname === '/swap/v1/order-detail') {
    const txId = query.get('txId') || '';
    const settled = ledger.settleSwapOrder({ txId });
    return {
      status: 200,
      body: ok(
        settled
          ? {
              orderId: settled.orderId,
              txId: settled.txId,
              state: settled.state,
            }
          : null,
      ),
    };
  }

  if (
    pathname === '/swap/v1/check/mainland-ip' ||
    pathname === '/swap/v1/check/us-market-status'
  ) {
    return {
      status: 200,
      body: ok({ isMainlandIp: false, restricted: false }),
    };
  }

  const hit = fixtures.match(
    method,
    `${pathname}${query.toString() ? `?${query.toString()}` : ''}`,
  );
  if (hit) {
    return { status: hit.status, body: hit.json };
  }

  return null;
}

module.exports = {
  handleSwapRoute,
};
