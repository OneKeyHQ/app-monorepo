const {
  DEMO_TOKENS_BY_NETWORK,
  NETWORK_DEFAULTS,
  normalizeAddress,
} = require('../ledgerState');

const { handleJsonRpcPayload } = require('./rpc');

function ok(data) {
  return {
    code: 0,
    message: 'ok',
    data,
  };
}

function buildTokenKey(networkId, address) {
  return `${networkId}_${address || ''}`;
}

function buildEmptyTokenSection() {
  return {
    data: [],
    keys: '',
    map: {},
    fiatValue: '0',
    currency: 'usd',
  };
}

function formatTokenListPayload(networkId, balances, currency = 'usd') {
  const data = [];
  const map = {};
  const keys = [];
  let totalFiat = 0;

  for (const item of balances) {
    const key = buildTokenKey(networkId, item.address);
    keys.push(key);
    totalFiat += Number(item.fiatValue || 0);
    data.push({
      $key: key,
      name: item.name,
      symbol: item.symbol,
      address: item.address,
      decimals: item.decimals,
      logoURI: item.logoURI,
      isNative: Boolean(item.isNative),
      riskLevel: 1,
      coingeckoId: item.coingeckoId,
      networkId,
    });
    map[key] = {
      balance: item.balance,
      balanceParsed: item.balanceParsed,
      fiatValue: item.fiatValue,
      price: item.price,
      price24h: item.price24h ?? 0,
      currency,
    };
  }

  const tokensSection = {
    data,
    keys: keys.join(','),
    map,
    fiatValue: totalFiat.toFixed(2),
    currency,
  };

  return {
    allTokens: tokensSection,
    tokens: tokensSection,
    smallBalanceTokens: buildEmptyTokenSection(),
    riskTokens: buildEmptyTokenSection(),
    networkId,
  };
}

function formatOnChainHistoryItem(item) {
  const tokenKey = buildTokenKey(item.networkId, item.tokenAddress || '');
  const transfer = {
    type: 0,
    from: item.from,
    to: item.to,
    token: item.tokenAddress || '',
    key: tokenKey,
    amount: item.amount,
    label: item.type,
    isNative: !item.tokenAddress,
  };
  return {
    $key: `${item.networkId}_${item.tx}`,
    key: `${item.networkId}_${item.tx}`,
    networkId: item.networkId,
    tx: item.tx,
    riskLevel: 1,
    type: item.type,
    sends: item.type === 'Send' ? [transfer] : [],
    receives: item.type === 'Receive' ? [transfer] : [],
    status: item.status,
    from: item.from,
    to: item.to,
    timestamp: item.timestamp,
    nonce: item.nonce,
    gasFee: item.gasFee,
    gasFeeFiatValue: item.gasFeeFiatValue,
    functionCode: '',
    params: [],
    value: item.amount,
    label: item.type,
    confirmations: item.confirmations,
    block: item.block,
  };
}

function handleWalletRoute({
  method,
  pathname,
  query,
  body,
  ledger,
  fixtures,
}) {
  // Health & Config
  if (pathname === '/wallet/v1/health') {
    return { status: 200, body: ok('ok') };
  }

  if (pathname === '/wallet/v1/wallet/config') {
    return {
      status: 200,
      body: ok({
        defaultNetworks: [
          'evm--1',
          'btc--0',
          'sol--101',
          'evm--56',
          'evm--42161',
        ],
        enableSwap: true,
        enableMarket: true,
        enableEarn: true,
      }),
    };
  }

  if (
    pathname === '/wallet/v1/network/list' ||
    pathname === '/wallet/v1/portfolio/chains'
  ) {
    const hit = fixtures.match(
      method,
      `${pathname}${query ? `?${query}` : ''}`,
    );
    if (hit) {
      return { status: hit.status, body: hit.json };
    }
  }

  // Account details (including BTC UTXO list)
  if (pathname === '/wallet/v1/account/get-account') {
    const networkId = query.get('networkId') || body?.networkId || 'evm--1';
    const address =
      query.get('accountAddress') ||
      query.get('address') ||
      body?.accountAddress ||
      '';
    const account = ledger.ensureAccount(networkId, address);
    const balances = ledger.getTokenBalances(networkId, address);
    const native = balances.find((b) => b.isNative) || balances[0];
    return {
      status: 200,
      body: ok({
        address: address || account.address,
        balance: native?.balance || '0',
        balanceParsed: native?.balanceParsed || '0',
        totalBalance: native?.balance || '0',
        totalBalanceParsed: native?.balanceParsed || '0',
        nonce: account.nonce,
        txCount: account.nonce,
        transactionCount: account.nonce,
        netWorth: native?.fiatValue || '0',
        allUtxoList: account.utxos,
        utxoList: account.utxos,
        frozenUtxoList: [],
        validateInfo: {
          isValid: true,
          addressType: networkId === 'btc--0' ? 'P2WPKH' : 'EOA',
        },
      }),
    };
  }

  // Account token list
  if (pathname === '/wallet/v1/account/token/list') {
    const networkId = body?.networkId || query.get('networkId') || 'evm--1';
    const accountAddress = body?.accountAddress || '';
    const currency = 'usd';
    const balances = ledger.getTokenBalances(networkId, accountAddress);
    return {
      status: 200,
      body: ok(formatTokenListPayload(networkId, balances, currency)),
    };
  }

  // Token search & search-batch
  if (pathname === '/wallet/v1/account/token/search') {
    const networkId = body?.networkId || query.get('networkId') || 'evm--1';
    const keywords = String(
      body?.keywords || query.get('keywords') || '',
    ).toLowerCase();
    const contractList = Array.isArray(body?.contractList)
      ? body.contractList
      : [];
    const tokens = DEMO_TOKENS_BY_NETWORK[networkId] || [];
    const matched = tokens.filter((t) => {
      if (contractList.length > 0) {
        return contractList.some(
          (c) =>
            normalizeAddress(networkId, c) ===
            normalizeAddress(networkId, t.address),
        );
      }
      if (keywords) {
        return (
          t.symbol.toLowerCase().includes(keywords) ||
          t.name.toLowerCase().includes(keywords) ||
          t.address.toLowerCase().includes(keywords)
        );
      }
      return true;
    });
    return {
      status: 200,
      body: ok(
        matched.map((t) => ({
          info: {
            decimals: t.decimals,
            name: t.name,
            symbol: t.symbol,
            address: t.address,
            logoURI: t.logoURI,
            isNative: t.isNative,
            networkId,
            coingeckoId: t.coingeckoId,
          },
          balance: '0',
          balanceParsed: '0',
          fiatValue: '0',
          price: t.price,
          price24h: t.price24h,
        })),
      ),
    };
  }

  if (pathname === '/wallet/v1/account/token/search-batch') {
    const networkId = body?.networkId || 'evm--1';
    const queries = Array.isArray(body?.queries) ? body.queries : [];
    const contractList = Array.isArray(body?.contractList)
      ? body.contractList
      : [];
    const results = queries.map((q) => {
      const addr = q.accountAddress || '';
      const balances = ledger.getTokenBalances(networkId, addr);
      const filtered = contractList.length
        ? balances.filter((b) =>
            contractList.some(
              (c) =>
                normalizeAddress(networkId, c) ===
                normalizeAddress(networkId, b.address),
            ),
          )
        : balances;
      return {
        accountAddress: addr,
        tokens: filtered.map((b) => ({
          info: {
            decimals: b.decimals,
            name: b.name,
            symbol: b.symbol,
            address: b.address,
            logoURI: b.logoURI,
            isNative: b.isNative,
            networkId,
          },
          balance: b.balance,
          balanceParsed: b.balanceParsed,
          fiatValue: b.fiatValue,
          price: b.price,
          price24h: b.price24h,
        })),
      };
    });
    return { status: 200, body: ok(results) };
  }

  if (pathname === '/wallet/v1/account/badges') {
    return { status: 200, body: ok({}) };
  }

  // Estimate fee
  if (pathname === '/wallet/v1/account/estimate-fee') {
    const networkId = body?.networkId || 'evm--1';
    const netMeta = NETWORK_DEFAULTS[networkId] || NETWORK_DEFAULTS['evm--1'];
    const encodedTx = body?.encodedTx || {};
    const hasData = encodedTx.data && encodedTx.data !== '0x';

    if (networkId === 'btc--0') {
      return {
        status: 200,
        body: ok({
          isEIP1559: false,
          feeDecimals: 8,
          feeSymbol: 'BTC',
          nativeDecimals: 8,
          nativeSymbol: 'BTC',
          nativeTokenPrice: { price: 82_500, price24h: 1.2 },
          feeUTXO: [
            { feeRate: '8', feeValue: '1200' },
            { feeRate: '15', feeValue: '2250' },
            { feeRate: '28', feeValue: '4200' },
          ],
        }),
      };
    }

    if (networkId === 'sol--101') {
      return {
        status: 200,
        body: ok({
          isEIP1559: false,
          feeDecimals: 9,
          feeSymbol: 'SOL',
          nativeDecimals: 9,
          nativeSymbol: 'SOL',
          baseFee: '5000',
          computeUnitPrice: '1000',
          nativeTokenPrice: { price: 145, price24h: 3.1 },
          feeSol: [
            { computeUnitPrice: '500' },
            { computeUnitPrice: '1000' },
            { computeUnitPrice: '5000' },
          ],
        }),
      };
    }

    const gasLimit = hasData ? '120000' : '21000';
    return {
      status: 200,
      body: ok({
        isEIP1559: true,
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: netMeta.symbol,
        baseFee: '12',
        nativeTokenPrice: { price: netMeta.price, price24h: 1.5 },
        gasEIP1559: [
          {
            baseFeePerGas: '12',
            maxFeePerGas: '14',
            maxPriorityFeePerGas: '1',
            gasLimit,
            gasLimitForDisplay: gasLimit,
            confidence: 80,
          },
          {
            baseFeePerGas: '12',
            maxFeePerGas: '18',
            maxPriorityFeePerGas: '1.5',
            gasLimit,
            gasLimitForDisplay: gasLimit,
            confidence: 95,
          },
          {
            baseFeePerGas: '12',
            maxFeePerGas: '24',
            maxPriorityFeePerGas: '2.5',
            gasLimit,
            gasLimitForDisplay: gasLimit,
            confidence: 99,
          },
        ],
        gas: [
          { gasPrice: '14', gasLimit, gasLimitForDisplay: gasLimit },
          { gasPrice: '18', gasLimit, gasLimitForDisplay: gasLimit },
          { gasPrice: '24', gasLimit, gasLimitForDisplay: gasLimit },
        ],
      }),
    };
  }

  // Pre-send check
  if (pathname === '/wallet/v1/account/pre-send-transaction') {
    return { status: 200, body: ok({ success: true }) };
  }

  // Parse transaction
  if (pathname === '/wallet/v1/account/parse-transaction') {
    const accountAddress = body?.accountAddress || '';
    const toAddr = body?.encodedTx?.to || accountAddress;
    return {
      status: 200,
      body: ok({
        accountAddress,
        parsedTx: {
          to: {
            address: toAddr,
            name: null,
            labels: null,
            isContract: false,
            riskLevel: 0,
          },
          data: {
            name: '',
            args: [],
            textSignature: '',
            hexSignature: '',
          },
        },
        display: null,
        type: 'unknown',
        isConfirmationRequired: false,
      }),
    };
  }

  // Send transaction
  if (pathname === '/wallet/v1/account/send-transaction') {
    const networkId = body?.networkId || 'evm--1';
    const accountAddress = body?.accountAddress || '';
    const toAddress = body?.toAddress || accountAddress;
    const { txid } = ledger.recordBroadcastTx({
      networkId,
      fromAddress: accountAddress,
      toAddress,
      amountParsed: body?.amount || '0.01',
      txid: body?.txid,
    });
    return {
      status: 200,
      body: ok({ result: txid }),
    };
  }

  // History list
  if (pathname === '/wallet/v1/account/history/list') {
    const networkId = body?.networkId || 'evm--1';
    const accountAddress = body?.accountAddress || '';
    const list = ledger.getHistory(networkId, accountAddress);
    const tokens = {};
    for (const item of list) {
      const tokenKey = buildTokenKey(item.networkId, item.tokenAddress || '');
      tokens[tokenKey] = {
        info: {
          decimals: item.decimals,
          name: item.name,
          symbol: item.symbol,
          address: item.tokenAddress || '',
          logoURI: item.logoURI,
          isNative: !item.tokenAddress,
          networkId: item.networkId,
        },
        price: item.price ?? 2500,
      };
    }
    return {
      status: 200,
      body: ok({
        data: list.map(formatOnChainHistoryItem),
        tokens,
        nfts: {},
        addressMap: {},
        hasMore: false,
        next: '',
      }),
    };
  }

  if (pathname === '/wallet/v1/account/history/detail') {
    const networkId = body?.networkId || query.get('networkId') || 'evm--1';
    const accountAddress =
      body?.accountAddress || query.get('accountAddress') || '';
    const txid = body?.tx || query.get('tx') || '';
    const list = ledger.getHistory(networkId, accountAddress);
    const found = list.find((item) => item.tx === txid) || list[0];
    if (!found) {
      return { status: 200, body: ok(null) };
    }
    const tokenKey = buildTokenKey(found.networkId, found.tokenAddress || '');
    return {
      status: 200,
      body: ok({
        data: formatOnChainHistoryItem(found),
        tokens: {
          [tokenKey]: {
            info: {
              decimals: found.decimals,
              name: found.name,
              symbol: found.symbol,
              address: found.tokenAddress || '',
              logoURI: found.logoURI,
              isNative: !found.tokenAddress,
              networkId: found.networkId,
            },
            price: found.price ?? 2500,
          },
        },
        nfts: {},
        addressMap: {},
      }),
    };
  }

  if (pathname === '/wallet/v1/account/transfer-recipient') {
    return {
      status: 200,
      body: ok({
        addresses: [],
      }),
    };
  }

  // Raw BTC transactions for UTXO signing
  if (pathname === '/wallet/v1/network/raw-transaction/list') {
    const txids = Array.isArray(body?.txids) ? body.txids : [];
    const transactionMap = {};
    for (const txid of txids) {
      if (ledger.rawBtcTxs.has(txid)) {
        transactionMap[txid] = { rawTx: ledger.rawBtcTxs.get(txid) };
      }
    }
    return {
      status: 200,
      body: ok({ transactionMap }),
    };
  }

  // Wallet RPC proxy
  if (pathname === '/wallet/v1/proxy/wallet') {
    const networkId = body?.networkId || 'evm--1';
    const items = Array.isArray(body?.body) ? body.body : [];
    const data = items.map((item) => {
      if (item && item.method) {
        return handleJsonRpcPayload(item, ledger, { networkId });
      }
      return { success: true, data: {} };
    });
    return {
      status: 200,
      body: ok({ data }),
    };
  }

  return null;
}

module.exports = {
  handleWalletRoute,
  formatTokenListPayload,
};
