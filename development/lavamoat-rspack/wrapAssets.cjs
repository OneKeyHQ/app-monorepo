/* eslint-disable no-continue, no-nested-ternary, onekey/no-raw-error -- standalone build plugin */
const { rspack } = require('@rspack/core');
const acorn = require('acorn');
const oxcParser = require('oxc-parser');

const {
  RUNTIME_KEY,
  RUNTIME_CHUNK_REGISTER_KEY,
  RUNTIME_ENUM,
  emitJsonParse,
} = require('./runtime.cjs');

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

const AST_META_KEYS = new Set(['type', 'start', 'end', 'loc', 'range']);

function collectAstSesEdits(node, baseOffset, source, edits, literalRanges) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectAstSesEdits(item, baseOffset, source, edits, literalRanges);
    }
    return;
  }

  if (
    (node.type === 'Literal' || node.type === 'TemplateElement') &&
    typeof node.start === 'number' &&
    typeof node.end === 'number'
  ) {
    literalRanges.push([node.start - baseOffset, node.end - baseOffset]);
  }

  if (node.type === 'ImportExpression' && typeof node.start === 'number') {
    const relStart = node.start - baseOffset;
    if (!source.startsWith('import', relStart)) {
      throw new Error(
        `LavaMoatRspackPlugin (Fail-Closed): Unable to rewrite native ImportExpression at offset ${relStart}.`,
      );
    }
    edits.push({
      start: relStart,
      end: relStart + 6,
      replacement: '__import__',
    });
  } else if (
    node.type === 'CallExpression' &&
    node.callee?.type === 'Identifier' &&
    node.callee.name === 'eval' &&
    typeof node.callee.start === 'number'
  ) {
    const relStart = node.callee.start - baseOffset;
    const relEnd = node.callee.end - baseOffset;
    if (source.slice(relStart, relEnd) === 'eval') {
      edits.push({ start: relStart, end: relEnd, replacement: '(0,eval)' });
    }
  }

  for (const key of Object.keys(node)) {
    if (AST_META_KEYS.has(key)) continue;
    const child = node[key];
    if (child && typeof child === 'object') {
      collectAstSesEdits(child, baseOffset, source, edits, literalRanges);
    }
  }
}

function computeSesTransformEdits(source, astContext) {
  let rootNode = astContext?.node;
  let baseOffset = astContext?.baseOffset ?? 0;

  if (!rootNode) {
    if (!NEEDS_TRANSFORM.test(source)) return [];
    const prefix = '(async function(){';
    rootNode = parseScriptAst(
      '<ses-transform>.js',
      `${prefix}${source}\n})`,
    ).program;
    baseOffset = prefix.length;
  }

  const edits = [];
  const literalRanges = [];
  collectAstSesEdits(rootNode, baseOffset, source, edits, literalRanges);

  if (
    source.includes('<!--') ||
    source.includes('-->') ||
    source.includes('--!>')
  ) {
    const sortedRanges = literalRanges.toSorted((a, b) => a[0] - b[0]);
    const htmlRe = /<!--|--!?>/g;
    for (
      let match = htmlRe.exec(source);
      match !== null;
      match = htmlRe.exec(source)
    ) {
      const idx = match.index;
      if (!sortedRanges.some(([s, e]) => idx >= s && idx < e)) {
        edits.push({
          start: idx,
          end: idx + match[0].length,
          replacement: match[0][0] === '<' ? '< ! --' : '-- >',
        });
      }
    }
  }

  const sortedEdits = edits.toSorted((a, b) => a.start - b.start);
  const nonOverlapping = [];
  let cursor = 0;
  for (const edit of sortedEdits) {
    if (edit.start < cursor) continue;
    nonOverlapping.push(edit);
    cursor = edit.end;
  }
  return nonOverlapping;
}

function applySesSourceTransforms(source, astContext) {
  const edits = computeSesTransformEdits(source, astContext);
  if (edits.length === 0) {
    return source;
  }

  let cursor = 0;
  const parts = [];
  for (const edit of edits) {
    parts.push(source.slice(cursor, edit.start), edit.replacement);
    cursor = edit.end;
  }
  parts.push(source.slice(cursor));
  return parts.join('');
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
      results.push({ objExpr: elements[1], enclosingIife: null });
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
            const hasProtectableFactory =
              !isNamedModules &&
              protectableModuleIds &&
              init.properties.some((p) => {
                if (p.type !== 'Property') return false;
                if (
                  p.value?.type !== 'FunctionExpression' &&
                  p.value?.type !== 'ArrowFunctionExpression'
                ) {
                  return false;
                }
                const k = getPropertyKeyId(p.key);
                return (
                  k !== null &&
                  (protectableModuleIds.has(k) ||
                    protectableModuleIds.has(Number(k)) ||
                    protectableModuleIds.has(String(k)))
                );
              });
            if (isNamedModules || hasProtectableFactory) {
              results.push({ objExpr: init, enclosingIife: callee });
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
  const isBlockBody = fnNode.body.type === 'BlockStatement';
  const bodyStart = isBlockBody ? fnNode.body.start + 1 : fnNode.body.start;
  const bodyEnd = isBlockBody ? fnNode.body.end - 1 : fnNode.body.end;
  const rawBodySlice = code.slice(bodyStart, bodyEnd);
  const sesEdits = computeSesTransformEdits(rawBodySlice, {
    node: fnNode.body,
    baseOffset: bodyStart,
  });

  let transformedBodySlice = rawBodySlice;
  if (sesEdits.length > 0) {
    let c = 0;
    const bodyParts = [];
    for (const e of sesEdits) {
      bodyParts.push(rawBodySlice.slice(c, e.start), e.replacement);
      c = e.end;
    }
    bodyParts.push(rawBodySlice.slice(c));
    transformedBodySlice = bodyParts.join('');
  }
  const transformedBody = isBlockBody
    ? transformedBodySlice
    : `return(${transformedBodySlice})`;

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
  const exprOpen = isBlockBody ? '' : 'return(';
  const exprClose = isBlockBody ? '' : ')';

  const outerHead =
    `${asyncKw}${keyText}(${p0},${p1},${p2}){` +
    `${returnKw}(function(){` +
    `with(this.${NAME_scopeTerminator})` +
    `with(this.${NAME_runtimeHandler})` +
    `with(this.${NAME_globalThis})`;

  let prefix;
  let suffix;
  if (needsCjsThis && usesArguments) {
    const thisParam = pickFresh('t');
    prefix = `${outerHead}return function(${thisParam}){return (${asyncKw}function(){${strictPrefix}${exprOpen}`;
    suffix = `${exprClose}}).call(${thisParam},${callArgs})}}).call(${lmCall})(this)}`;
  } else if (needsCjsThis) {
    prefix = `${outerHead}return ${asyncKw}function(){${strictPrefix}${exprOpen}`;
    suffix = `${exprClose}}}).call(${lmCall}).call(this)}`;
  } else {
    const innerHead = canUseArrowInner
      ? `(${asyncKw}()=>{${strictPrefix}${exprOpen}`
      : `(${asyncKw}function(){${strictPrefix}${exprOpen}`;
    prefix = `${outerHead}${returnKw}${innerHead}`;
    suffix = `${exprClose}})(${callArgs})}).call(${lmCall})}`;
  }

  // Emit fine-grained edits (prefix + localized SES edits + suffix) so ReplaceSource
  // preserves 1:1 original source-map mappings for every line inside the module body.
  const propEdits = [
    { start: prop.start, end: bodyStart, replacement: prefix },
  ];
  for (const e of sesEdits) {
    propEdits.push({
      start: bodyStart + e.start,
      end: bodyStart + e.end,
      replacement: e.replacement,
    });
  }
  propEdits.push({ start: bodyEnd, end: prop.end, replacement: suffix });
  return propEdits;
}

function findChunkPushArrayInExpr(expr) {
  if (!expr) return null;
  if (expr.type === 'ParenthesizedExpression') {
    return findChunkPushArrayInExpr(expr.expression);
  }
  if (expr.type === 'UnaryExpression') {
    return findChunkPushArrayInExpr(expr.argument);
  }
  if (expr.type === 'SequenceExpression') {
    for (const sub of expr.expressions) {
      const hit = findChunkPushArrayInExpr(sub);
      if (hit) return hit;
    }
    return null;
  }
  if (
    expr.type === 'CallExpression' &&
    expr.callee?.type === 'MemberExpression' &&
    !expr.callee.computed &&
    expr.callee.property?.type === 'Identifier' &&
    expr.callee.property.name === 'push' &&
    expr.arguments?.length === 1 &&
    expr.arguments[0]?.type === 'ArrayExpression' &&
    expr.arguments[0].elements.length >= 2 &&
    expr.arguments[0].elements[0]?.type === 'ArrayExpression' &&
    expr.arguments[0].elements[1]?.type === 'ObjectExpression'
  ) {
    return expr.arguments[0];
  }
  return null;
}

function findChunkPushArrayInProgram(program) {
  for (const stmt of program.body || []) {
    if (stmt.type === 'ExpressionStatement') {
      const hit = findChunkPushArrayInExpr(stmt.expression);
      if (hit) return hit;
    }
  }
  return null;
}

function wrapChunkAssets({
  compilation,
  assets,
  moduleAnalysis,
  identifierLookup,
  asyncChunkDeltasByFile,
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

    const chunkDelta = asyncChunkDeltasByFile?.get(filename) || null;
    const moduleObjects = findModuleObjectsInProgram(
      program,
      protectableModuleIds,
    );
    if (moduleObjects.length === 0 && !chunkDelta) continue;

    const edits = [];
    let assetWrappedAny = false;
    const wrappedIifes = new Set();

    const rewriteStart = performance.now();
    for (const { objExpr, enclosingIife } of moduleObjects) {
      let tableWrappedAny = false;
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
          const propEdits = buildWrappedProperty({
            code,
            prop,
            resourceId,
            meta,
          });
          for (const edit of propEdits) {
            edits.push(edit);
          }
          wrappedModuleIds.add(matchedId);
          assetWrappedAny = true;
          tableWrappedAny = true;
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
      if (tableWrappedAny && enclosingIife) {
        wrappedIifes.add(enclosingIife);
      }
    }

    if (chunkDelta) {
      const pushArr = findChunkPushArrayInProgram(program);
      if (!pushArr) {
        throw new Error(
          `LavaMoatRspackPlugin (Fail-Closed): Unable to locate webpackChunk.push([chunkIds, modules]) in async asset "${filename}" for policy delta registration.`,
        );
      }
      const idmapExpr = emitJsonParse(chunkDelta.deltaIdMap);
      const policyExpr = emitJsonParse(chunkDelta.deltaResources);
      const registerCall = `__lr.${RUNTIME_CHUNK_REGISTER_KEY}(${idmapExpr},${policyExpr});`;
      if (pushArr.elements.length === 2 || !pushArr.elements[2]) {
        const anchor = pushArr.elements[1];
        edits.push({
          start: anchor.end,
          end: anchor.end,
          replacement: `,function(__lr){${registerCall}}`,
        });
      } else {
        const origRuntime = pushArr.elements[2];
        const origRuntimeCode = code.slice(origRuntime.start, origRuntime.end);
        edits.push({
          start: origRuntime.start,
          end: origRuntime.end,
          replacement: `function(__lr){${registerCall}return (${origRuntimeCode})(__lr);}`,
        });
      }
      assetWrappedAny = true;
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

      // Remove "use strict"; only from IIFEs that actually contain wrapped module tables,
      // preserving strict mode for unrelated top-level IIFEs in the same asset.
      for (const callee of wrappedIifes) {
        if (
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
