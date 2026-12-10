/* eslint-disable no-continue, no-nested-ternary, onekey/no-raw-error -- standalone build plugin */
const { rspack } = require('@rspack/core');
const acorn = require('acorn');
const oxcParser = require('oxc-parser');

const { RUNTIME_KEY, RUNTIME_ENUM } = require('./runtime.cjs');

const USE_RAW_TRANSFER =
  typeof oxcParser.rawTransferSupported === 'function' &&
  oxcParser.rawTransferSupported();

function parseScriptAst(filename, code) {
  try {
    const parsed = oxcParser.parseSync(filename, code, {
      sourceType: 'script',
      lang: 'js',
      ...(USE_RAW_TRANSFER ? { experimentalRawTransfer: true } : {}),
    });
    if (parsed.errors && parsed.errors.length > 0) {
      const firstErr = parsed.errors[0];
      throw new Error(
        `oxc-parser syntax error: ${firstErr.message || String(firstErr)}`,
      );
    }
    return {
      program: parsed.program,
      parser: USE_RAW_TRANSFER ? 'oxc-raw' : 'oxc-json',
    };
  } catch (err) {
    // Fallback to acorn for ultra-large asm.js chunks if oxc NAPI buffer/string limit is exceeded
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('napi') ||
      msg.includes('String') ||
      msg.includes('buffer') ||
      msg.includes('memory') ||
      code.length > 10 * 1024 * 1024
    ) {
      const program = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'script',
        allowHashBang: true,
      });
      return { program, parser: 'acorn-fallback' };
    }
    throw new Error(
      `LavaMoatRspackPlugin: Failed to parse asset "${filename}": ${msg}`,
      { cause: err },
    );
  }
}

const importPatternString = '(?<![.\\w$])\\bimport(\\s*(?:\\(|/[/*]))';
const htmlCommentPatternString = '(?:<!--|--!?>)';
const evalPatternString = '(?<![.\\w$]|function\\s+)\\beval(\\s*\\()';

const NEEDS_TRANSFORM = new RegExp(
  `(?:${importPatternString}|${htmlCommentPatternString}|${evalPatternString})`,
);

function isIdentChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 48 && c <= 57) ||
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    c === 95 ||
    c === 36
  );
}

function isWhitespace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function skipWsAndComments(source, start) {
  let i = start;
  const len = source.length;
  while (i < len) {
    if (isWhitespace(source[i])) {
      i += 1;
    } else if (source[i] === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        i += 1;
      }
    } else if (source[i] === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
    } else {
      break;
    }
  }
  return i;
}

function getPrevNonWsChar(source, index) {
  let i = index - 1;
  while (i >= 0 && isWhitespace(source[i])) {
    i -= 1;
  }
  return i >= 0 ? source[i] : '';
}

function getPrevWord(source, index) {
  let i = index - 1;
  while (i >= 0 && isWhitespace(source[i])) {
    i -= 1;
  }
  const end = i + 1;
  while (i >= 0 && isIdentChar(source[i])) {
    i -= 1;
  }
  return source.slice(i + 1, end);
}

function scanAndTransformCode(source, start, stopAtBrace) {
  let out = '';
  let i = start;
  const len = source.length;
  let braceDepth = 0;

  while (i < len) {
    const ch = source[i];

    if (stopAtBrace && ch === '}' && braceDepth === 0) {
      return { out, nextIndex: i };
    }
    if (ch === '{') {
      braceDepth += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) braceDepth -= 1;
      out += ch;
      i += 1;
      continue;
    }

    // Preserve single- and double-quoted string literals verbatim
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const strStart = i;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      out += source.slice(strStart, i);
      continue;
    }

    // Preserve template literal text verbatim; still transform ${ ... } code expressions
    if (ch === '`') {
      out += '`';
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          out += source.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (source[i] === '`') {
          out += '`';
          i += 1;
          break;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          out += '${';
          i += 2;
          const exprRes = scanAndTransformCode(source, i, true);
          out += exprRes.out;
          i = exprRes.nextIndex;
          if (i < len && source[i] === '}') {
            out += '}';
            i += 1;
          }
          continue;
        }
        out += source[i];
        i += 1;
      }
      continue;
    }

    // Line comment: neutralize HTML comment markers only
    if (ch === '/' && source[i + 1] === '/') {
      const cStart = i;
      i += 2;
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        i += 1;
      }
      out += source
        .slice(cStart, i)
        .replace(/<!--/g, '< ! --')
        .replace(/--!?>/g, '-- >');
      continue;
    }

    // Block comment: neutralize HTML comment markers only
    if (ch === '/' && source[i + 1] === '*') {
      const cStart = i;
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        i += 1;
      }
      i = Math.min(len, i + 2);
      out += source
        .slice(cStart, i)
        .replace(/<!--/g, '< ! --')
        .replace(/--!?>/g, '-- >');
      continue;
    }

    // HTML comment delimiters outside strings
    if (ch === '<' && source.startsWith('<!--', i)) {
      out += '< ! --';
      i += 4;
      continue;
    }
    if (ch === '-' && source.startsWith('-->', i)) {
      out += '-- >';
      i += 3;
      continue;
    }
    if (ch === '-' && source.startsWith('--!>', i)) {
      out += '-- >';
      i += 4;
      continue;
    }

    // Identifiers: check for dynamic `import(` or direct `eval(`
    if (isIdentChar(ch)) {
      const idStart = i;
      while (i < len && isIdentChar(source[i])) {
        i += 1;
      }
      const word = source.slice(idStart, i);
      if (word === 'import') {
        const prevCh = getPrevNonWsChar(source, idStart);
        const nextIdx = skipWsAndComments(source, i);
        if (prevCh !== '.' && source[nextIdx] === '(') {
          out += '__import__';
          continue;
        }
      } else if (word === 'eval') {
        const prevCh = getPrevNonWsChar(source, idStart);
        const prevWord = getPrevWord(source, idStart);
        const nextIdx = skipWsAndComments(source, i);
        if (
          prevCh !== '.' &&
          prevWord !== 'function' &&
          source[nextIdx] === '('
        ) {
          out += '(0,eval)';
          continue;
        }
      }
      out += word;
      continue;
    }

    out += ch;
    i += 1;
  }

  return { out, nextIndex: i };
}

function applySesSourceTransforms(source) {
  if (!NEEDS_TRANSFORM.test(source)) {
    return source;
  }
  return scanAndTransformCode(source, 0, false).out;
}

function getPropertyKeyId(keyNode) {
  if (!keyNode) return null;
  if (keyNode.type === 'Literal') {
    return keyNode.value;
  }
  if (keyNode.type === 'Identifier') {
    return keyNode.name;
  }
  return null;
}

function unwrapExpr(node) {
  let cur = node;
  while (
    cur &&
    (cur.type === 'ParenthesizedExpression' || cur.type === 'UnaryExpression')
  ) {
    cur = cur.expression || cur.argument;
  }
  return cur;
}

function collectModuleObjectsFromExpr(expr, protectableModuleIds, results) {
  if (!expr) return;
  const unwrapped = unwrapExpr(expr);
  if (!unwrapped) return;

  if (unwrapped.type === 'SequenceExpression') {
    for (const item of unwrapped.expressions || []) {
      collectModuleObjectsFromExpr(item, protectableModuleIds, results);
    }
    return;
  }

  // Pattern 1: (self["rspackChunk..."] = self["rspackChunk..."] || []).push([[chunkIds], { ...modules }, ...])
  if (
    unwrapped.type === 'CallExpression' &&
    unwrapped.callee?.type === 'MemberExpression' &&
    unwrapped.callee.property?.type === 'Identifier' &&
    unwrapped.callee.property.name === 'push' &&
    unwrapped.arguments?.length >= 1 &&
    unwrapped.arguments[0]?.type === 'ArrayExpression'
  ) {
    const elements = unwrapped.arguments[0].elements;
    if (elements.length >= 2 && elements[1]?.type === 'ObjectExpression') {
      results.push(elements[1]);
      return;
    }
  }

  // Pattern 2: (() => { "use strict"; var __webpack_modules__ = ({ ... }); ... })()
  // After SWC minification, `__webpack_modules__` may be mangled to a short identifier.
  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapExpr(unwrapped.callee);
    if (
      (callee?.type === 'ArrowFunctionExpression' ||
        callee?.type === 'FunctionExpression') &&
      callee.body?.type === 'BlockStatement'
    ) {
      for (const inner of callee.body.body) {
        if (inner.type === 'VariableDeclaration') {
          for (const decl of inner.declarations) {
            if (decl.id?.type !== 'Identifier') continue;
            const init = unwrapExpr(decl.init);
            if (init?.type !== 'ObjectExpression') continue;
            const isNamedModules = decl.id.name === '__webpack_modules__';
            const hasProtectableKey =
              !isNamedModules &&
              protectableModuleIds &&
              init.properties.some((p) => {
                if (p.type !== 'Property') return false;
                const k = getPropertyKeyId(p.key);
                return (
                  k !== null &&
                  (protectableModuleIds.has(k) ||
                    protectableModuleIds.has(Number(k)) ||
                    protectableModuleIds.has(String(k)))
                );
              });
            if (isNamedModules || hasProtectableKey) {
              results.push(init);
            }
          }
        }
      }
    }
  }
}

function findModuleObjectsInProgram(program, protectableModuleIds) {
  const results = [];
  for (const stmt of program.body) {
    if (stmt.type === 'ExpressionStatement') {
      collectModuleObjectsFromExpr(
        stmt.expression,
        protectableModuleIds,
        results,
      );
    }
  }
  return results;
}

function isUseStrictDirective(stmt) {
  if (!stmt || stmt.type !== 'ExpressionStatement') return false;
  if (stmt.directive === 'use strict') return true;
  if (
    stmt.expression?.type === 'Literal' &&
    stmt.expression.value === 'use strict'
  ) {
    return true;
  }
  return false;
}

function buildWrappedProperty({ code, prop, resourceId, meta }) {
  const fnNode = prop.value;
  if (
    !fnNode ||
    (fnNode.type !== 'FunctionExpression' &&
      fnNode.type !== 'ArrowFunctionExpression') ||
    !fnNode.body
  ) {
    throw new Error(
      `LavaMoatRspackPlugin: Unsupported module wrapper AST node type "${fnNode?.type}" for module ${meta?.moduleId}`,
    );
  }

  const rawParams = (fnNode.params || []).map((p) => {
    if (p.type !== 'Identifier') {
      throw new Error(
        `LavaMoatRspackPlugin: Non-identifier module parameter "${p.type}" for module ${meta?.moduleId}`,
      );
    }
    return p.name;
  });

  const usedNames = new Set(rawParams);
  const pickFresh = (base) => {
    let candidate = base;
    let i = 0;
    while (usedNames.has(candidate)) {
      candidate = `${base}${i}`;
      i += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  const hasP0 = Boolean(rawParams[0]);
  const hasP1 = Boolean(rawParams[1]);
  const hasP2 = Boolean(rawParams[2]);
  const p0 = hasP0 ? rawParams[0] : pickFresh('_');
  const p1 = hasP1 ? rawParams[1] : pickFresh('$');
  const p2 = hasP2 ? rawParams[2] : pickFresh('q');

  const isUsedParam = (present, name) =>
    present && Boolean(name) && !name.startsWith('__unused_');

  const keyText = code.slice(prop.key.start, prop.key.end);
  const bodyInner =
    fnNode.body.type === 'BlockStatement'
      ? code.slice(fnNode.body.start + 1, fnNode.body.end - 1)
      : `return(${code.slice(fnNode.body.start, fnNode.body.end)})`;
  const transformedBody = applySesSourceTransforms(bodyInner);

  const isAsync = Boolean(fnNode.async);
  const isEsm = Boolean(meta?.isEsm);
  const needsCjsThis = !isEsm && /\bthis\b/.test(transformedBody);
  const usesArguments = !isEsm && /\barguments\b/.test(transformedBody);
  const canUseArrowInner =
    !needsCjsThis && !usesArguments && !/\bthis\b/.test(transformedBody);

  const usedP0 = usesArguments || isUsedParam(hasP0, p0);
  const usedP1 = usesArguments || isUsedParam(hasP1, p1);
  const usedP2 = usesArguments || isUsedParam(hasP2, p2);

  const kitEntries = [];
  if (usedP0) kitEntries.push(p0);
  if (usedP1) kitEntries.push(p1);
  if (usedP2) kitEntries.push(p2);

  const hasLeadingUseStrict = /^\s*["']use strict["']\s*;?/.test(
    transformedBody,
  );
  const strictPrefix = hasLeadingUseStrict ? '' : '"use strict";';
  const asyncKw = isAsync ? 'async ' : '';
  const returnKw = isAsync ? 'return ' : '';
  const resIdLiteral = /^\d+$/.test(String(resourceId))
    ? String(resourceId)
    : JSON.stringify(resourceId);
  const modArg = usedP0 && /\b[nh]md\b/.test(transformedBody) ? `,${p0}` : '';

  const { NAME_scopeTerminator, NAME_runtimeHandler, NAME_globalThis } =
    RUNTIME_ENUM;

  const lmCall = `${p2}.${RUNTIME_KEY}(${resIdLiteral},{${kitEntries.join(',')}}${modArg})`;
  const callArgs = usesArguments ? `${p0},${p1},${p2}` : '';
  const innerFn = canUseArrowInner
    ? `(${asyncKw}()=>{${strictPrefix}${transformedBody}})`
    : `(${asyncKw}function(){${strictPrefix}${transformedBody}})`;

  let wrapped;
  if (needsCjsThis && usesArguments) {
    const thisParam = pickFresh('t');
    wrapped =
      `${asyncKw}${keyText}(${p0},${p1},${p2}){` +
      `${returnKw}(function(){` +
      `with(this.${NAME_scopeTerminator})` +
      `with(this.${NAME_runtimeHandler})` +
      `with(this.${NAME_globalThis})` +
      `return function(${thisParam}){return (${asyncKw}function(){${strictPrefix}${transformedBody}}).call(${thisParam},${callArgs})}` +
      `}).call(${lmCall})(this)}`;
  } else if (needsCjsThis) {
    wrapped =
      `${asyncKw}${keyText}(${p0},${p1},${p2}){` +
      `${returnKw}(function(){` +
      `with(this.${NAME_scopeTerminator})` +
      `with(this.${NAME_runtimeHandler})` +
      `with(this.${NAME_globalThis})` +
      `return ${asyncKw}function(){${strictPrefix}${transformedBody}}` +
      `}).call(${lmCall}).call(this)}`;
  } else {
    wrapped =
      `${asyncKw}${keyText}(${p0},${p1},${p2}){` +
      `${returnKw}(function(){` +
      `with(this.${NAME_scopeTerminator})` +
      `with(this.${NAME_runtimeHandler})` +
      `with(this.${NAME_globalThis})` +
      `${returnKw}${innerFn}(${callArgs})` +
      `}).call(${lmCall})}`;
  }

  return wrapped;
}

function wrapChunkAssets({
  compilation,
  assets,
  moduleAnalysis,
  identifierLookup,
}) {
  const t0 = performance.now();
  const {
    protectableModuleIds,
    excludedModuleIds,
    nonJsModuleIds,
    unenforceableModuleIds,
    contextModules,
    moduleIdToMeta,
  } = moduleAnalysis;

  const unenforceableSet = new Set(unenforceableModuleIds);
  const contextSet = new Set(contextModules.map((c) => c.moduleId));

  const chunkJsFiles = new Set();
  for (const chunk of compilation.chunks) {
    for (const file of chunk.files) {
      if (file.endsWith('.js')) {
        chunkJsFiles.add(file);
      }
    }
  }

  const wrappedModuleIds = new Set();
  const skippedStats = {
    excluded: 0,
    nonJs: 0,
    unenforceable: 0,
    context: 0,
  };
  let parsedAssetsCount = 0;
  let totalParseMs = 0;
  let totalRewriteMs = 0;
  let totalAsyncModulesWrapped = 0;

  const parserUsage = {};
  for (const filename of chunkJsFiles) {
    const assetSource = assets[filename];
    if (!assetSource) continue;

    const code = assetSource.source().toString();
    const parseStart = performance.now();
    const { program, parser } = parseScriptAst(filename, code);
    totalParseMs += performance.now() - parseStart;
    parsedAssetsCount += 1;
    parserUsage[parser] = (parserUsage[parser] || 0) + 1;

    const moduleObjects = findModuleObjectsInProgram(
      program,
      protectableModuleIds,
    );
    if (moduleObjects.length === 0) continue;

    const edits = [];
    let assetWrappedAny = false;

    const rewriteStart = performance.now();
    for (const objExpr of moduleObjects) {
      for (const prop of objExpr.properties) {
        if (prop.type !== 'Property') {
          throw new Error(
            `LavaMoatRspackPlugin: Unexpected non-Property entry "${prop.type}" in module table of "${filename}"`,
          );
        }

        const rawId = getPropertyKeyId(prop.key);
        if (rawId === null) {
          throw new Error(
            `LavaMoatRspackPlugin: Unable to resolve moduleId key in "${filename}"`,
          );
        }

        // Match both numeric and string moduleIds
        const matchedId = protectableModuleIds.has(rawId)
          ? rawId
          : protectableModuleIds.has(Number(rawId))
            ? Number(rawId)
            : protectableModuleIds.has(String(rawId))
              ? String(rawId)
              : null;

        if (matchedId !== null) {
          const resourceId =
            identifierLookup.moduleIdToResourceId.get(matchedId);
          if (resourceId === undefined) {
            throw new Error(
              `LavaMoatRspackPlugin (Fail-Closed): Protectable moduleId "${matchedId}" in "${filename}" has no resourceId mapping.`,
            );
          }
          const meta = moduleIdToMeta.get(matchedId);
          if (prop.value?.async) {
            totalAsyncModulesWrapped += 1;
          }
          const replacement = buildWrappedProperty({
            code,
            prop,
            resourceId,
            meta,
          });
          edits.push({
            start: prop.start,
            end: prop.end,
            replacement,
          });
          wrappedModuleIds.add(matchedId);
          assetWrappedAny = true;
          continue;
        }

        const checkInSet = (s) =>
          s.has(rawId) || s.has(Number(rawId)) || s.has(String(rawId));

        if (checkInSet(excludedModuleIds)) {
          skippedStats.excluded += 1;
        } else if (checkInSet(nonJsModuleIds)) {
          skippedStats.nonJs += 1;
        } else if (checkInSet(unenforceableSet)) {
          skippedStats.unenforceable += 1;
        } else if (checkInSet(contextSet)) {
          skippedStats.context += 1;
        } else {
          throw new Error(
            `LavaMoatRspackPlugin (Fail-Closed): Unknown moduleId "${rawId}" found in "${filename}" that is not tracked in ChunkGraph.`,
          );
        }
      }
    }

    if (assetWrappedAny) {
      // Remove top-level "use strict"; so `with (...)` in the compartment wrapper is syntactically valid.
      // Every wrapped module body still enforces `'use strict';` inside its inner function.
      for (const stmt of program.body) {
        if (isUseStrictDirective(stmt)) {
          edits.push({
            start: stmt.start,
            end: stmt.end,
            replacement: '',
          });
        } else {
          break;
        }
      }

      // Also check if top-level IIFE (inline runtime chunk) has "use strict";
      for (const stmt of program.body) {
        if (
          stmt.type === 'ExpressionStatement' &&
          stmt.expression?.type === 'CallExpression'
        ) {
          let callee = stmt.expression.callee;
          while (callee?.type === 'ParenthesizedExpression') {
            callee = callee.expression;
          }
          if (
            (callee?.type === 'ArrowFunctionExpression' ||
              callee?.type === 'FunctionExpression') &&
            callee.body?.type === 'BlockStatement' &&
            callee.body.body.length > 0 &&
            isUseStrictDirective(callee.body.body[0])
          ) {
            edits.push({
              start: callee.body.body[0].start,
              end: callee.body.body[0].end,
              replacement: '',
            });
          }
        }
      }

      edits.sort((a, b) => a.start - b.start);
      for (let i = 1; i < edits.length; i += 1) {
        if (edits[i].start < edits[i - 1].end) {
          throw new Error(
            `LavaMoatRspackPlugin: Overlapping AST edit detected in "${filename}"`,
          );
        }
      }

      if (typeof assetSource.sourceAndMap === 'function') {
        const replaceSource = new rspack.sources.ReplaceSource(
          assetSource,
          filename,
        );
        for (const edit of edits) {
          if (edit.start < edit.end) {
            replaceSource.replace(edit.start, edit.end - 1, edit.replacement);
          } else {
            replaceSource.insert(edit.start, edit.replacement);
          }
        }
        compilation.updateAsset(filename, replaceSource);
      } else {
        let cursor = 0;
        const parts = [];
        for (const edit of edits) {
          parts.push(code.slice(cursor, edit.start), edit.replacement);
          cursor = edit.end;
        }
        parts.push(code.slice(cursor));
        compilation.updateAsset(
          filename,
          new rspack.sources.RawSource(parts.join('')),
        );
      }
    }
    totalRewriteMs += performance.now() - rewriteStart;
  }

  // Fail-Closed completeness assertion: wrappedModuleIds === protectableModuleIds
  const missing = [];
  for (const expectedId of protectableModuleIds) {
    if (!wrappedModuleIds.has(expectedId)) {
      const meta = moduleIdToMeta.get(expectedId);
      missing.push(
        `${expectedId} (${meta?.resource || meta?.identifier || 'unknown'})`,
      );
    }
  }

  const extra = [];
  for (const actualId of wrappedModuleIds) {
    if (!protectableModuleIds.has(actualId)) {
      extra.push(String(actualId));
    }
  }

  if (
    missing.length > 0 ||
    extra.length > 0 ||
    wrappedModuleIds.size !== protectableModuleIds.size
  ) {
    throw new Error(
      `LavaMoatRspackPlugin (Fail-Closed Assertion Failed): ` +
        `wrapped=${wrappedModuleIds.size}, expected=${protectableModuleIds.size}. ` +
        `Missing (${missing.length}): ${missing.slice(0, 10).join(', ')}. ` +
        `Extra (${extra.length}): ${extra.slice(0, 10).join(', ')}.`,
    );
  }

  return {
    totalMs: performance.now() - t0,
    parsedAssetsCount,
    parserUsage,
    totalParseMs,
    totalRewriteMs,
    wrappedCount: wrappedModuleIds.size,
    expectedCount: protectableModuleIds.size,
    totalAsyncModulesWrapped,
    skippedStats,
  };
}

module.exports = {
  wrapChunkAssets,
  applySesSourceTransforms,
};
