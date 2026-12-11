#!/usr/bin/env node

/* eslint-disable no-restricted-syntax, onekey/no-raw-error, unicorn/numeric-separators-style -- standalone maintenance script */

const fs = require('fs');
const path = require('path');

const STRIPE_V3_BASE_URL = 'https://js.stripe.com/v3/';
const STRIPE_V3_PATH = path.resolve(
  __dirname,
  '../../packages/shared/src/modules3rdParty/stripe-v3/index.js',
);
const DEFAULT_MAX_AGE_DAYS = 35;
const FETCH_TIMEOUT_MS = 20000;
const MAX_CONCURRENCY = 8;
const MAX_REDIRECTS = 3;

const CRITICAL_IFRAME_HTML_PATTERN =
  /(?:controller(?:-[a-z0-9-]+)?|elements-inner-(?:payment|card|authentication)(?:-[a-z0-9-]+)?|three-ds-2-(?:challenge|fingerprint)|standalone-3ds-(?:challenge|fingerprinting))-[a-f0-9]{32}\.html/g;
const STRIPE_SCRIPT_URL_PATTERN =
  /https:\/\/js\.stripe\.com\/v3\/fingerprinted\/js\/[^"'`\s<>]+\.js/g;
const ENSURE_STRIPE_HOSTED_PATTERN =
  /(\{key:"_ensureStripeHosted",value:function\(([A-Za-z_$][\w$]*)\)\{)if\(!\2\)(throw this\._controller\.report\("user_error\.self_hosted"\))/g;
const PATCHED_ENSURE_STRIPE_HOSTED_PATTERN =
  /\{key:"_ensureStripeHosted",value:function\([A-Za-z_$][\w$]*\)\{if\(false\)throw this\._controller\.report\("user_error\.self_hosted"\)/;

function extractStripeIframeHtmlPaths(source) {
  const matches = source.match(CRITICAL_IFRAME_HTML_PATTERN) || [];
  return [...new Set(matches)].toSorted();
}

function extractStripeScriptUrls(html) {
  const matches = html.match(STRIPE_SCRIPT_URL_PATTERN) || [];
  return [...new Set(matches)].toSorted();
}

// Iframe pages known to ship their runtime as an inline <script> instead of
// a fingerprinted file. They are exempt from the script-coverage check only
// when the inline script is actually present.
const INLINE_SCRIPT_IFRAME_PATTERN =
  /^elements-inner-payment-api-[a-f0-9]{32}\.html$/;

function hasExpectedInlineScript(relativePath, html) {
  if (!INLINE_SCRIPT_IFRAME_PATTERN.test(relativePath)) {
    return false;
  }
  const lower = html.toLowerCase();
  const start = lower.indexOf('<script>');
  if (start === -1) {
    return false;
  }
  const contentStart = start + '<script>'.length;
  const end = lower.indexOf('</script>', contentStart);
  if (end === -1) {
    return false;
  }
  return html.slice(contentStart, end).trim().length > 0;
}

function applyEnsureStripeHostedPatch(source) {
  const matches = [...source.matchAll(ENSURE_STRIPE_HOSTED_PATTERN)];
  if (matches.length === 1) {
    return source.replace(ENSURE_STRIPE_HOSTED_PATTERN, '$1if(false)$3');
  }
  if (
    matches.length === 0 &&
    PATCHED_ENSURE_STRIPE_HOSTED_PATTERN.test(source)
  ) {
    return source;
  }
  throw new Error(
    `Expected exactly 1 _ensureStripeHosted check in Stripe.js, found ${matches.length}. Inspect upstream Stripe.js before updating.`,
  );
}

function evaluateResourceChecks(
  results,
  { maxAgeDays = DEFAULT_MAX_AGE_DAYS, now = Date.now() } = {},
) {
  const failed = results.filter((item) => item.status !== 200);
  // An iframe page that loads but exposes no fingerprinted script would let
  // the check pass without verifying any JS, so treat it as a coverage gap.
  const missingScripts = results.filter(
    (item) =>
      item.kind === 'iframe-html' &&
      item.status === 200 &&
      item.scriptCount === 0 &&
      !item.inlineScript,
  );

  let oldestTimestamp = Number.POSITIVE_INFINITY;
  for (const item of results) {
    if (item.lastModified) {
      const ts = Date.parse(item.lastModified);
      if (Number.isFinite(ts) && ts < oldestTimestamp) {
        oldestTimestamp = ts;
      }
    }
  }

  const hasLastModified = Number.isFinite(oldestTimestamp);
  const oldestLastModified = hasLastModified
    ? new Date(oldestTimestamp).toISOString()
    : null;
  const ageDays = hasLastModified
    ? Number(((now - oldestTimestamp) / (1000 * 60 * 60 * 24)).toFixed(1))
    : null;
  const missingLastModified =
    maxAgeDays !== null && results.length > 0 && !hasLastModified;
  const stale = maxAgeDays !== null && ageDays !== null && ageDays > maxAgeDays;

  return {
    ok:
      failed.length === 0 &&
      missingScripts.length === 0 &&
      !missingLastModified &&
      !stale,
    failed,
    missingScripts,
    missingLastModified,
    stale,
    oldestLastModified,
    ageDays,
  };
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

function assertStripeOrigin(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid Stripe URL: ${url}`);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'js.stripe.com') {
    throw new Error(
      `Unexpected Stripe redirect or host (${parsed.origin}) for ${url}`,
    );
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

async function fetchStripeResource(
  url,
  { method = 'GET', readBody = false, fetchImpl = fetch } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let currentUrl = url;
    for (
      let redirectCount = 0;
      redirectCount <= MAX_REDIRECTS;
      redirectCount += 1
    ) {
      assertStripeOrigin(currentUrl);
      const response = await fetchImpl(currentUrl, {
        method,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!REDIRECT_STATUSES.has(response.status)) {
        if (response.url) {
          assertStripeOrigin(response.url);
        }
        const body =
          readBody && response.status === 200 ? await response.text() : '';
        return {
          status: response.status,
          lastModified: response.headers.get('last-modified'),
          body,
        };
      }

      const location = response.headers.get('location');
      if (!location) {
        throw new Error(
          `Stripe redirect (${response.status}) missing Location header for ${currentUrl}`,
        );
      }
      if (redirectCount === MAX_REDIRECTS) {
        throw new Error(
          `Exceeded maximum Stripe redirects (${MAX_REDIRECTS}) for ${url}`,
        );
      }
      currentUrl = new URL(location, currentUrl).toString();
      assertStripeOrigin(currentUrl);
    }
    throw new Error(`Unexpected redirect termination for ${url}`);
  } finally {
    clearTimeout(timer);
  }
}

async function checkStripeSource(
  source,
  { maxAgeDays = DEFAULT_MAX_AGE_DAYS } = {},
) {
  const iframeHtmlPaths = extractStripeIframeHtmlPaths(source);
  if (iframeHtmlPaths.length === 0) {
    throw new Error(
      'No critical Stripe iframe HTML paths found in vendored Stripe.js.',
    );
  }

  const htmlResults = await runWithConcurrency(
    iframeHtmlPaths,
    MAX_CONCURRENCY,
    async (relativePath) => {
      const url = `${STRIPE_V3_BASE_URL}${relativePath}`;
      const {
        status,
        lastModified,
        body: html,
      } = await fetchStripeResource(url, { readBody: true });
      return {
        kind: 'iframe-html',
        url,
        status,
        lastModified,
        scriptUrls: status === 200 ? extractStripeScriptUrls(html) : [],
        inlineScript: hasExpectedInlineScript(relativePath, html),
      };
    },
  );

  const scriptUrls = [
    ...new Set(htmlResults.flatMap((result) => result.scriptUrls)),
  ].toSorted();

  const scriptResults = await runWithConcurrency(
    scriptUrls,
    MAX_CONCURRENCY,
    async (url) => {
      const { status, lastModified } = await fetchStripeResource(url, {
        method: 'HEAD',
      });
      return {
        kind: 'iframe-script',
        url,
        status,
        lastModified,
      };
    },
  );

  const allResults = [
    ...htmlResults.map((item) => ({
      kind: item.kind,
      url: item.url,
      status: item.status,
      lastModified: item.lastModified,
      scriptCount: item.scriptUrls.length,
      inlineScript: item.inlineScript,
    })),
    ...scriptResults,
  ];
  const evaluation = evaluateResourceChecks(allResults, { maxAgeDays });

  return {
    iframeHtmlCount: htmlResults.length,
    scriptCount: scriptResults.length,
    ...evaluation,
  };
}

function parseArgs(argv) {
  let mode = 'check';
  let maxAgeDays = DEFAULT_MAX_AGE_DAYS;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--update') {
      mode = 'update';
    } else if (arg === '--check') {
      mode = 'check';
    } else if (arg === '--no-age-check') {
      maxAgeDays = null;
    } else if (arg === '--max-age-days') {
      const next = Number(argv[i + 1]);
      if (!Number.isFinite(next) || next < 0) {
        throw new Error(`Invalid --max-age-days value: ${argv[i + 1]}`);
      }
      maxAgeDays = next;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { mode, maxAgeDays };
}

function printSummary(label, summary, maxAgeDays) {
  console.log(
    `[stripe-v3] ${label}: checked ${summary.iframeHtmlCount} iframe HTMLs and ${summary.scriptCount} fingerprinted JS scripts.`,
  );
  if (summary.oldestLastModified) {
    console.log(
      `[stripe-v3] Oldest resource Last-Modified: ${summary.oldestLastModified} (${summary.ageDays} days old${maxAgeDays !== null ? `, threshold: ${maxAgeDays} days` : ''}).`,
    );
  }
  if (summary.failed.length > 0) {
    console.error(
      `[stripe-v3] ${summary.failed.length} resource(s) failed HTTP 200 check:`,
    );
    for (const item of summary.failed) {
      console.error(`  - [${item.status}] (${item.kind}) ${item.url}`);
    }
  }
  if (summary.missingScripts.length > 0) {
    console.error(
      `[stripe-v3] ${summary.missingScripts.length} iframe page(s) returned 200 but no fingerprinted script was extracted:`,
    );
    for (const item of summary.missingScripts) {
      console.error(`  - ${item.url}`);
    }
  }
  if (summary.missingLastModified) {
    console.error(
      '[stripe-v3] No checked resource provided a valid Last-Modified header; unable to verify resource age.',
    );
  }
  if (summary.stale) {
    console.error(
      `[stripe-v3] Vendored Stripe.js is ${summary.ageDays} days old (threshold: ${maxAgeDays} days). Run "node development/scripts/stripe-v3.js --update" before Stripe retires its iframe scripts.`,
    );
  }
}

async function runCli(argv = process.argv.slice(2)) {
  const { mode, maxAgeDays } = parseArgs(argv);

  if (mode === 'update') {
    console.log(
      `[stripe-v3] Downloading latest Stripe.js from ${STRIPE_V3_BASE_URL} ...`,
    );
    const { status, body: rawSource } = await fetchStripeResource(
      STRIPE_V3_BASE_URL,
      { readBody: true },
    );
    if (status !== 200) {
      throw new Error(`Failed to fetch ${STRIPE_V3_BASE_URL}: HTTP ${status}`);
    }
    const patchedSource = applyEnsureStripeHostedPatch(rawSource);

    const summary = await checkStripeSource(patchedSource, { maxAgeDays });
    printSummary('verify-upstream', summary, maxAgeDays);
    if (!summary.ok) {
      throw new Error(
        'Upstream Stripe.js verification failed; aborting write.',
      );
    }

    fs.writeFileSync(STRIPE_V3_PATH, patchedSource, 'utf8');
    console.log(
      `[stripe-v3] Updated ${path.relative(process.cwd(), STRIPE_V3_PATH)} (${Buffer.byteLength(patchedSource, 'utf8')} bytes).`,
    );
    return;
  }

  const source = fs.readFileSync(STRIPE_V3_PATH, 'utf8');
  if (!PATCHED_ENSURE_STRIPE_HOSTED_PATTERN.test(source)) {
    throw new Error(
      'Vendored Stripe.js is missing the _ensureStripeHosted self-hosted adaptation.',
    );
  }

  const summary = await checkStripeSource(source, { maxAgeDays });
  printSummary('check', summary, maxAgeDays);
  if (!summary.ok) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runCli().catch((error) => {
    console.error(`[stripe-v3] Error: ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  DEFAULT_MAX_AGE_DAYS,
  STRIPE_V3_BASE_URL,
  STRIPE_V3_PATH,
  applyEnsureStripeHostedPatch,
  assertStripeOrigin,
  checkStripeSource,
  evaluateResourceChecks,
  extractStripeIframeHtmlPaths,
  extractStripeScriptUrls,
  fetchStripeResource,
  hasExpectedInlineScript,
  parseArgs,
};
