const crypto = require('crypto');

const DEMO_TOKENS_BY_NETWORK = {
  'evm--1': [
    {
      address: '',
      name: 'Ethereum',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
      price: 2500,
      price24h: 2.35,
      defaultBalanceParsed: '2.5',
      logoURI: 'https://uni.onekey-asset.com/static/chain/eth.png',
      coingeckoId: 'ethereum',
    },
    {
      address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      name: 'USD Coin',
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
      price: 1,
      price24h: 0.01,
      defaultBalanceParsed: '5000',
      logoURI:
        'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48-1744000000000.png',
      coingeckoId: 'usd-coin',
    },
    {
      address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      name: 'Tether USD',
      symbol: 'USDT',
      decimals: 6,
      isNative: false,
      price: 1,
      price24h: 0.0,
      defaultBalanceParsed: '2500',
      logoURI:
        'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xdac17f958d2ee523a2206206994597c13d831ec7-1744000000000.png',
      coingeckoId: 'tether',
    },
    {
      address: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
      name: 'Wrapped BTC',
      symbol: 'WBTC',
      decimals: 8,
      isNative: false,
      price: 82_500,
      price24h: 1.18,
      defaultBalanceParsed: '0.15',
      logoURI:
        'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0x2260fac5e5542a773aa44fbcfedf7c193bc2c599-1744000000000.png',
      coingeckoId: 'wrapped-bitcoin',
    },
  ],
  'evm--56': [
    {
      address: '',
      name: 'BNB',
      symbol: 'BNB',
      decimals: 18,
      isNative: true,
      price: 610,
      price24h: 1.45,
      defaultBalanceParsed: '3.2',
      logoURI: 'https://uni.onekey-asset.com/static/chain/bsc.png',
      coingeckoId: 'binancecoin',
    },
    {
      address: '0x55d398326f99059ff775485246999027b3197955',
      name: 'Tether USD (BSC)',
      symbol: 'USDT',
      decimals: 18,
      isNative: false,
      price: 1,
      price24h: 0.0,
      defaultBalanceParsed: '1500',
      logoURI:
        'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xdac17f958d2ee523a2206206994597c13d831ec7-1744000000000.png',
      coingeckoId: 'tether',
    },
  ],
  'evm--42161': [
    {
      address: '',
      name: 'Ethereum',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
      price: 2500,
      price24h: 2.35,
      defaultBalanceParsed: '0.8',
      logoURI: 'https://uni.onekey-asset.com/static/chain/arbitrum.png',
      coingeckoId: 'ethereum',
    },
    {
      address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
      name: 'USD Coin',
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
      price: 1,
      price24h: 0.01,
      defaultBalanceParsed: '1200',
      logoURI:
        'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48-1744000000000.png',
      coingeckoId: 'usd-coin',
    },
  ],
  'btc--0': [
    {
      address: '',
      name: 'Bitcoin',
      symbol: 'BTC',
      decimals: 8,
      isNative: true,
      price: 82_500,
      price24h: 1.22,
      defaultBalanceParsed: '0.125',
      logoURI: 'https://uni.onekey-asset.com/static/chain/btc.png',
      coingeckoId: 'bitcoin',
    },
  ],
  'sol--101': [
    {
      address: '',
      name: 'Solana',
      symbol: 'SOL',
      decimals: 9,
      isNative: true,
      price: 145,
      price24h: 3.12,
      defaultBalanceParsed: '18.5',
      logoURI: 'https://uni.onekey-asset.com/static/chain/sol.png',
      coingeckoId: 'solana',
    },
    {
      address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      name: 'USD Coin',
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
      price: 1,
      price24h: 0.01,
      defaultBalanceParsed: '1200',
      logoURI:
        'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48-1744000000000.png',
      coingeckoId: 'usd-coin',
    },
  ],
};

const NETWORK_DEFAULTS = {
  'evm--1': { symbol: 'ETH', name: 'Ethereum', decimals: 18, price: 2500 },
  'evm--56': { symbol: 'BNB', name: 'BNB Chain', decimals: 18, price: 610 },
  'evm--42161': { symbol: 'ETH', name: 'Arbitrum', decimals: 18, price: 2500 },
  'evm--10': { symbol: 'ETH', name: 'Optimism', decimals: 18, price: 2500 },
  'evm--8453': { symbol: 'ETH', name: 'Base', decimals: 18, price: 2500 },
  'evm--137': { symbol: 'POL', name: 'Polygon', decimals: 18, price: 0.45 },
  'btc--0': { symbol: 'BTC', name: 'Bitcoin', decimals: 8, price: 82_500 },
  'sol--101': { symbol: 'SOL', name: 'Solana', decimals: 9, price: 145 },
};

function normalizeAddress(networkId, address) {
  if (!address) return '';
  if (String(networkId).startsWith('evm--')) {
    return String(address).toLowerCase();
  }
  return String(address);
}

function toBaseUnits(parsedAmount, decimals) {
  const str = String(parsedAmount ?? '0').trim() || '0';
  const negative = str.startsWith('-');
  const abs = negative ? str.slice(1) : str;
  const [intPartRaw, fracPartRaw = ''] = abs.split('.');
  const intPart = intPartRaw.replace(/\D/g, '') || '0';
  const fracPart = fracPartRaw.replace(/\D/g, '');
  const padded = (fracPart + '0'.repeat(decimals)).slice(0, decimals);
  const raw = BigInt(intPart + padded).toString();
  return negative && raw !== '0' ? `-${raw}` : raw;
}

function fromBaseUnits(baseAmount, decimals) {
  const bi = BigInt(String(baseAmount || '0'));
  if (bi === 0n) return '0';
  const negative = bi < 0n;
  const abs = negative ? -bi : bi;
  const factor = 10n ** BigInt(decimals);
  const intPart = abs / factor;
  const fracPart = abs % factor;
  if (fracPart === 0n) {
    return `${negative ? '-' : ''}${intPart.toString()}`;
  }
  const fracStr = fracPart
    .toString()
    .padStart(decimals, '0')
    .replace(/0+$/, '');
  return `${negative ? '-' : ''}${intPart.toString()}.${fracStr}`;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest();
}

function doubleSha256(buf) {
  return sha256(sha256(buf));
}

function randomHex(bytes = 32) {
  return `0x${crypto.randomBytes(bytes).toString('hex')}`;
}

function randomBase58(len = 64) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function decodeBase58Check(address) {
  try {
    let num = 0n;
    for (const ch of address) {
      const idx = BASE58_ALPHABET.indexOf(ch);
      if (idx < 0) return null;
      num = num * 58n + BigInt(idx);
    }
    const bytes = [];
    while (num > 0n) {
      bytes.unshift(Number(num & 0xffn));
      num >>= 8n;
    }
    for (const ch of address) {
      if (ch === '1') bytes.unshift(0);
      else break;
    }
    if (bytes.length < 5) return null;
    const payload = Buffer.from(bytes.slice(0, -4));
    return payload;
  } catch {
    return null;
  }
}

function decodeBech32ScriptPubKey(address) {
  try {
    const lower = address.toLowerCase();
    const sep = lower.lastIndexOf('1');
    if (sep < 1) return null;
    const dataPart = lower.slice(sep + 1);
    const words = [];
    for (let i = 0; i < dataPart.length - 6; i += 1) {
      const v = BECH32_CHARSET.indexOf(dataPart[i]);
      if (v < 0) return null;
      words.push(v);
    }
    const version = words[0];
    let acc = 0;
    let bits = 0;
    const program = [];
    for (let i = 1; i < words.length; i += 1) {
      acc = (acc << 5) | words[i];
      bits += 5;
      while (bits >= 8) {
        bits -= 8;
        program.push((acc >> bits) & 0xff);
      }
    }
    const opVersion = version === 0 ? 0x00 : 0x50 + version;
    return Buffer.from([opVersion, program.length, ...program]);
  } catch {
    return null;
  }
}

function buildBtcScriptPubKey(address) {
  if (address && (address.startsWith('bc1') || address.startsWith('tb1'))) {
    const spk = decodeBech32ScriptPubKey(address);
    if (spk) return spk;
  }
  const base58Payload = decodeBase58Check(address || '');
  if (base58Payload && base58Payload.length === 21) {
    const version = base58Payload[0];
    const hash = base58Payload.subarray(1);
    if (version === 0x05 || version === 0xc4) {
      // P2SH: OP_HASH160 <20> OP_EQUAL
      return Buffer.concat([
        Buffer.from([0xa9, 0x14]),
        hash,
        Buffer.from([0x87]),
      ]);
    }
    // P2PKH: OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG
    return Buffer.concat([
      Buffer.from([0x76, 0xa9, 0x14]),
      hash,
      Buffer.from([0x88, 0xac]),
    ]);
  }
  // Fallback valid P2WPKH scriptPubKey
  return Buffer.concat([Buffer.from([0x00, 0x14]), Buffer.alloc(20, 0x11)]);
}

/**
 * Construct a valid Bitcoin non-witness funding transaction so that
 * `Transaction.fromHex(rawTx).getId() === txid` and output 0 pays `satoshis`
 * to `address`.
 */
function buildSyntheticBtcFundingTx(address, satoshis) {
  const version = Buffer.alloc(4);
  version.writeUInt32LE(2, 0);

  const inCount = Buffer.from([0x01]);
  const prevHash = crypto
    .createHash('sha256')
    .update(String(address || 'btc'))
    .digest();
  const prevVout = Buffer.alloc(4);
  prevVout.writeUInt32LE(0, 0);
  const scriptSig = Buffer.from([0x04, 0x01, 0x00, 0x00, 0x00]);
  const scriptSigLen = Buffer.from([scriptSig.length]);
  const sequence = Buffer.from([0xff, 0xff, 0xff, 0xff]);

  const outCount = Buffer.from([0x01]);
  const valueBuf = Buffer.alloc(8);
  valueBuf.writeBigUInt64LE(BigInt(satoshis), 0);
  const scriptPubKey = buildBtcScriptPubKey(address);
  const scriptPubKeyLen = Buffer.from([scriptPubKey.length]);

  const locktime = Buffer.alloc(4);
  locktime.writeUInt32LE(0, 0);

  const rawBuf = Buffer.concat([
    version,
    inCount,
    prevHash,
    prevVout,
    scriptSigLen,
    scriptSig,
    sequence,
    outCount,
    valueBuf,
    scriptPubKeyLen,
    scriptPubKey,
    locktime,
  ]);
  const txid = Buffer.from(
    Buffer.from(doubleSha256(rawBuf)).toReversed(),
  ).toString('hex');
  return {
    txid,
    rawTx: rawBuf.toString('hex'),
    scriptPubKeyHex: scriptPubKey.toString('hex'),
  };
}

function getDemoCounterparty(networkId) {
  if (networkId === 'btc--0') {
    return 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
  }
  if (networkId === 'sol--101') {
    return '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
  }
  return '0x71c7656ec7ab88b098defb751b7401b5f6d8976f';
}

function generateTxIdForNetwork(networkId) {
  if (networkId === 'sol--101') {
    return randomBase58(64);
  }
  if (networkId === 'btc--0') {
    return crypto.randomBytes(32).toString('hex');
  }
  return randomHex(32);
}

class LedgerState {
  constructor() {
    this.accounts = new Map();
    this.historyByAccount = new Map();
    this.rawBtcTxs = new Map();
    this.txReceipts = new Map();
    this.swapOrders = new Map();
    this.blockNumber = 22_450_100;
    this.listeners = new Set();
    this.pendingTimers = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emitEvent(eventName, payload) {
    for (const listener of this.listeners) {
      try {
        listener(eventName, payload);
      } catch {
        // ignore listener errors
      }
    }
  }

  reset() {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
    this.accounts.clear();
    this.historyByAccount.clear();
    this.rawBtcTxs.clear();
    this.txReceipts.clear();
    this.swapOrders.clear();
  }

  accountKey(networkId, address) {
    return `${networkId}::${normalizeAddress(networkId, address)}`;
  }

  ensureAccount(networkId, address) {
    const normAddr = normalizeAddress(networkId, address);
    const key = this.accountKey(networkId, normAddr);
    if (this.accounts.has(key)) {
      return this.accounts.get(key);
    }

    const tokenTemplates =
      DEMO_TOKENS_BY_NETWORK[networkId] ||
      (() => {
        const net = NETWORK_DEFAULTS[networkId] || {
          symbol: 'ETH',
          name: 'Native Token',
          decimals: 18,
          price: 100,
        };
        return [
          {
            address: '',
            name: net.name,
            symbol: net.symbol,
            decimals: net.decimals,
            isNative: true,
            price: net.price,
            price24h: 1.0,
            defaultBalanceParsed: '5.0',
            logoURI: 'https://uni.onekey-asset.com/static/chain/eth.png',
            coingeckoId: 'ethereum',
          },
        ];
      })();

    const balances = new Map();
    for (const tpl of tokenTemplates) {
      const tokenAddr = normalizeAddress(networkId, tpl.address);
      balances.set(tokenAddr, {
        ...tpl,
        address: tokenAddr,
        balanceBase: toBaseUnits(tpl.defaultBalanceParsed, tpl.decimals),
      });
    }

    let utxos = [];
    if (networkId === 'btc--0' && normAddr) {
      const satoshis = 12_500_000; // 0.125 BTC
      const funded = buildSyntheticBtcFundingTx(normAddr, satoshis);
      this.rawBtcTxs.set(funded.txid, funded.rawTx);
      utxos = [
        {
          txid: funded.txid,
          vout: 0,
          value: String(satoshis),
          height: 878_100,
          confirmations: 12,
          isCoinbase: false,
          address: normAddr,
          path: "m/84'/0'/0'/0/0",
          blockTime: Math.floor(Date.now() / 1000) - 3600,
          txIndex: 1,
          globalIndex: 1,
        },
      ];
    }

    const state = {
      networkId,
      address: normAddr,
      rawAddress: address,
      nonce: 2,
      balances,
      utxos,
    };
    this.accounts.set(key, state);
    this.seedInitialHistory(state);
    return state;
  }

  seedInitialHistory(accountState) {
    const { networkId, address } = accountState;
    const key = this.accountKey(networkId, address);
    if (this.historyByAccount.has(key)) return;

    const nowSec = Math.floor(Date.now() / 1000);
    const nativeToken = accountState.balances.get('');
    const symbol = nativeToken?.symbol || 'ETH';
    const counterparty = getDemoCounterparty(networkId);

    const tx1Hash = networkId === 'sol--101' ? randomBase58(64) : randomHex(32);
    const tx2Hash = networkId === 'sol--101' ? randomBase58(64) : randomHex(32);

    const history = [
      {
        tx: tx1Hash,
        networkId,
        type: 'Receive',
        status: '1',
        from: counterparty,
        to: address,
        tokenAddress: '',
        symbol,
        name: nativeToken?.name || symbol,
        decimals: nativeToken?.decimals ?? 18,
        logoURI: nativeToken?.logoURI || '',
        price: nativeToken?.price ?? 2500,
        amount: networkId === 'btc--0' ? '0.125' : '1.5',
        gasFee: networkId === 'btc--0' ? '0.000015' : '0.00042',
        gasFeeFiatValue: '1.05',
        timestamp: nowSec - 3600,
        nonce: 1,
        block: this.blockNumber - 12,
        confirmations: 12,
      },
      {
        tx: tx2Hash,
        networkId,
        type: 'Send',
        status: '1',
        from: address,
        to: counterparty,
        tokenAddress: '',
        symbol,
        name: nativeToken?.name || symbol,
        decimals: nativeToken?.decimals ?? 18,
        logoURI: nativeToken?.logoURI || '',
        price: nativeToken?.price ?? 2500,
        amount: networkId === 'btc--0' ? '0.02' : '0.25',
        gasFee: networkId === 'btc--0' ? '0.000012' : '0.00038',
        gasFeeFiatValue: '0.95',
        timestamp: nowSec - 86_400,
        nonce: 0,
        block: this.blockNumber - 240,
        confirmations: 240,
      },
    ];
    this.historyByAccount.set(key, history);
  }

  getTokenBalances(networkId, address) {
    const account = this.ensureAccount(networkId, address);
    return Array.from(account.balances.values()).map((entry) => {
      const balanceParsed = fromBaseUnits(entry.balanceBase, entry.decimals);
      const fiatValue = (Number(balanceParsed) * (entry.price || 0)).toFixed(2);
      return {
        ...entry,
        balance: entry.balanceBase,
        balanceParsed,
        fiatValue,
      };
    });
  }

  faucet({ networkId = 'evm--1', address, tokenAddress = '', amount = '1' }) {
    const account = this.ensureAccount(networkId, address);
    const normToken = normalizeAddress(networkId, tokenAddress);
    let token = account.balances.get(normToken);
    if (!token) {
      token = {
        address: normToken,
        name: normToken ? 'Demo Token' : 'Native',
        symbol: normToken ? 'DEMO' : 'ETH',
        decimals: 18,
        isNative: !normToken,
        price: 1,
        price24h: 0,
        balanceBase: '0',
        logoURI: 'https://uni.onekey-asset.com/static/chain/eth.png',
      };
      account.balances.set(normToken, token);
    }
    const delta = BigInt(toBaseUnits(amount, token.decimals));
    token.balanceBase = (BigInt(token.balanceBase) + delta).toString();
    return {
      networkId,
      address: account.address,
      tokenAddress: normToken,
      balanceParsed: fromBaseUnits(token.balanceBase, token.decimals),
    };
  }

  adjustBalance(networkId, address, tokenAddress, deltaParsed) {
    const account = this.ensureAccount(networkId, address);
    const normToken = normalizeAddress(networkId, tokenAddress);
    const token = account.balances.get(normToken);
    if (!token) return null;
    const deltaBase = BigInt(toBaseUnits(deltaParsed, token.decimals));
    const current = BigInt(token.balanceBase);
    const next = current + deltaBase;
    token.balanceBase = (next < 0n ? 0n : next).toString();
    return token;
  }

  recordBroadcastTx({
    networkId,
    fromAddress,
    toAddress,
    tokenAddress = '',
    amountParsed = '0',
    txid,
    feeParsed = '0.00042',
    type = 'Send',
  }) {
    const finalTxid = txid || generateTxIdForNetwork(networkId);
    const account = this.ensureAccount(networkId, fromAddress);
    if (String(networkId).startsWith('evm--')) {
      account.nonce += 1;
    }

    const normToken = normalizeAddress(networkId, tokenAddress);
    const token = account.balances.get(normToken) || account.balances.get('');

    if (Number(amountParsed) > 0 && token) {
      this.adjustBalance(
        networkId,
        fromAddress,
        token.address,
        `-${amountParsed}`,
      );
      if (
        toAddress &&
        this.accounts.has(this.accountKey(networkId, toAddress))
      ) {
        this.adjustBalance(
          networkId,
          toAddress,
          token.address,
          `${amountParsed}`,
        );
      }
    }

    if (Number(feeParsed) > 0) {
      this.adjustBalance(networkId, fromAddress, '', `-${feeParsed}`);
    }

    const historyItem = {
      tx: finalTxid,
      networkId,
      type,
      status: '2', // Pending
      from: account.address,
      to: normalizeAddress(networkId, toAddress || account.address),
      tokenAddress: token?.address || '',
      symbol: token?.symbol || 'ETH',
      name: token?.name || 'Ethereum',
      decimals: token?.decimals ?? 18,
      logoURI: token?.logoURI || '',
      price: token?.price ?? 2500,
      amount: String(amountParsed || '0'),
      gasFee: String(feeParsed),
      gasFeeFiatValue: (
        Number(feeParsed) * (account.balances.get('')?.price || 2500)
      ).toFixed(2),
      timestamp: Math.floor(Date.now() / 1000),
      nonce: account.nonce - 1,
      block: this.blockNumber,
      confirmations: 0,
    };

    const acctKey = this.accountKey(networkId, fromAddress);
    const list = this.historyByAccount.get(acctKey) || [];
    list.unshift(historyItem);
    this.historyByAccount.set(acctKey, list);

    this.txReceipts.set(finalTxid, {
      status: '0x1',
      transactionHash: finalTxid,
      blockNumber: `0x${this.blockNumber.toString(16)}`,
      from: account.address,
      to: historyItem.to,
      gasUsed: '0x5208',
    });

    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      historyItem.status = '1'; // Confirmed
      historyItem.confirmations = 1;
      this.blockNumber += 1;
      this.emitEvent('tx:confirmed', {
        networkId,
        address: account.address,
        tx: finalTxid,
      });
    }, 2000);
    if (timer.unref) timer.unref();
    this.pendingTimers.add(timer);

    return {
      txid: finalTxid,
      historyItem,
    };
  }

  registerSwapOrder({
    orderId,
    txId,
    networkId,
    userAddress,
    fromTokenAddress = '',
    toTokenAddress = '',
    fromAmountParsed = '0',
    toAmountParsed = '0',
    provider = 'onekey_demo_swap',
  }) {
    const id = orderId || `mock-swap-${Date.now()}`;
    const order = {
      orderId: id,
      txId: txId || '',
      networkId,
      userAddress: normalizeAddress(networkId, userAddress),
      fromTokenAddress: normalizeAddress(networkId, fromTokenAddress),
      toTokenAddress: normalizeAddress(networkId, toTokenAddress),
      fromAmountParsed: String(fromAmountParsed),
      toAmountParsed: String(toAmountParsed),
      provider,
      state: 'pending',
      createdAt: Date.now(),
      settled: false,
    };
    this.swapOrders.set(id, order);
    if (txId) {
      this.swapOrders.set(txId, order);
    }
    return order;
  }

  settleSwapOrder({ orderId, txId }) {
    const order =
      (orderId && this.swapOrders.get(orderId)) ||
      (txId && this.swapOrders.get(txId));
    if (!order) return null;

    if (txId && !order.txId) {
      order.txId = txId;
      this.swapOrders.set(txId, order);
    }

    if (!order.settled) {
      order.settled = true;
      order.state = 'success';
      this.adjustBalance(
        order.networkId,
        order.userAddress,
        order.fromTokenAddress,
        `-${order.fromAmountParsed}`,
      );
      this.adjustBalance(
        order.networkId,
        order.userAddress,
        order.toTokenAddress,
        `${order.toAmountParsed}`,
      );
    }
    return order;
  }

  getHistory(networkId, address) {
    const account = this.ensureAccount(networkId, address);
    const key = this.accountKey(networkId, account.address);
    return this.historyByAccount.get(key) || [];
  }

  getStateSnapshot() {
    const accounts = {};
    for (const [k, acc] of this.accounts.entries()) {
      accounts[k] = {
        nonce: acc.nonce,
        balances: this.getTokenBalances(acc.networkId, acc.address).map(
          (b) => ({
            symbol: b.symbol,
            address: b.address,
            balanceParsed: b.balanceParsed,
          }),
        ),
      };
    }
    return {
      blockNumber: this.blockNumber,
      accountCount: this.accounts.size,
      accounts,
      swapOrdersCount: this.swapOrders.size,
    };
  }
}

module.exports = {
  LedgerState,
  DEMO_TOKENS_BY_NETWORK,
  NETWORK_DEFAULTS,
  normalizeAddress,
  toBaseUnits,
  fromBaseUnits,
  randomHex,
  randomBase58,
  buildSyntheticBtcFundingTx,
};
