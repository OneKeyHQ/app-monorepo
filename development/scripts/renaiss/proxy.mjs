// Run with Node 24. Credentials are loaded outside the wallet checkout.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import { operation } from './pending.mjs';

const port = 18_473;
const environments = new Map();
for (const [name, origin] of [
  ['testnet', 'https://dev-api.renaiss.xyz'],
  ['mainnet', 'https://api.renaiss.xyz'],
]) {
  let config = {};
  try {
    config = parseEnv(
      readFileSync(
        join(homedir(), '.config', 'renaiss', `onekey-gacha-local-${name}.env`),
        'utf8',
      ),
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  environments.set(name, {
    origin,
    key: config.RENAISS_BUILDER_API_KEY,
    builder: config.RENAISS_BUILDER_CODE,
  });
}

const catalog =
  /^\/v2\/(?:gacha\/packs(?:\/[\w-]+(?:\/(?:content|pull-history))?)?|marketplace\/collectibles\/\d+)$/;
const walletReads =
  /^\/v2\/(?:users\/0x[\da-fA-F]{40}\/(?:collectibles|activities)|gacha\/(?:pull\/status|pull-history|buyback\/(?:offers|status)))$/;
const writes = /^\/v2\/gacha\/(?:pull\/(?:prepare|request)|buyback\/request)$/;
function post(env, kind, payload) {
  return fetch(`${env.origin}/v2/gacha/${kind}/request`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: {
      'content-type': 'application/json',
      'x-builder-api-key': env.key,
    },
    body: JSON.stringify(payload),
  });
}
// Older journals used one slot per pack. Resume them only for their original
// quantity; an accepted legacy record may contain only the upstream request ID.
async function orderFor(name, env, kind, owner, item, quantity) {
  const legacy = operation(name, env.builder, kind, owner, item);
  if (quantity === undefined) return legacy;
  const scoped = operation(name, env.builder, kind, owner, item, quantity);
  if (scoped.read()) return scoped;
  const previous = legacy.read();
  if (!previous) return scoped;
  let count = previous.payload?.numOfTokens;
  if (count === undefined && previous.requestId) {
    const url = new URL('/v2/gacha/pull/status', env.origin);
    url.searchParams.set('requestId', previous.requestId);
    const response = await fetch(url, {
      headers: { 'x-builder-api-key': env.key },
      signal: AbortSignal.timeout(20_000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Unable to verify previous order');
    const status = await response.json();
    if (
      status.requestId !== previous.requestId ||
      status.packId !== item ||
      status.buyerWalletAddress?.toLowerCase() !== owner.toLowerCase()
    )
      throw new Error('Previous order mismatch');
    count = status.numOfTokens;
  }
  if (!Number.isSafeInteger(count) || count < 1)
    throw new Error('Unknown order quantity');
  return count === quantity ? legacy : scoped;
}
createServer(async (req, res) => {
  const send = (status, data) => {
    res.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    });
    res.end(JSON.stringify(data));
  };
  try {
    if (
      !['127.0.0.1', 'localhost', '10.0.2.2'].some(
        (host) => req.headers.host === `${host}:${port}`,
      ) ||
      req.headers.origin ||
      req.headers['x-onekey-renaiss'] !== 'local'
    )
      return send(403, { error: 'Local native client required' });
    const url = new URL(req.url, 'http://localhost');
    const [, name, ...parts] = url.pathname.split('/');
    const env = environments.get(name);
    const path = `/${parts.join('/')}`;
    if (!env) return send(404, { error: 'Unknown environment' });
    const read = req.method === 'GET';
    const quantity = url.searchParams.has('quantity')
      ? Number(url.searchParams.get('quantity'))
      : undefined;
    const pendingRoute = /^\/local\/(pull|buyback)$/.exec(path);
    if (pendingRoute) {
      if (!env.key || !/^0x[\da-f]{64}$/i.test(env.builder ?? ''))
        return send(503, {
          error: 'Configure the API key and builder code for this network',
        });
      const kind = pendingRoute[1];
      const op = await orderFor(
        name,
        env,
        kind,
        url.searchParams.get('owner'),
        url.searchParams.get('item'),
        quantity,
      );
      if (req.method === 'DELETE')
        return send(
          op.finish(url.searchParams.get('requestId')) ? 200 : 409,
          {},
        );
      if (req.method !== 'POST') return send(405, {});
      const result = await op.submit(null, (payload) =>
        post(env, kind, payload),
      );
      return send(result.status, result.data);
    }
    const publicRead = read && catalog.test(path);
    if (
      !publicRead &&
      !(read && walletReads.test(path)) &&
      !(req.method === 'POST' && writes.test(path))
    )
      return send(404, { error: 'Unknown route' });
    if (
      !publicRead &&
      (!env.key || !/^0x[\da-f]{64}$/i.test(env.builder ?? ''))
    )
      return send(503, {
        error: 'Configure the API key and builder code for this network',
      });
    let body;
    if (!read) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16_384) return send(413, { error: 'Body too large' });
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks).toString('utf8');
    }
    if (!read && path.endsWith('/request')) {
      const kind = parts.at(-2);
      const payload = JSON.parse(body);
      if (
        quantity !== undefined &&
        (kind !== 'pull' || payload.numOfTokens !== quantity)
      )
        return send(400, { error: 'Order quantity mismatch' });
      const item =
        kind === 'pull' ? payload.packId : payload.buybackAuth?.buybackIds?.[0];
      const op = await orderFor(
        name,
        env,
        kind,
        payload.buyerWalletAddress,
        item,
        quantity,
      );
      const result = await op.submit(payload, (value) =>
        post(env, kind, value),
      );
      return send(result.status, result.data);
    }
    const upstream = await fetch(env.origin + path + url.search, {
      method: req.method,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        // Marketplace collectible details only accepts anonymous reads.
        ...(env.key &&
          !path.startsWith('/v2/marketplace/collectibles/') && {
            'x-builder-api-key': env.key,
          }),
        'content-type': 'application/json',
      },
      body,
    });
    const data = await upstream.json();
    if (path === '/v2/gacha/pull/prepare' && upstream.ok) {
      if (
        data.unsignedPullPayload?.builderCode?.toLowerCase() !==
          env.builder.toLowerCase() ||
        data.permit2TypedData?.message?.witness?.builder?.toLowerCase() !==
          env.builder.toLowerCase()
      )
        return send(409, { error: 'Builder code does not match the key' });
      data.expectedBuilderCode = env.builder;
    }
    return send(upstream.status, data);
  } catch {
    return send(502, { error: 'Renaiss unavailable' });
  }
}).listen(port, '127.0.0.1', () =>
  console.log(`Renaiss local proxy listening on 127.0.0.1:${port}`),
);
