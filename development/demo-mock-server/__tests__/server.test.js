const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, describe, it } = require('node:test');

const { createDemoMockServer } = require('../index');

function requestJson(baseUrl, method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      url,
      {
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : undefined,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // keep text
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('demo-mock-server', () => {
  let serverInstance;
  let baseUrl;

  before(async () => {
    serverInstance = createDemoMockServer({
      port: 0,
      host: '127.0.0.1',
      quiet: true,
    });
    const info = await serverInstance.start();
    baseUrl = info.url;
  });

  after(async () => {
    await serverInstance.stop();
  });

  it('serves recorded cold fixtures and health check', async () => {
    const health = await requestJson(baseUrl, 'GET', '/wallet/v1/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.data, 'ok');

    const swapCfg = await requestJson(baseUrl, 'GET', '/swap/v1/swap-config');
    assert.equal(swapCfg.status, 200);
    assert.ok(Array.isArray(swapCfg.json.data.swapMevNetConfig));
  });

  it('seeds wallet tokens with matching map keys and BTC UTXO rawTx', async () => {
    const evmAddr = '0x1111111111111111111111111111111111111111';
    const tokenList = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/token/list',
      { networkId: 'evm--1', accountAddress: evmAddr },
    );
    assert.equal(tokenList.status, 200);
    const { tokens } = tokenList.json.data;
    assert.ok(tokens.data.length >= 3);
    for (const item of tokens.data) {
      assert.ok(tokens.map[item.$key], `Missing map entry for ${item.$key}`);
    }

    const btcAddr = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
    const btcAccount = await requestJson(
      baseUrl,
      'GET',
      `/wallet/v1/account/get-account?networkId=btc--0&accountAddress=${btcAddr}&withUTXOList=true`,
    );
    assert.equal(btcAccount.status, 200);
    assert.equal(btcAccount.json.data.utxoList.length, 1);
    const utxoTxid = btcAccount.json.data.utxoList[0].txid;

    const rawTxResp = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/network/raw-transaction/list',
      { networkId: 'btc--0', txids: [utxoTxid] },
    );
    assert.equal(rawTxResp.status, 200);
    assert.ok(rawTxResp.json.data.transactionMap[utxoTxid].rawTx.length > 20);
  });

  it('deducts balance on send-transaction and transitions history Pending -> Confirmed', async () => {
    const evmAddr = '0x2222222222222222222222222222222222222222';
    const beforeList = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/token/list',
      { networkId: 'evm--1', accountAddress: evmAddr },
    );
    const ethKey = 'evm--1_';
    const beforeBal = Number(
      beforeList.json.data.tokens.map[ethKey].balanceParsed,
    );

    const fee = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/estimate-fee',
      { networkId: 'evm--1', accountAddress: evmAddr },
    );
    assert.equal(fee.json.data.isEIP1559, true);
    assert.equal(fee.json.data.gasEIP1559.length, 3);

    const sendResp = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/send-transaction',
      {
        networkId: 'evm--1',
        accountAddress: evmAddr,
        toAddress: '0x3333333333333333333333333333333333333333',
        amount: '0.5',
      },
    );
    assert.equal(sendResp.status, 200);
    const txid = sendResp.json.data.result;
    assert.ok(txid.startsWith('0x'));

    const afterList = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/token/list',
      { networkId: 'evm--1', accountAddress: evmAddr },
    );
    const afterBal = Number(
      afterList.json.data.tokens.map[ethKey].balanceParsed,
    );
    assert.ok(afterBal < beforeBal);

    const historyPending = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/history/list',
      { networkId: 'evm--1', accountAddress: evmAddr },
    );
    assert.equal(historyPending.json.data.data[0].tx, txid);
    assert.equal(historyPending.json.data.data[0].status, '2');

    await new Promise((r) => setTimeout(r, 2200));
    const historyConfirmed = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/history/list',
      { networkId: 'evm--1', accountAddress: evmAddr },
    );
    assert.equal(historyConfirmed.json.data.data[0].status, '1');
  });

  it('streams swap quote SSE and updates dual balances on swap settlement', async () => {
    const userAddr = '0x4444444444444444444444444444444444444444';
    const usdcAddr = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';

    const sse = await requestJson(
      baseUrl,
      'GET',
      `/swap/v1/quote/events?fromNetworkId=evm--1&toNetworkId=evm--1&fromTokenAddress=&toTokenAddress=${usdcAddr}&fromTokenAmount=1`,
    );
    assert.equal(sse.status, 200);
    assert.match(sse.headers['content-type'], /text\/event-stream/);
    assert.ok(sse.text.includes('"totalQuoteCount":1'));
    assert.ok(sse.text.includes('"onekey_demo_swap"'));
    assert.ok(sse.text.includes('event: done'));

    const buildRes = await requestJson(baseUrl, 'POST', '/swap/v1/build-tx', {
      fromNetworkId: 'evm--1',
      toNetworkId: 'evm--1',
      fromTokenAddress: '',
      toTokenAddress: usdcAddr,
      fromTokenAmount: '1',
      userAddress: userAddr,
    });
    assert.equal(buildRes.status, 200);
    const { orderId } = buildRes.json.data;

    const stateRes = await requestJson(baseUrl, 'POST', '/swap/v1/state-tx', {
      orderId,
      txId: '0xswaptx01',
    });
    assert.equal(stateRes.json.data.state, 'success');

    const tokensAfter = await requestJson(
      baseUrl,
      'POST',
      '/wallet/v1/account/token/list',
      { networkId: 'evm--1', accountAddress: userAddr },
    );
    const ethAfter = Number(
      tokensAfter.json.data.tokens.map['evm--1_'].balanceParsed,
    );
    const usdcAfter = Number(
      tokensAfter.json.data.tokens.map[`evm--1_${usdcAddr}`].balanceParsed,
    );
    assert.equal(ethAfter, 1.5);
    assert.ok(usdcAfter > 7000);
  });

  it('handles market klines, JSON-RPC single/batch, demo-dapp, and reset', async () => {
    const kline = await requestJson(
      baseUrl,
      'GET',
      '/utility/v1/market/asset/kline?assetId=btc&interval=1h',
    );
    assert.equal(kline.status, 200);
    assert.ok(kline.json.data.list.length > 10);

    const rpcBatch = await requestJson(baseUrl, 'POST', '/rpc', [
      { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
    ]);
    assert.equal(rpcBatch.status, 200);
    assert.equal(rpcBatch.json[0].result, '0x1');

    const dapp = await requestJson(baseUrl, 'GET', '/demo-dapp');
    assert.equal(dapp.status, 200);
    assert.ok(dapp.text.includes('OneKey Local Demo DApp'));

    const reset = await requestJson(baseUrl, 'POST', '/__mock/reset');
    assert.equal(reset.json.reset, true);
  });
});
