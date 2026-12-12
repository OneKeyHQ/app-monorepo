const assert = require('node:assert/strict');
const test = require('node:test');

const {
  applyEnsureStripeHostedPatch,
  assertStripeOrigin,
  evaluateResourceChecks,
  extractStripeIframeHtmlPaths,
  extractStripeScriptUrls,
  fetchStripeResource,
  hasExpectedInlineScript,
  parseArgs,
} = require('./stripe-v3');

test('extractStripeIframeHtmlPaths extracts and deduplicates critical iframe HTMLs', () => {
  const sample = [
    'a="elements-inner-payment-4a403ccb6ce52db4df181d4fb6cb6f63.html"',
    'b="controller-e918a9e9c4be729d2967e88959575925.html"',
    'c="controller-with-preconnect-a6d330085987639a6b5d3db83393fa56.html"',
    'd="elements-inner-card-7dd106d4fad55709e8a152edd3d4cb09.html"',
    'e="elements-inner-authentication-c330a64fc2f17a13909120c467c65322.html"',
    'f="three-ds-2-challenge-193f37f35ca3325417223b649331c25c.html"',
    'g="three-ds-2-fingerprint-bf5f3ef4390331e46255f2fbc7486503.html"',
    'dup="elements-inner-payment-4a403ccb6ce52db4df181d4fb6cb6f63.html"',
    'ignored="elements-inner-habanero.html"',
  ].join(';');

  assert.deepEqual(extractStripeIframeHtmlPaths(sample), [
    'controller-e918a9e9c4be729d2967e88959575925.html',
    'controller-with-preconnect-a6d330085987639a6b5d3db83393fa56.html',
    'elements-inner-authentication-c330a64fc2f17a13909120c467c65322.html',
    'elements-inner-card-7dd106d4fad55709e8a152edd3d4cb09.html',
    'elements-inner-payment-4a403ccb6ce52db4df181d4fb6cb6f63.html',
    'three-ds-2-challenge-193f37f35ca3325417223b649331c25c.html',
    'three-ds-2-fingerprint-bf5f3ef4390331e46255f2fbc7486503.html',
  ]);
});

test('extractStripeScriptUrls extracts deduplicated fingerprinted Stripe JS URLs', () => {
  const html = `
    <script defer src="https://js.stripe.com/v3/fingerprinted/js/shared-111.js"></script>
    <script defer src="https://js.stripe.com/v3/fingerprinted/js/elements-inner-payment-222.js"></script>
    <script defer src="https://js.stripe.com/v3/fingerprinted/js/shared-111.js"></script>
  `;

  assert.deepEqual(extractStripeScriptUrls(html), [
    'https://js.stripe.com/v3/fingerprinted/js/elements-inner-payment-222.js',
    'https://js.stripe.com/v3/fingerprinted/js/shared-111.js',
  ]);
});

test('applyEnsureStripeHostedPatch disables the self-hosted check and is idempotent', () => {
  const upstream =
    'foo(),{key:"_ensureStripeHosted",value:function(e){if(!e)throw this._controller.report("user_error.self_hosted"),new T.N2("err")}}';
  const patched = applyEnsureStripeHostedPatch(upstream);

  assert.equal(
    patched,
    'foo(),{key:"_ensureStripeHosted",value:function(e){if(false)throw this._controller.report("user_error.self_hosted"),new T.N2("err")}}',
  );
  assert.equal(applyEnsureStripeHostedPatch(patched), patched);
});

test('applyEnsureStripeHostedPatch throws when pattern is missing', () => {
  assert.throws(
    () => applyEnsureStripeHostedPatch('console.log("no stripe here")'),
    /Expected exactly 1 _ensureStripeHosted check/,
  );
});

test('evaluateResourceChecks flags non-200 status and stale resources', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const fresh = evaluateResourceChecks(
    [
      {
        kind: 'iframe-script',
        url: 'https://js.stripe.com/v3/fingerprinted/js/a.js',
        status: 200,
        lastModified: 'Wed, 09 Dec 2026 22:16:00 GMT',
      },
    ],
    { maxAgeDays: 35, now },
  );
  assert.equal(fresh.ok, true);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.failed.length, 0);

  const forbidden = evaluateResourceChecks(
    [
      {
        kind: 'iframe-script',
        url: 'https://js.stripe.com/v3/fingerprinted/js/retired.js',
        status: 403,
        lastModified: null,
      },
    ],
    { maxAgeDays: 35, now },
  );
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.failed.length, 1);

  const stale = evaluateResourceChecks(
    [
      {
        kind: 'iframe-script',
        url: 'https://js.stripe.com/v3/fingerprinted/js/old.js',
        status: 200,
        lastModified: 'Tue, 13 Oct 2026 21:53:36 GMT',
      },
    ],
    { maxAgeDays: 35, now },
  );
  assert.equal(stale.ok, false);
  assert.equal(stale.stale, true);
  assert.ok(stale.ageDays > 50);
});

test('evaluateResourceChecks fails when an iframe page exposes no scripts', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const lastModified = 'Wed, 09 Dec 2026 22:16:00 GMT';
  const html = (name, scriptCount) => ({
    kind: 'iframe-html',
    url: `https://js.stripe.com/v3/${name}`,
    status: 200,
    lastModified,
    scriptCount,
  });
  const script = {
    kind: 'iframe-script',
    url: 'https://js.stripe.com/v3/fingerprinted/js/a.js',
    status: 200,
    lastModified,
  };

  const healthy = evaluateResourceChecks(
    [
      html('controller-a.html', 2),
      html('elements-inner-payment-b.html', 2),
      script,
    ],
    { maxAgeDays: 35, now },
  );
  assert.equal(healthy.ok, true);
  assert.equal(healthy.missingScripts.length, 0);

  const noneExtracted = evaluateResourceChecks(
    [html('controller-a.html', 0), html('elements-inner-payment-b.html', 0)],
    { maxAgeDays: 35, now },
  );
  assert.equal(noneExtracted.ok, false);
  assert.equal(noneExtracted.missingScripts.length, 2);

  const partiallyExtracted = evaluateResourceChecks(
    [
      html('controller-a.html', 2),
      html('elements-inner-payment-b.html', 0),
      script,
    ],
    { maxAgeDays: 35, now },
  );
  assert.equal(partiallyExtracted.ok, false);
  assert.deepEqual(
    partiallyExtracted.missingScripts.map((item) => item.url),
    ['https://js.stripe.com/v3/elements-inner-payment-b.html'],
  );

  const inlineException = evaluateResourceChecks(
    [
      { ...html('elements-inner-payment-api-c.html', 0), inlineScript: true },
      script,
    ],
    { maxAgeDays: 35, now },
  );
  assert.equal(inlineException.ok, true);
});

test('hasExpectedInlineScript only exempts known inline iframes with real script', () => {
  const name =
    'elements-inner-payment-api-000e714fa751d1cb35998be8750cfc5d.html';
  assert.equal(
    hasExpectedInlineScript(name, '<html><script>!function(){}()</script>'),
    true,
  );
  assert.equal(
    hasExpectedInlineScript(name, '<html><SCRIPT>!function(){}()</SCRIPT>'),
    true,
  );
  assert.equal(hasExpectedInlineScript(name, '<html></html>'), false);
  assert.equal(hasExpectedInlineScript(name, '<script>  </script>'), false);
  assert.equal(
    hasExpectedInlineScript(
      'elements-inner-payment-4a403ccb6ce52db4df181d4fb6cb6f63.html',
      '<script>!function(){}()</script>',
    ),
    false,
  );
});

test('evaluateResourceChecks fails when age check is enabled and Last-Modified is missing', () => {
  const result = evaluateResourceChecks(
    [
      {
        kind: 'iframe-script',
        url: 'https://js.stripe.com/v3/fingerprinted/js/a.js',
        status: 200,
        lastModified: null,
      },
    ],
    { maxAgeDays: 35, now: Date.parse('2026-12-10T12:00:00Z') },
  );
  assert.equal(result.ok, false);
  assert.equal(result.missingLastModified, true);

  const disabledAge = evaluateResourceChecks(
    [
      {
        kind: 'iframe-script',
        url: 'https://js.stripe.com/v3/fingerprinted/js/a.js',
        status: 200,
        lastModified: null,
      },
    ],
    { maxAgeDays: null, now: Date.parse('2026-12-10T12:00:00Z') },
  );
  assert.equal(disabledAge.ok, true);
  assert.equal(disabledAge.missingLastModified, false);
});

test('assertStripeOrigin rejects non-HTTPS or non-Stripe redirect destinations', () => {
  assert.doesNotThrow(() => assertStripeOrigin('https://js.stripe.com/v3/'));
  assert.throws(
    () => assertStripeOrigin('http://js.stripe.com/v3/'),
    /Unexpected Stripe redirect or host/,
  );
  assert.throws(
    () => assertStripeOrigin('https://evil.example/v3/'),
    /Unexpected Stripe redirect or host/,
  );
});

test('fetchStripeResource validates redirects manually and blocks cross-origin hops', async () => {
  const sameOriginCalls = [];
  const sameOriginResult = await fetchStripeResource(
    'https://js.stripe.com/v3/',
    {
      readBody: true,
      fetchImpl: async (requestedUrl, options) => {
        sameOriginCalls.push({ requestedUrl, redirect: options.redirect });
        if (sameOriginCalls.length === 1) {
          return {
            status: 302,
            headers: new Headers({ location: '/v3/redirected.js' }),
            text: async () => '',
          };
        }
        return {
          status: 200,
          url: requestedUrl,
          headers: new Headers({
            'last-modified': 'Wed, 09 Dec 2026 22:16:00 GMT',
          }),
          text: async () => 'stripe-body',
        };
      },
    },
  );
  assert.equal(sameOriginResult.status, 200);
  assert.equal(sameOriginResult.body, 'stripe-body');
  assert.deepEqual(sameOriginCalls, [
    { requestedUrl: 'https://js.stripe.com/v3/', redirect: 'manual' },
    {
      requestedUrl: 'https://js.stripe.com/v3/redirected.js',
      redirect: 'manual',
    },
  ]);

  const crossOriginCalls = [];
  await assert.rejects(
    () =>
      fetchStripeResource('https://js.stripe.com/v3/', {
        readBody: true,
        fetchImpl: async (requestedUrl, options) => {
          crossOriginCalls.push({ requestedUrl, redirect: options.redirect });
          return {
            status: 302,
            headers: new Headers({
              location: 'https://evil.example/payload.js',
            }),
            text: async () => '',
          };
        },
      }),
    /Unexpected Stripe redirect or host/,
  );
  assert.equal(crossOriginCalls.length, 1);
});

test('parseArgs parses mode and max-age-days flags', () => {
  assert.deepEqual(parseArgs([]), { mode: 'check', maxAgeDays: 35 });
  assert.deepEqual(parseArgs(['--update', '--max-age-days', '40']), {
    mode: 'update',
    maxAgeDays: 40,
  });
  assert.deepEqual(parseArgs(['--check', '--no-age-check']), {
    mode: 'check',
    maxAgeDays: null,
  });
  assert.throws(() => parseArgs(['--unknown']), /Unknown argument/);
});
