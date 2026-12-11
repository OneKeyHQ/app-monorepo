const { randomHex, randomBase58, toBaseUnits } = require('../ledgerState');

function padHex64(val) {
  const clean = String(val).replace(/^0x/i, '');
  return `0x${clean.padStart(64, '0')}`;
}

function toHexQuantity(numOrBigInt) {
  return `0x${BigInt(numOrBigInt).toString(16)}`;
}

function encodeStringAbi(str) {
  const hex = Buffer.from(str, 'utf8').toString('hex');
  const offset =
    '0000000000000000000000000000000000000000000000000000000000000020';
  const len = (hex.length / 2).toString(16).padStart(64, '0');
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64 || 64, '0');
  return `0x${offset}${len}${padded}`;
}

function inferNetworkIdFromRpcUrl(targetUrl, fallbackNetworkId = 'evm--1') {
  if (!targetUrl) return fallbackNetworkId;
  const lower = String(targetUrl).toLowerCase();
  if (lower.includes('bsc') || lower.includes('bnb')) return 'evm--56';
  if (lower.includes('arbitrum')) return 'evm--42161';
  if (lower.includes('optimism')) return 'evm--10';
  if (lower.includes('base')) return 'evm--8453';
  if (lower.includes('polygon')) return 'evm--137';
  if (lower.includes('solana')) return 'sol--101';
  return fallbackNetworkId;
}

function handleSingleJsonRpc(rpcReq, ledger, context = {}) {
  const { id = 0, method, params = [] } = rpcReq || {};
  const networkId =
    context.networkId || inferNetworkIdFromRpcUrl(context.targetUrl, 'evm--1');

  const chainIdMap = {
    'evm--1': 1,
    'evm--56': 56,
    'evm--42161': 42_161,
    'evm--10': 10,
    'evm--8453': 8453,
    'evm--137': 137,
  };
  const chainIdNum = chainIdMap[networkId] || 1;

  const ok = (result) => ({ jsonrpc: '2.0', id, result });

  switch (method) {
    case 'eth_chainId':
      return ok(toHexQuantity(chainIdNum));
    case 'net_version':
      return ok(String(chainIdNum));
    case 'eth_blockNumber':
      return ok(toHexQuantity(ledger.blockNumber));
    case 'eth_gasPrice':
      return ok(toHexQuantity(15_000_000_000n)); // 15 Gwei
    case 'eth_maxPriorityFeePerGas':
      return ok(toHexQuantity(1_500_000_000n)); // 1.5 Gwei
    case 'eth_feeHistory':
      return ok({
        oldestBlock: toHexQuantity(ledger.blockNumber - 4),
        baseFeePerGas: [
          toHexQuantity(12_000_000_000n),
          toHexQuantity(12_500_000_000n),
          toHexQuantity(13_000_000_000n),
          toHexQuantity(12_800_000_000n),
          toHexQuantity(12_900_000_000n),
        ],
        gasUsedRatio: [0.45, 0.52, 0.48, 0.5],
        reward: [
          [toHexQuantity(1_000_000_000n), toHexQuantity(2_000_000_000n)],
          [toHexQuantity(1_000_000_000n), toHexQuantity(2_000_000_000n)],
          [toHexQuantity(1_000_000_000n), toHexQuantity(2_000_000_000n)],
          [toHexQuantity(1_000_000_000n), toHexQuantity(2_000_000_000n)],
        ],
      });
    case 'eth_getBalance': {
      const address = params[0];
      const balances = ledger.getTokenBalances(networkId, address);
      const native = balances.find((b) => b.isNative) || balances[0];
      return ok(toHexQuantity(native ? native.balance : '0'));
    }
    case 'eth_getTransactionCount': {
      const address = params[0];
      const acct = ledger.ensureAccount(networkId, address);
      return ok(toHexQuantity(acct.nonce));
    }
    case 'eth_estimateGas': {
      const txObj = params[0] || {};
      const hasData = txObj.data && txObj.data !== '0x';
      return ok(toHexQuantity(hasData ? 65_000n : 21_000n));
    }
    case 'eth_call': {
      const callObj = params[0] || {};
      const data = String(callObj.data || '').toLowerCase();
      const contract = String(callObj.to || '').toLowerCase();
      if (data.startsWith('0x70a08231') && data.length >= 74) {
        // balanceOf(address)
        const holder = `0x${data.slice(34, 74)}`;
        const balances = ledger.getTokenBalances(networkId, holder);
        const token = balances.find((b) => b.address === contract);
        return ok(padHex64(BigInt(token?.balance || '0').toString(16)));
      }
      if (data.startsWith('0xdd62ed3e')) {
        // allowance(owner, spender)
        return ok(padHex64('0'));
      }
      if (data.startsWith('0x313ce567')) {
        // decimals()
        const decimals =
          contract.includes('a0b869') || contract.includes('dac17f') ? 6 : 18;
        return ok(padHex64(decimals.toString(16)));
      }
      if (data.startsWith('0x95d89b41')) {
        return ok(encodeStringAbi('TOKEN'));
      }
      if (data.startsWith('0x06fdde03')) {
        return ok(encodeStringAbi('Demo Token'));
      }
      return ok(padHex64('0'));
    }
    case 'eth_sendRawTransaction': {
      const txid = randomHex(32);
      return ok(txid);
    }
    case 'eth_getTransactionReceipt': {
      const hash = params[0];
      return ok(
        ledger.txReceipts.get(hash) || {
          transactionHash: hash,
          blockNumber: toHexQuantity(ledger.blockNumber),
          status: '0x1',
          gasUsed: '0x5208',
        },
      );
    }
    case 'eth_getTransactionByHash': {
      const hash = params[0];
      return ok({
        hash,
        blockNumber: toHexQuantity(ledger.blockNumber),
        value: '0x0',
      });
    }

    // Solana JSON-RPC methods
    case 'getLatestBlockhash':
      return ok({
        context: { slot: 310_000_000 },
        value: {
          blockhash: randomBase58(44),
          lastValidBlockHeight: 280_000_150,
        },
      });
    case 'getBalance': {
      const address = params[0];
      const balances = ledger.getTokenBalances('sol--101', address);
      const native = balances.find((b) => b.isNative);
      return ok({
        context: { slot: 310_000_000 },
        value: Number(native?.balance || toBaseUnits('18.5', 9)),
      });
    }
    case 'getFeeForMessage':
      return ok({
        context: { slot: 310_000_000 },
        value: 5000,
      });
    case 'getMinimumBalanceForRentExemption':
      return ok(2_039_280);
    case 'getAccountInfo':
      return ok({
        context: { slot: 310_000_000 },
        value: null,
      });
    case 'getTokenAccountsByOwner':
      return ok({
        context: { slot: 310_000_000 },
        value: [],
      });
    case 'sendTransaction':
      return ok(randomBase58(64));
    case 'getSignatureStatuses': {
      const sigs = Array.isArray(params[0]) ? params[0] : [];
      return ok({
        context: { slot: 310_000_000 },
        value: sigs.map(() => ({
          slot: 310_000_000,
          confirmations: 10,
          err: null,
          confirmationStatus: 'finalized',
        })),
      });
    }
    default:
      return ok(null);
  }
}

function handleJsonRpcPayload(payload, ledger, context = {}) {
  if (Array.isArray(payload)) {
    return payload.map((item) => handleSingleJsonRpc(item, ledger, context));
  }
  return handleSingleJsonRpc(payload, ledger, context);
}

module.exports = {
  handleJsonRpcPayload,
  handleSingleJsonRpc,
};
