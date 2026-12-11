const http = require('http');

const { FixtureStore } = require('./fixtureStore');
const { LedgerState } = require('./ledgerState');
const { handleDemoDappRoute } = require('./routes/demoDapp');
const { handleMarketRoute } = require('./routes/market');
const { handleJsonRpcPayload } = require('./routes/rpc');
const { handleSwapRoute } = require('./routes/swap');
const { handleWalletRoute } = require('./routes/wallet');

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  });
  res.end(body);
}

function createDemoMockServer({
  port = Number(process.env.ONEKEY_MOCK_PORT || 18_080),
  host = process.env.ONEKEY_MOCK_HOST || '127.0.0.1',
  quiet = false,
} = {}) {
  const fixtures = new FixtureStore();
  const ledger = new LedgerState();

  const log = (...args) => {
    if (!quiet) {
      // eslint-disable-next-line no-console
      console.log('[demo-mock]', ...args);
    }
  };

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      });
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', `http://${host}:${port}`);
    const pathname = parsedUrl.pathname;
    const query = parsedUrl.searchParams;
    const rawBody = await readRequestBody(req);
    let body = null;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }

    try {
      // Control / inspection endpoints
      if (pathname === '/__mock/state' && method === 'GET') {
        sendJson(res, 200, { ok: true, state: ledger.getStateSnapshot() });
        return;
      }
      if (pathname === '/__mock/reset' && method === 'POST') {
        ledger.reset();
        sendJson(res, 200, { ok: true, reset: true });
        return;
      }
      if (pathname === '/__mock/faucet' && method === 'POST') {
        const result = ledger.faucet(body || {});
        sendJson(res, 200, { ok: true, result });
        return;
      }

      // Built-in Demo DApp
      const dappResult = handleDemoDappRoute({ pathname, res });
      if (dappResult?.handledRaw) {
        log(`${method} ${pathname} -> demo-dapp`);
        return;
      }

      // Direct JSON-RPC redirect endpoint
      if (pathname === '/rpc' && method === 'POST') {
        const targetUrl = req.headers['x-onekey-mock-target-url'] || '';
        const rpcResp = handleJsonRpcPayload(body, ledger, { targetUrl });
        log(
          `RPC ${Array.isArray(body) ? 'batch' : body?.method} (${targetUrl || 'local'})`,
        );
        sendJson(res, 200, rpcResp);
        return;
      }

      // Domain route modules
      let result = null;
      if (pathname.startsWith('/wallet/')) {
        result = handleWalletRoute({
          method,
          pathname,
          query,
          body,
          ledger,
          fixtures,
        });
      } else if (pathname.startsWith('/swap/')) {
        result = handleSwapRoute({
          method,
          pathname,
          query,
          body,
          res,
          ledger,
          fixtures,
        });
      } else if (pathname.startsWith('/utility/')) {
        result = handleMarketRoute({ method, pathname, query, body, fixtures });
      }

      if (result?.handledRaw) {
        log(`${method} ${pathname}${parsedUrl.search} -> stream`);
        return;
      }

      if (result) {
        log(`${method} ${pathname} -> ${result.status}`);
        sendJson(res, result.status, result.body);
        return;
      }

      // Fixture fallback
      const fixtureHit = fixtures.match(
        method,
        `${pathname}${parsedUrl.search}`,
        rawBody,
      );
      if (fixtureHit) {
        log(`${method} ${pathname} -> fixture(${fixtureHit.status})`);
        if (fixtureHit.status === 204) {
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, fixtureHit.status, fixtureHit.json);
        return;
      }

      // Safe empty fallback so UI does not crash on non-critical endpoints
      if (!quiet) {
        // eslint-disable-next-line no-console
        console.warn(
          `[MOCK-FALLBACK] ${method} ${pathname}${parsedUrl.search}`,
        );
      }
      sendJson(res, 200, { code: 0, message: 'ok', data: {} });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[demo-mock] Request error:', error);
      sendJson(res, 500, {
        code: -1,
        message: error?.message || 'Mock server error',
        data: null,
      });
    }
  });

  // Optional Socket.IO server for PushProviderWebSocket (falls back cleanly if node_modules isn't installed yet)
  let io = null;
  try {
    // eslint-disable-next-line global-require
    const { Server } = require('socket.io');
    io = new Server(server, {
      cors: { origin: '*' },
      transports: ['websocket', 'polling'],
    });
    io.on('connection', (socket) => {
      log('Socket.IO connected:', socket.id);
      socket.emit('connected', { ok: true });
    });
    ledger.subscribe((eventName, payload) => {
      io?.emit(eventName, payload);
    });
  } catch {
    // socket.io optional when running standalone before yarn install
  }

  return {
    server,
    ledger,
    fixtures,
    io,
    start: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const addr = server.address();
          const actualPort =
            typeof addr === 'object' && addr ? addr.port : port;
          log(`Listening on http://${host}:${actualPort}`);
          resolve({
            host,
            port: actualPort,
            url: `http://${host}:${actualPort}`,
          });
        });
      }),
    stop: () =>
      new Promise((resolve) => {
        ledger.reset();
        if (io) {
          io.close();
        }
        server.close(() => resolve());
      }),
  };
}

if (require.main === module) {
  const instance = createDemoMockServer();
  instance.start().catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[demo-mock] Failed to start:', err);
    process.exit(1);
  });
}

module.exports = {
  createDemoMockServer,
};
