const fs = require('fs');
const path = require('path');

const DEFAULT_FIXTURE_PATH = path.resolve(
  __dirname,
  '../perf-ci/fixtures/web-cold-api.json',
);

function cloneJson(value) {
  if (value === undefined || value === null) {
    return value;
  }
  return JSON.parse(JSON.stringify(value));
}

/**
 * Parse a fixture entry key from `web-cold-api.json`.
 * Keys look like:
 *   "GET earn.onekeycn.com/earn/v1/banner/list"
 *   "GET swap.onekeycn.com/swap/v1/token/detail?contractAddress=&currency=usd"
 *   "POST utility.onekeycn.com/utility/v1/stocks/batch {\"stockIds\":[\"NVDA\"]}"
 *   "POST utility.onekeycn.com/utility/v2/market/token/list/batch sha256:58616cb05deb2890"
 */
function parseFixtureKey(rawKey) {
  const spaceIdx = rawKey.indexOf(' ');
  const method = (
    spaceIdx > 0 ? rawKey.slice(0, spaceIdx) : 'GET'
  ).toUpperCase();
  const rest = spaceIdx > 0 ? rawKey.slice(spaceIdx + 1) : rawKey;

  let urlPart = rest;
  let bodyPart = '';
  const bodySpaceIdx = rest.indexOf(' ');
  if (bodySpaceIdx > 0) {
    urlPart = rest.slice(0, bodySpaceIdx);
    bodyPart = rest.slice(bodySpaceIdx + 1).trim();
  }

  const slashIdx = urlPart.indexOf('/');
  const host = slashIdx >= 0 ? urlPart.slice(0, slashIdx) : '';
  const pathAndQuery = slashIdx >= 0 ? urlPart.slice(slashIdx) : '/';

  let pathname = pathAndQuery;
  let search = '';
  const qIdx = pathAndQuery.indexOf('?');
  if (qIdx >= 0) {
    pathname = pathAndQuery.slice(0, qIdx);
    search = pathAndQuery.slice(qIdx);
  }

  return {
    method,
    host,
    pathname,
    search,
    pathAndQuery,
    bodyPart,
  };
}

class FixtureStore {
  constructor(fixturePath = DEFAULT_FIXTURE_PATH) {
    this.fixturePath = fixturePath;
    this.exactMap = new Map();
    this.pathMap = new Map();
    this.byPathWithBody = new Map();
    this.load();
  }

  load() {
    if (!fs.existsSync(this.fixturePath)) {
      return;
    }
    const raw = JSON.parse(fs.readFileSync(this.fixturePath, 'utf8'));
    const entries = Array.isArray(raw.entries) ? raw.entries : [];

    for (const entry of entries) {
      if (entry && entry.key) {
        const parsed = parseFixtureKey(entry.key);
        // Skip external third-party hosts like api.hyperliquid.xyz unless explicitly matched
        const record = {
          key: entry.key,
          status: entry.status ?? 200,
          contentType: entry.contentType || 'application/json',
          json: entry.json,
          parsed,
        };

        const exactKey = `${parsed.method} ${parsed.pathAndQuery}`;
        if (!this.exactMap.has(exactKey)) {
          this.exactMap.set(exactKey, record);
        }

        const pathKey = `${parsed.method} ${parsed.pathname}`;
        if (!this.pathMap.has(pathKey)) {
          this.pathMap.set(pathKey, record);
        }

        if (parsed.bodyPart) {
          if (!this.byPathWithBody.has(pathKey)) {
            this.byPathWithBody.set(pathKey, []);
          }
          this.byPathWithBody.get(pathKey).push(record);
        }
      }
    }
  }

  match(method, urlStr, rawBody = '') {
    const upperMethod = String(method || 'GET').toUpperCase();
    const parsedUrl = new URL(urlStr, 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;
    const search = parsedUrl.search || '';
    const pathAndQuery = `${pathname}${search}`;

    if (rawBody && upperMethod === 'POST') {
      const pathKey = `${upperMethod} ${pathname}`;
      const bodyRecords = this.byPathWithBody.get(pathKey);
      if (bodyRecords && bodyRecords.length > 0) {
        const compactBody = rawBody.trim();
        const directBodyHit = bodyRecords.find(
          (r) => r.parsed.bodyPart === compactBody,
        );
        if (directBodyHit) {
          return {
            status: directBodyHit.status,
            json: cloneJson(directBodyHit.json),
          };
        }
      }
    }

    const exactHit = this.exactMap.get(`${upperMethod} ${pathAndQuery}`);
    if (exactHit) {
      return {
        status: exactHit.status,
        json: cloneJson(exactHit.json),
      };
    }

    const pathHit = this.pathMap.get(`${upperMethod} ${pathname}`);
    if (pathHit) {
      return {
        status: pathHit.status,
        json: cloneJson(pathHit.json),
      };
    }

    return null;
  }
}

module.exports = {
  FixtureStore,
  cloneJson,
};
