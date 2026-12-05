const EXTENSION_REMOTE_CODE_RULES = [
  {
    regexToFind: /https:\/\/browser\.sentry-cdn\.com/g,
    replacement: '',
  },
  {
    regexToFind: /https:\/\/svelte-stripe-js\.vercel\.app/g,
    replacement: '',
  },
  {
    regexToFind: /r\.src=`\$\{n\}\/js\/telegram-login\.js`/g,
    replacement: 'r.src=``',
  },
  {
    regexToFind: /g\.src=`\$\{v\}\/js\/telegram-login\.js`/g,
    replacement: 'g.src=``',
  },
  {
    regexToFind: /https:\/\/maps\.googleapis\.com\/maps\/api\/js/g,
    replacement: '',
  },
  {
    contentMarker: 'webpackChunkStripeJSouter',
    regexToFind: /(\.p\s*=\s*)(["'])https:\/\/js\.stripe\.com\/v3\/\2/g,
    replacement: '$1$2$2',
  },
];

function rewriteExtensionRemoteCode(
  source,
  rules = EXTENSION_REMOTE_CODE_RULES,
) {
  let code = source;
  let changed = false;

  for (const rule of rules) {
    const matchesContentMarker =
      !rule.contentMarker || code.includes(rule.contentMarker);
    if (matchesContentMarker) {
      rule.regexToFind.lastIndex = 0;
      if (rule.regexToFind.test(code)) {
        rule.regexToFind.lastIndex = 0;
        code = code.replace(rule.regexToFind, rule.replacement);
        changed = true;
      }
    }
  }

  return { code, changed };
}

module.exports = {
  EXTENSION_REMOTE_CODE_RULES,
  rewriteExtensionRemoteCode,
};
