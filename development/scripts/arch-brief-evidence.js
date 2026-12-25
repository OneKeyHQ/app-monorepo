'use strict';

// Both the static scan and the model's read-only tools use this committed-tree
// boundary. Neither may execute or load modules from the inspected checkout.
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const {
  TEST_FILE_RE,
  isClientRuntimeFile,
  isRawConsoleRestrictedFile,
} = require('./arch-brief-rules');

const MAX_TOOL_BYTES = 12_000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_SCAN_PATHS_PER_REASON = 64;
// Block VCS metadata, dependencies, dotfile credentials, and binary keystore artifacts,
// while allowing all tracked wallet source files (including packages/core/src/secret/*.ts).
const PRIVATE_PATH_RE =
  /^(?:\.git|node_modules|\.env(?:\..*)?|.*\.env(?:\..*)?|\.(?:ssh|aws|gnupg|kube|npmrc|netrc|pypirc|gitconfig)|id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?|.*\.(?:pem|key|p8|p12|pfx|jks|keystore|kdbx|mobileprovision)|(?:credentials|service[._-]?account(?:[._-].*)?)\.json)$/i;

const JS_SOURCE_FILE_RE = /\.[cm]?[jt]sx?$/i;
const NATIVE_SOURCE_FILE_RE = /\.(?:swift|kt|java|m|mm|h|c|cc|cpp|hpp)$/i;
const HTML_SOURCE_FILE_RE = /\.html?$/i;
const DOC_FILE_RE = /\.(?:md|mdc|mdx|txt)$/i;
const GENERATED_DIFF_RE =
  /\/locale\/json\/|(?:^|\/)(?:yarn\.lock|module-id-registry\.json|translations\.ts)$/i;
const COMMENT_LINE_RE = /^(?:\/\/|\/\*|\*\/|\*\s|#(?:\s|!)|<!--)/;

const PLATFORM_EXT_RE =
  /^(.*)\.(ios|android|native|desktop|web|ext)(\.[cm]?[jt]sx?)$/i;

const SHARED_COMPONENT_RE = /^packages\/components\/src\//;
const BUILD_CONFIG_RE =
  /(?:^|\/)(?:rspack|webpack|metro|babel|tsconfig)[^/]*\.(?:[cm]?js|ts|json)$|(?:^|\/)(?:package\.json|yarn\.lock|Dockerfile|Podfile(?:\.lock)?|build\.gradle)$/i;
const STORAGE_FILE_RE =
  /(?:SimpleDbEntity|dbs\/simple\/|dbs\/local\/|mmkv|tableStore|appStorage|jotai\/states|realm|indexeddb|sqlite)/i;
const CORE_CRYPTO_RE =
  /(?:^packages\/core\/src\/(?:secret|chains|api)\/|vaults\/|signing|keyring|hardware|mnemonic|src-electron\/(?:preload|ipc|main)|apps\/desktop\/app\/(?:preload|app|ipc)|manifest(?:\.[^/]+)?\.json$)/i;

const RAW_CONSOLE_RE = /\bconsole\.(?:log|warn|error|debug|info)\s*\(/;
const LOG_CHANNEL_RE =
  /\b(?:console\.\w+|logger\.\w+|defaultLogger\.\w+|OneKeyLog\.\w+|Sentry\.\w+|LogToServer|trackEvent)\b/i;
const SENSITIVE_FIELD_RE =
  /\b(?:mnemonic|seed|privateKey|secret|password|pin|xpub|accessToken|refreshToken|balance|address|entropy|passphrase)\b/i;
const NATIVE_EMPTY_CATCH_RE =
  /(?<![\w.])catch\s*(?:\([^)]*\)|[\w.:]+)?\s*\{\s*\}/g;
const SILENT_CATCH_RE =
  /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\.catch\(\s*(?:\(\s*\)\s*=>\s*(?:\{\s*\}|undefined|null)|function\s*\([^)]*\)\s*\{\s*\})\s*\)/g;
const ASYNC_ERROR_RE = /\btry\s*\{|\.catch\s*\(|\bthrow\s+new\s+Error\b/;
const UI_THROW_RE = /\bthrow\s+new\s+(?:Error|TypeError|RangeError)\b/;
const EXPO_WRAPPER_RE = /\bfrom\s+['"]expo-[a-z0-9-]+['"]/;
const MMKV_DIFF_RE =
  /\b(?:SimpleDbEntity|MMKV|createMMKV|onekey-app-storage|onekey-jotai-states|appStorage|tableStore)\b/;
const GLOBAL_ATOM_RE =
  /\b(?:globalAtom|contextAtom|createGlobalAtom|globalAtomPersisted)\s*\(/;
const SINGLETON_MUTABLE_RE =
  /\bthis\.[a-zA-Z_$][\w$]*\s*=\s*|new\s+(?:Map|Set)\s*\(/;
const POLLING_FOCUS_RE =
  /\b(?:setInterval|useFocusEffect|AppState\.addEventListener|visibilitychange|focusRevalidate|refetchInterval)\b/;
const SECURITY_DIFF_RE =
  /\b(?:Content-Security-Policy|webPreferences|contextIsolation|nodeIntegration|ipcMain\.handle|ipcRenderer\.invoke|dangerouslySetInnerHTML|eval\s*\(|file:\/\/|stripe\.com|intercom|verifyPassword|verifyPin)\b/i;

function uniq(items) {
  return [...new Set((items || []).filter(Boolean))];
}

function normalizePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  let clean = filePath.trim();
  if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
    clean = clean.slice(1, -1);
  }
  return clean
    .replace(/^a\/|^b\//, '')
    .replace(/^\.\//, '')
    .trim();
}

function validRelativePath(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !path.isAbsolute(value) &&
    !/[:\\]/.test(value) &&
    !Array.from(value).some((character) => character < ' ') &&
    value
      .split('/')
      .every((part) => part !== '..' && !PRIVATE_PATH_RE.test(part))
  );
}

function truncateBytes(value, maxBytes) {
  const bytes = Buffer.from(String(value || ''));
  const marker = '\n[truncated]';
  return bytes.length <= maxBytes
    ? String(value || '')
    : `${bytes
        .subarray(0, maxBytes - marker.length)
        .toString('utf8')
        .replace(/\uFFFD$/, '')}${marker}`;
}

function sha256(value) {
  return createHash('sha256')
    .update(String(value || ''))
    .digest('hex');
}

const REGEX_PREFIX_RE =
  /^(?:[=([{:,;?!~+*%&|^<>/-]|=>|control|return|throw|yield|await|case|typeof|void|delete|instanceof|in|of|else|do)?$/;
const CONTROL_PAREN_RE = /^(?:if|for|while|with|switch|catch)$/;
const BLOCK_PREFIX_RE = /^(?:;|else|do|try|finally|catch)?$/;
const DECLARATION_PREFIX_RE = /^(?:async|export|default|declare|abstract)$/;

function createDiffLexer(
  isJsx,
  classicScript = false,
  templates = null,
  preserveColumns = false,
) {
  const state = {
    block: null,
    quote: null,
    previous: '',
    declarationPrefix: false,
    scopes: [{ statements: true }],
    templates: [],
    preserveColumns,
  };
  let line = 0;
  let offset = 0;
  return (text) => {
    line += 1;
    const syntax = scanDiffLine(
      text,
      state,
      isJsx,
      classicScript,
      templates && { templates, line, offset },
    );
    offset += text.length + 1;
    return syntax;
  };
}

function matchDiffToken(text, offset, previous, isJsx) {
  const tokens =
    /\/\/|\/\*|<!--|-->|#!|[$_\p{ID_Start}][$\p{ID_Continue}]*|=>|\+\+|--|\S/gu;
  tokens.lastIndex = offset;
  const match = tokens.exec(text);
  if (!match) return { start: text.length };

  // A slash can start a regex only where an expression can begin.
  const [token] = match;
  if (
    token === '/' &&
    REGEX_PREFIX_RE.test(previous) &&
    !(isJsx && previous === '<')
  ) {
    const regexLiteral = /\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/[\\])+\/[a-z]*/y;
    regexLiteral.lastIndex = match.index;
    const regex = regexLiteral.exec(text);
    if (regex) return { start: match.index, token: regex[0], literal: true };
  }
  return { start: match.index, token };
}

function updateDiffScope(state, token, literal, startsLine) {
  const { previous, scopes } = state;
  const scope = scopes.at(-1);
  const statement = BLOCK_PREFIX_RE.test(previous);
  const declaration =
    statement ||
    state.declarationPrefix ||
    (startsLine && !REGEX_PREFIX_RE.test(previous) && previous !== '.');
  const labelEnd = token === ':' && scope.label;
  scope.label = statement && !literal && /^[$_\p{ID_Start}]/u.test(token);
  state.declarationPrefix = declaration && DECLARATION_PREFIX_RE.test(token);
  state.previous = literal || previous === '.' ? 'literal' : token;
  if (labelEnd) state.previous = ';';

  if ((token === 'function' || token === 'class') && previous !== '.') {
    scope.header = { kind: token, declaration };
  } else if (token === '(') {
    const header = scope.header?.kind === 'function' && scope.header;
    scopes.push({
      close: ')',
      control: CONTROL_PAREN_RE.test(previous),
      functionParams: header,
    });
    if (header) delete scope.header;
  } else if (token === '{') {
    const header = scope.header;
    // A TypeScript return annotation can contain braces before the function body.
    const typeLiteral = header?.kind === 'body' && /^[:<|&]$/.test(previous);
    const closesStatement =
      !typeLiteral &&
      (header?.declaration ??
        (statement ||
          previous === 'control' ||
          (startsLine &&
            scope.statements &&
            (previous === ')' || previous === 'return'))));
    const statements =
      !typeLiteral &&
      Boolean(
        closesStatement || header || previous === '=>' || previous === ')',
      );
    scopes.push({ close: '}', closesStatement, statements });
    if (header && !typeLiteral) delete scope.header;
    if (statements) state.previous = ';';
  } else if (token === '[') {
    scopes.push({ close: ']' });
  } else if (token === scope.close) {
    scopes.pop();
    if (scope.control) state.previous = 'control';
    if (scope.closesStatement) state.previous = ';';
    if (scope.functionParams)
      scopes.at(-1).header = { ...scope.functionParams, kind: 'body' };
  } else if (token === ';') {
    delete scope.header;
  }
}

function scanDiffLine(text, state, isJsx, classicScript, trace) {
  const templateBoundary = /(?:\\.|[^\\\x60$]|\$(?!\{))*(\x60|\$\{)/y;
  const quoteBoundary = {
    '"': /(?:\\.|[^"\\])*("|\\$)?/y,
    "'": /(?:\\.|[^'\\])*('|\\$)?/y,
  };
  let offset = 0;
  let hasComment = false;
  let snippet = '';
  let code = '';
  while (offset < text.length || state.block || state.quote) {
    if (state.block) {
      const end = text.indexOf('*/', offset);
      hasComment = true;
      if (end === -1) break;
      const commentStart = offset;
      offset = end + 2;
      if (state.block === 'jsx') {
        const closing = text.slice(offset).match(/^\s*\}/)?.[0];
        if (closing && state.scopes.at(-1).close === '}') {
          offset += closing.length;
          if (state.scopes.pop() === state.templates.at(-1)?.scope)
            state.templates.at(-1).scope = null;
        }
      }
      if (trace || state.preserveColumns)
        code += ' '.repeat(offset - commentStart);
      if (state.preserveColumns) snippet += ' '.repeat(offset - commentStart);
      state.block = null;
    }

    const template = state.templates.at(-1);
    if (state.quote) {
      const boundary = quoteBoundary[state.quote];
      boundary.lastIndex = offset;
      const [value, end] = boundary.exec(text);
      snippet += value;
      code += ' '.repeat(value.length);
      offset = boundary.lastIndex;
      if (end === state.quote) state.quote = null;
      else {
        // Only an escaped line ending carries a quoted string to the next line.
        if (end !== '\\') state.quote = null;
        break;
      }
    } else if (template?.scope === null) {
      templateBoundary.lastIndex = offset;
      const boundary = templateBoundary.exec(text);
      snippet += text.slice(
        offset,
        boundary ? templateBoundary.lastIndex : text.length,
      );
      code += ' '.repeat(
        (boundary ? templateBoundary.lastIndex : text.length) - offset,
      );
      if (!boundary) break;
      offset = templateBoundary.lastIndex;
      if (boundary[1] === '`') {
        state.templates.pop();
        if (trace && template.start !== undefined) {
          template.end = trace.offset + offset;
          trace.templates.push(template);
        }
        state.previous = 'literal';
      } else {
        if (trace) template.hole = trace.offset + offset - 2;
        template.scope = { close: '}' };
        state.scopes.push(template.scope);
        state.previous = '';
      }
    } else {
      const {
        start,
        token: matchedToken,
        literal,
      } = matchDiffToken(text, offset, state.previous, isJsx);
      let token = matchedToken;
      if (token === '<!--' || token === '-->') {
        const comment = classicScript && (token === '<!--' || !snippet.trim());
        if (comment) token = '//';
        else token = token === '<!--' ? '<' : '--';
      }
      if (token === '#!' && !snippet.trim()) token = '//';
      const spacing = text.slice(offset, start);
      snippet += spacing;
      code += spacing;
      if (token === '//') hasComment = true;
      if (!token || token === '//') break;
      offset = start + token.length;
      if (token === '/*') {
        const jsxComment = isJsx && snippet.trim() === '{';
        state.block = jsxComment ? 'jsx' : 'plain';
        if (state.preserveColumns) snippet += '  ';
        else snippet = jsxComment ? '' : `${snippet} `;
        if (trace || state.preserveColumns) code += '  ';
        else code = jsxComment ? '' : `${code} `;
      } else {
        const startsLine = !code.trim();
        snippet += token;
        if (token === '`') {
          state.templates.push({
            scope: null,
            ...(trace &&
              !template && {
                start: trace.offset + start,
                line: trace.line,
                holes: [],
              }),
          });
        }
        if (token === "'" || token === '"') state.quote = token;
        if (token === '}' && template?.scope === state.scopes.at(-1)) {
          if (template.holes)
            template.holes.push([template.hole, trace.offset + offset]);
          template.scope = null;
          state.scopes.pop();
          code += ' ';
        } else {
          const isLiteral = literal || state.quote || token === '`';
          // Mask literal text, retaining its width and a token for nonempty blocks.
          code += isLiteral ? '0'.padEnd(token.length) : token;
          updateDiffScope(state, token, isLiteral, startsLine);
        }
      }
    }
  }
  return {
    only: hasComment && !code.trim(),
    snippet: state.preserveColumns ? snippet.padEnd(text.length) : snippet,
    code: state.preserveColumns ? code.padEnd(text.length) : code,
  };
}

function parsePrDiff(diffText) {
  const files = [];
  if (!diffText || typeof diffText !== 'string') return files;
  const lines = diffText.split(/\r?\n/);
  let current = null;
  let leftLine = 0;
  let rightLine = 0;
  let inHunk = false;
  let leftLexer;
  let rightLexer;

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      inHunk = false;
      leftLexer = undefined;
      rightLexer = undefined;
      const match = line.match(/^diff --git\s+(\S+)\s+(\S+)/);
      const filePath = match ? normalizePath(match[2]) : '';
      current = {
        path: filePath,
        added: 0,
        deleted: 0,
        isNewFile: false,
        isDeletedFile: false,
        addedLines: [],
        hunkLines: [],
        lineSyntax: new Map(),
      };
      if (filePath) files.push(current);
    } else if (current) {
      if (!inHunk && line.startsWith('--- /dev/null')) {
        current.isNewFile = true;
      } else if (!inHunk && line.startsWith('+++ /dev/null')) {
        current.isDeletedFile = true;
      } else if (!inHunk && line.startsWith('+++ ')) {
        const rightPath = normalizePath(line.slice(4));
        if (rightPath && rightPath !== '/dev/null') {
          current.path = rightPath;
        }
      } else if (line.startsWith('@@ ')) {
        const hunkMatch = line.match(
          /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/,
        );
        inHunk = Boolean(hunkMatch);
        if (inHunk) {
          if (leftLine !== Number(hunkMatch[1])) leftLexer = undefined;
          if (rightLine !== Number(hunkMatch[2])) rightLexer = undefined;
          leftLine = Number(hunkMatch[1]);
          rightLine = Number(hunkMatch[2]);
          current.hunkLines.push(line);
        }
      } else if (inHunk && /^[+ -]/.test(line)) {
        const text = line.slice(1);
        // Shell globs can look like a block comment opener.
        const isJsSource = JS_SOURCE_FILE_RE.test(current.path);
        const isJsx = /\.[jt]sx$/i.test(current.path);
        if (isJsSource && !line.startsWith('+')) {
          leftLexer ??= createDiffLexer(isJsx);
          current.lineSyntax.set(`LEFT:${leftLine}`, [leftLexer(text)]);
        }
        if (isJsSource && !line.startsWith('-')) {
          rightLexer ??= createDiffLexer(isJsx);
          current.lineSyntax.set(`RIGHT:${rightLine}`, [rightLexer(text)]);
        }
        if (line.startsWith('+')) {
          current.added += 1;
          current.addedLines.push({ line: rightLine, text });
          current.hunkLines.push(`[head:${rightLine}] ${line}`);
          rightLine += 1;
        } else if (line.startsWith('-')) {
          current.deleted += 1;
          current.hunkLines.push(`[base:${leftLine}] ${line}`);
          leftLine += 1;
        } else if (line.startsWith(' ')) {
          current.hunkLines.push(`[head:${rightLine}] ${line}`);
          leftLine += 1;
          rightLine += 1;
        }
      }
    }
  }
  return files;
}

function detectPackageBucket(filePath) {
  if (filePath.startsWith('packages/shared/')) return 'shared';
  if (filePath.startsWith('packages/components/')) return 'components';
  if (filePath.startsWith('packages/core/')) return 'core';
  if (filePath.startsWith('packages/kit-bg/')) return 'kit-bg';
  if (filePath.startsWith('packages/kit/')) return 'kit';
  if (filePath.startsWith('apps/mobile/')) return 'apps/mobile';
  if (filePath.startsWith('apps/desktop/')) return 'apps/desktop';
  if (filePath.startsWith('apps/ext/')) return 'apps/ext';
  if (filePath.startsWith('apps/web/')) return 'apps/web';
  if (filePath.startsWith('.github/')) return '.github';
  if (filePath.startsWith('development/')) return 'development';
  return 'other';
}

function buildPlatformMatrix(changedFiles, repoRoot) {
  const groups = new Map();
  for (const file of changedFiles) {
    const match = file.match(PLATFORM_EXT_RE);
    if (match) {
      const stem = `${match[1]}${match[3]}`;
      const platform = match[2].toLowerCase();
      if (!groups.has(stem)) {
        groups.set(stem, { stem, platforms: new Set(), files: [] });
      }
      const entry = groups.get(stem);
      entry.platforms.add(platform);
      entry.files.push(file);
    }
  }

  const pairChecks = [
    ['ios', 'android'],
    ['android', 'ios'],
    ['native', 'web'],
    ['native', 'desktop'],
    ['web', 'native'],
    ['web', 'desktop'],
    ['desktop', 'web'],
    ['desktop', 'native'],
  ];

  const matrix = [];
  for (const entry of groups.values()) {
    const platforms = [...entry.platforms].toSorted();
    const missingSiblings = [];
    for (const [present, expected] of pairChecks) {
      if (entry.platforms.has(present) && !entry.platforms.has(expected)) {
        const match = entry.files[0].match(PLATFORM_EXT_RE);
        if (match) {
          const sibling = `${match[1]}.${expected}${match[3]}`;
          // Only report a missing sibling when a real checkout confirms it exists.
          if (repoRoot && fs.existsSync(path.join(repoRoot, sibling))) {
            missingSiblings.push(sibling);
          }
        }
      }
    }
    matrix.push({
      stem: entry.stem,
      platforms,
      files: entry.files,
      missingSiblings: uniq(missingSiblings),
      asymmetric: missingSiblings.length > 0,
    });
  }
  return matrix;
}

const RESTRICTED_PACKAGE_IMPORTS = [
  [
    'packages/kit-bg/',
    /['"]@onekeyhq\/(?:kit|components)(?:\/|['"])/,
    'kit-bg must not import kit or components',
  ],
  [
    'packages/shared/',
    /['"]@onekeyhq\/(?:components|core|kit-bg|kit)(?:\/|['"])/,
    'shared must not import other @onekeyhq packages',
  ],
  [
    'packages/components/',
    /['"]@onekeyhq\/(?:core|kit-bg|kit)(?:\/|['"])/,
    'components may only import shared',
  ],
];

function checkRestrictedImports(filePath, { code, snippet: lineText }) {
  // Repository lint rules explicitly allow `import type` from `@onekeyfe/hd-core`.
  if (
    !/^\s*import\s+type\b/.test(lineText) &&
    /^\s*import\b.*['"]@onekeyfe\/hd-core['"]|require\(\s*['"]@onekeyfe\/hd-core['"]\s*\)/.test(
      lineText,
    )
  ) {
    return 'Direct import of @onekeyfe/hd-core (must use CoreSDKLoader())';
  }
  if (
    (/\blocalDbInstance\b/.test(code) ||
      /['"`][^'"`]*\/localDbInstance(?:\.native)?(?:\.[jt]s)?['"`]/.test(
        lineText,
      )) &&
    !filePath.includes('dbs/local/')
  ) {
    return 'Direct reference to localDbInstance (must use localDb)';
  }
  const rule = RESTRICTED_PACKAGE_IMPORTS.find(
    ([folder, pattern]) =>
      filePath.startsWith(folder) && pattern.test(lineText),
  );
  return rule ? `Import hierarchy violation: ${rule[2]}` : null;
}

function createScanCoverage(repoRoot, headSha) {
  const gaps = new Map();

  return {
    repoRoot:
      typeof headSha === 'string' && /^[a-f0-9]{40}$/.test(headSha)
        ? repoRoot
        : null,
    headSha,
    recordGap(reason, file = null) {
      if (!gaps.has(reason)) gaps.set(reason, { paths: new Set() });
      const gap = gaps.get(reason);
      if (gap.paths.has(file)) return;
      if (gap.paths.size < MAX_SCAN_PATHS_PER_REASON) {
        gap.paths.add(file);
      } else {
        gap.truncated = true;
      }
    },
    finish(scriptSources) {
      const reasons = [];
      const scanAffectedPaths = new Set();
      for (const [reason, { paths, truncated }] of gaps) {
        reasons.push({
          reason,
          count: paths.size,
          ...(truncated && { truncated }),
        });
        for (const file of paths) scanAffectedPaths.add(file);
      }
      // A missing consumer or module can affect other files' injected scripts.
      if (
        [...scanAffectedPaths].some(
          (file) => !file || JS_SOURCE_FILE_RE.test(file),
        )
      ) {
        for (const [file, { source }] of scriptSources) {
          if (source.includes('`')) scanAffectedPaths.add(file);
        }
      }
      return {
        scanCoverage: {
          status: reasons.length ? 'incomplete' : 'complete',
          reasons: reasons.toSorted((a, b) => a.reason.localeCompare(b.reason)),
        },
        scanAffectedPaths,
      };
    },
  };
}

function readCommittedBlob(root, commitRef, relative) {
  let buf;
  try {
    buf = execFileSync(
      'git',
      ['cat-file', 'blob', `${commitRef}:${relative}`],
      {
        cwd: root,
        maxBuffer: MAX_FILE_BYTES + 64,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
  } catch (error) {
    return {
      reason:
        error.code === 'ENOBUFS' ? 'source_too_large' : 'source_read_failed',
    };
  }
  if (buf.length > MAX_FILE_BYTES) return { reason: 'source_too_large' };
  if (buf.includes(0)) return { reason: 'source_binary' };
  return { buf };
}

function matchingHeadLines(file, scan) {
  if (!validRelativePath(file.path)) {
    scan.recordGap('source_path_denied', file.path);
    return null;
  }
  if (!scan.repoRoot) {
    // A complete new-file patch provides the source even without a checkout.
    const range = file.hunkLines[0]?.match(/^@@ -0,0 \+1(?:,(\d+))? @@/);
    if (
      !file.isNewFile ||
      !range ||
      file.addedLines.length !== Number(range[1] ?? 1) ||
      file.hunkLines.length !== file.addedLines.length + 1
    ) {
      scan.recordGap('source_context_unavailable', file.path);
    }
    return null;
  }
  const { buf, reason } = readCommittedBlob(
    scan.repoRoot,
    scan.headSha,
    file.path,
  );
  if (reason) {
    scan.recordGap(reason, file.path);
    return null;
  }
  const lines = buf.toString('utf8').split(/\r?\n/);
  for (const segment of diffHeadSegments(file)) {
    if (
      !segment.lines.every(
        (text, index) => lines[segment.line + index - 1] === text,
      )
    ) {
      scan.recordGap('source_diff_mismatch', file.path);
      return null;
    }
  }
  return lines;
}

function* diffHeadSegments(file) {
  let line = 0;
  let lines = [];
  for (const entry of file.hunkLines) {
    const match = entry.match(/^\[head:(\d+)\] [ +](.*)$/s);
    if (match) {
      const nextLine = Number(match[1]);
      if (nextLine !== line + lines.length) {
        if (lines.length) yield { line, lines };
        line = nextLine;
        lines = [];
      }
      lines.push(match[2]);
    }
  }
  if (lines.length) yield { line, lines };
}

function decodeScriptAttribute(value) {
  // Only ASCII references can contribute to a JavaScript MIME type.
  const named = { Tab: '\t', NewLine: '\n', sol: '/', period: '.' };
  return value.replace(
    /&#(?:[xX]([\da-fA-F]+)|(\d+));?|&(Tab|NewLine|sol|period);/g,
    (entity, hex, decimal, name) => {
      if (name) return named[name];
      const point = hex ? Number.parseInt(hex, 16) : Number(decimal);
      return point > 0 && point < 128 ? String.fromCharCode(point) : entity;
    },
  );
}

function inlineScriptKind(tagAttributes) {
  const attrs = new Map();
  for (const [, name, quoted, singleQuoted, unquoted] of tagAttributes.matchAll(
    /([^ \t\n\f\r=/]+)(?:[ \t\n\f\r]*=[ \t\n\f\r]*(?:"([^"]*)"|'([^']*)'|([^ \t\n\f\r>]+)))?/g,
  )) {
    const key = name.toLowerCase();
    if (!attrs.has(key))
      attrs.set(key, quoted ?? singleQuoted ?? unquoted ?? '');
  }
  if (attrs.has('src')) return null;
  const language = attrs.get('language');
  const type = decodeScriptAttribute(
    attrs.get('type') ?? (language ? `text/${language}` : ''),
  )
    .replace(/^[ \t\n\f\r]+|[ \t\n\f\r]+$/g, '')
    .toLowerCase();
  if (type === 'module') return 'module';
  if (
    /^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:jscript|livescript|javascript1\.[0-5]))?$/.test(
      type,
    )
  )
    return 'classic';
  return null;
}

function newlineCount(text) {
  return text.match(/\n/g)?.length ?? 0;
}

function* inlineScriptSegments(source) {
  // Consume whole tags and comments before looking for script boundaries.
  const tags =
    /<(?:!--[\s\S]*?(?:--!?>|$)|(\/?)([a-z][\w:-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'">])*)>)/gi;
  const rawTextTags =
    /^(?:script|textarea|title|style|xmp|iframe|noembed|noframes|noscript)$/;
  let templateDepth = 0;
  let sourceOffset = 0;
  let line = 1;
  for (let tag = tags.exec(source); tag; tag = tags.exec(source)) {
    const [, closing, rawName, attributes] = tag;
    const name = rawName?.toLowerCase();
    if (name === 'template')
      templateDepth = Math.max(0, templateDepth + (closing ? -1 : 1));
    if (name === 'plaintext' && !closing) break;
    if (name && !closing && rawTextTags.test(name)) {
      const start = tags.lastIndex;
      const endTag = new RegExp(`</${name}(?=[\\s/>])[^>]*>`, 'gi');
      endTag.lastIndex = start;
      const end = endTag.exec(source);
      tags.lastIndex = end ? endTag.lastIndex : source.length;
      const kind =
        end &&
        name === 'script' &&
        !templateDepth &&
        inlineScriptKind(attributes);
      if (kind) {
        line += newlineCount(source.slice(sourceOffset, start));
        sourceOffset = start;
        const lines = source
          .slice(start, end.index)
          .split('\n')
          .map(createDiffLexer(false, kind === 'classic'));
        yield { line, lines };
      }
    }
  }
}

const SCRIPT_SINK =
  'injectedJavaScript(BeforeContentLoaded)?|injectJavaScript|executeJavaScript';
const SCRIPT_VALUE_RE = /^([\s(]*)(#|[$\w]+)(?:\s*(\())?/;
const SCRIPT_BINDING_RE =
  /\b(export\s+)?const\s+([$\w]+)(?:\s*:\s*[$\w.]+)?\s*=\s*/g;
const SCRIPT_FUNCTION_RE = /\b(export\s+)?function\s+([$\w]+)\s*\(/g;

function scriptStructure(source, file) {
  const templates = [];
  const scan = createDiffLexer(/\.[jt]sx$/i.test(file), false, templates);
  const masked = source
    .split('\n')
    .map((line) => scan(line).code.padEnd(line.length))
    .join('\n');
  const parts = [];
  let offset = 0;
  for (const template of templates) {
    const { start, end } = template;
    parts.push(masked.slice(offset, start), '#'.padEnd(end - start));
    offset = end;
  }
  parts.push(masked.slice(offset));
  return { code: parts.join(''), templates, source, file };
}

function scriptDelimiters(code) {
  const pairs = new Map();
  const scopes = [];
  const stack = [];
  const closing = { '(': ')', '{': '}', '[': ']' };
  for (const { 0: token, index } of code.matchAll(/[(){}[\]]/g)) {
    if (Object.hasOwn(closing, token)) {
      stack.push({ token, index });
    } else if (closing[stack.at(-1)?.token] === token) {
      const start = stack.pop().index;
      pairs.set(start, index);
      if (token === '}') scopes.push({ start, end: index });
    }
  }
  return { pairs, scopes };
}

function scriptArguments(code, pairs, start, end) {
  const args = [start];
  const punctuation = /[,([{]/g;
  punctuation.lastIndex = start;
  for (
    let match = punctuation.exec(code);
    match && match.index < end;
    match = punctuation.exec(code)
  ) {
    if (match[0] === ',') args.push(match.index + 1);
    else punctuation.lastIndex = (pairs.get(match.index) ?? match.index) + 1;
  }
  return args;
}

// Trace the expression forms used at WebView call sites. Unknown expressions
// and module specifiers do not provide evidence that a template is executed.
function scriptExpressionEnd(code, pairs, start) {
  const punctuation = /[,;()[\]{}\n]/g;
  punctuation.lastIndex = start;
  for (let match; (match = punctuation.exec(code));) {
    const { index, 0: token } = match;
    if (pairs.has(index)) {
      punctuation.lastIndex = pairs.get(index) + 1;
    } else if (token !== '\n') {
      return index;
    } else {
      // A line break can terminate a concise body through automatic semicolon
      // insertion. Delimited expressions and continued operators stay in it.
      const previous = code.slice(start, index).trimEnd().at(-1);
      const next = code.slice(index + 1).trimStart()[0];
      if (
        previous &&
        !/[.?=:!~+*/%&|^<>-]/.test(previous) &&
        !/[.([?=!+*/%&|^<>-]/.test(next ?? '')
      ) {
        return index;
      }
    }
  }
  return code.length;
}

function scriptArrows(code, pairs) {
  const openings = new Map([...pairs].map(([open, close]) => [close, open]));
  const arrows = new Map();
  for (const match of code.matchAll(
    /\)(?:\s*:\s*[$\w.]+)?\s*=>\s*|(?<![\w$.])([$\w]+)\s*=>\s*/g,
  )) {
    const name = match[1];
    const start = name ? match.index : openings.get(match.index);
    const body = match.index + match[0].length;
    const end = pairs.get(body);
    const block = code[body] === '{';
    if (start !== undefined && (!block || end !== undefined)) {
      arrows.set(start, {
        open: name ? undefined : start,
        close: match.index,
        param: name,
        body,
        block,
        end: block ? end : scriptExpressionEnd(code, pairs, body),
      });
    }
  }
  return arrows;
}

function scriptParameterNames(code, pairs, start, end) {
  const names = [];
  const pending = [[start, end]];
  // Destructuring and rest still shadow outer bindings, but receiving an
  // argument is insufficient evidence that any of its properties are injected.
  for (const [from, to] of pending) {
    const value =
      from + code.slice(from, to).match(/^\s*(?:\.\.\.\s*)?/)[0].length;
    const stop = pairs.get(value);
    if ((code[value] === '{' || code[value] === '[') && stop < to) {
      for (const part of scriptArguments(code, pairs, value + 1, stop)) {
        const member = part + code.slice(part, stop).match(/^\s*/)[0].length;
        const keyEnd =
          code[member] === '[' && code[value] === '{'
            ? pairs.get(member) + 1
            : member;
        const key =
          code[value] === '{'
            ? code.slice(keyEnd, stop).match(/^\s*(?:[$\w]+\s*)?:\s*/)
            : null;
        pending.push([key ? keyEnd + key[0].length : member, stop]);
      }
    } else {
      const name = code.slice(value, to).match(/^([$\w]+)\s*(?:[,=?]|$)/)?.[1];
      if (name) names.push(name);
    }
  }
  return names;
}

function scriptModule(structure) {
  const { code, source } = structure;
  const { pairs, scopes } = scriptDelimiters(code);
  const arrows = scriptArrows(code, pairs);
  const declarations = [];
  const bindings = new Map();
  const contains = ({ start, end }, point) => start < point && point < end;
  const bind = (
    name,
    index,
    binding,
    scope = scopes.find((range) => contains(range, index)),
  ) => {
    if (!bindings.has(name)) bindings.set(name, new Map());
    bindings.get(name).set(scope, binding);
  };
  const valueAt = (name, point) => {
    const values = bindings.get(name);
    if (!values) return undefined;
    const scope = scopes.find(
      (range) => values.has(range) && contains(range, point),
    );
    return values.get(scope);
  };

  for (const match of code.matchAll(SCRIPT_FUNCTION_RE)) {
    const open = match.index + match[0].length - 1;
    const close = pairs.get(open);
    const header =
      close === undefined
        ? undefined
        : code.slice(close + 1).match(/^\s*(?::\s*[$\w.]+\s*)?\{/)?.[0];
    const body = header ? close + header.length : undefined;
    const end = pairs.get(body);
    if (end !== undefined) {
      const declaration = { open, close, body, end, block: true };
      declarations.push(declaration);
      bind(match[2], match.index, { declaration, exported: Boolean(match[1]) });
    }
  }

  const functions = [...declarations, ...arrows.values()];
  for (const fn of functions) {
    fn.scope = { start: fn.open ?? fn.body - 1, end: fn.end };
    scopes.push(fn.scope);
  }
  scopes.sort((a, b) => b.start - a.start);
  const functionScopes = new Set(functions.map(({ scope }) => scope));

  for (const match of code.matchAll(SCRIPT_BINDING_RE)) {
    const value = match.index + match[0].length;
    const asyncPrefix = code.slice(value).match(/^async\s+/)?.[0].length ?? 0;
    const declaration = arrows.get(value + asyncPrefix);
    bind(match[2], match.index, {
      value: declaration ? undefined : value,
      declaration: asyncPrefix ? undefined : declaration,
      exported: Boolean(match[1]),
    });
  }

  for (const declaration of functions) {
    const { open, close, param, body, block, end, scope } = declaration;
    declaration.returns = block
      ? [
          ...code
            .slice(body + 1, end)
            .matchAll(/(?<![\w$.])return\b[ \t]*(?=[#($\w])/g),
        ]
          .map((match) => body + 1 + match.index + match[0].length)
          .filter(
            (point) =>
              scopes.find(
                (range) => functionScopes.has(range) && contains(range, point),
              ) === scope,
          )
      : [body];
    const args = param ? [body] : scriptArguments(code, pairs, open + 1, close);
    for (const [argument, start] of args.entries()) {
      const name =
        param ??
        code.slice(start, close).match(/^\s*([$\w]+)\s*(?:[:,=?]|$)/)?.[1];
      if (name) {
        bind(name, start, { parameter: { declaration, argument } }, scope);
      } else {
        for (const shadow of scriptParameterNames(code, pairs, start, close)) {
          bind(shadow, start, {}, scope);
        }
      }
    }
  }

  for (const match of code.matchAll(/\bimport\s+\{([^{}]+)\}\s+from\s+0/g)) {
    const start = match.index + match[0].length - 1;
    const specifier = source
      .slice(start)
      .match(/^['"](\.\.?\/[^'"\n]+)['"]/)?.[1];
    if (specifier) {
      for (const item of match[1].split(',')) {
        const imported = item.match(/^\s*([$\w]+)(?:\s+as\s+([$\w]+))?\s*$/);
        if (imported)
          bind(imported[2] ?? imported[1], match.index, {
            imported: imported[1],
            specifier,
          });
      }
    }
  }
  return { ...structure, pairs, arrows, valueAt };
}

function committedScriptConsumers(scan) {
  const { repoRoot, headSha } = scan;
  if (!repoRoot) {
    scan.recordGap('consumer_search_unavailable');
    return [];
  }
  const { error, status, stderr, stdout } = spawnSync(
    'git',
    [
      'grep',
      '-l',
      '-z',
      '-E',
      SCRIPT_SINK,
      headSha,
      '--',
      '*.js',
      '*.jsx',
      '*.ts',
      '*.tsx',
      '*.mjs',
      '*.cjs',
      '*.mts',
      '*.cts',
    ],
    { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  // Git can report an object error alongside other matches, or exit 1 with an error.
  if (error || stderr || (status !== 0 && status !== 1)) {
    scan.recordGap('consumer_search_failed');
  }
  if (error || status !== 0) return [];
  return stdout
    .split('\0')
    .map((entry) => entry.slice(headSha.length + 1))
    .filter(
      (file) =>
        validRelativePath(file) &&
        !TEST_FILE_RE.test(file) &&
        !GENERATED_DIFF_RE.test(file),
    );
}

function* wrapperArguments(module, { declaration, argument }) {
  const { code, pairs, valueAt } = module;
  for (const match of code.matchAll(/(?<![\w$.])([$\w]+)\s*\(/g)) {
    const start = match.index + match[0].length;
    const end = pairs.get(start - 1);
    if (
      start - 1 !== declaration.open &&
      end !== undefined &&
      valueAt(match[1], match.index)?.declaration === declaration
    ) {
      const arg = scriptArguments(code, pairs, start, end)[argument];
      if (arg !== undefined && arg < end) yield arg;
    }
  }
}

function importedScriptModule(loadModule, importer, specifier) {
  const target = path.posix.normalize(
    path.posix.join(path.posix.dirname(importer), specifier),
  );
  for (const suffix of [
    '',
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '/index.ts',
    '/index.tsx',
  ]) {
    const module = loadModule(target + suffix);
    if (module) return module;
  }
  return undefined;
}

function injectedTemplates(modules, loadModule) {
  const selected = new Map();
  const root = { visited: new Map() };
  const summaries = new Map();
  const pending = [];
  const follow = (module, offset, context = root) => {
    const { visited } = context;
    if (!visited.has(module)) visited.set(module, new Set());
    if (visited.get(module).has(offset)) return;
    visited.get(module).add(offset);
    pending.push([module, offset, context]);
  };

  const trace = (module, offset, context) => {
    const { code, pairs, arrows, templates, valueAt } = module;
    const expression = code.slice(offset);
    const memo = expression.match(
      /^\s*(?:React\.)?useMemo\s*\(\s*\(\s*\)\s*=>\s*(?:\{\s*return\s+)?/,
    );
    if (memo) {
      follow(module, offset + memo[0].length, context);
      return;
    }
    const value = SCRIPT_VALUE_RE.exec(expression);
    if (!value) return;

    const [, spacing, name, call] = value;
    if (
      arrows.has(offset + spacing.length) ||
      [...spacing.matchAll(/\(/g)].some(({ index }) =>
        arrows.has(offset + index),
      )
    )
      return;
    if (name === '#') {
      const template = templates.find(
        ({ start }) => start === offset + spacing.length,
      );
      if (template) {
        if (!selected.has(module.file)) selected.set(module.file, new Set());
        selected.get(module.file).add(template);
      }
      return;
    }

    let owner = module;
    const point = offset + spacing.length;
    let binding = valueAt(name, point);
    if (binding?.specifier) {
      owner = importedScriptModule(loadModule, module.file, binding.specifier);
      binding = owner?.valueAt(binding.imported, -1);
      if (!binding?.exported) return;
    }
    if (call && binding?.declaration) {
      const { declaration } = binding;
      const open = offset + value[0].length - 1;
      const end = pairs.get(open);
      if (end === undefined) return;
      // Trace each builder once. Replay only the parameters its returns use
      // when a new call reaches a sink, never arguments from unrelated calls.
      let summary = summaries.get(declaration);
      if (!summary) {
        summary = { visited: new Map(), callers: [], dependencies: [] };
        summaries.set(declaration, summary);
        for (const next of declaration.returns) follow(owner, next, summary);
      }
      const args = scriptArguments(code, pairs, open + 1, end);
      const resolve = (dependency) => {
        if (dependency.declaration === declaration) {
          const arg = args[dependency.argument];
          if (arg !== undefined && arg < end) follow(module, arg, context);
        } else {
          // A nested function may close over a parameter of its parent.
          follow(dependency.module, dependency.offset, context);
        }
      };
      summary.callers.push(resolve);
      for (const dependency of summary.dependencies) resolve(dependency);
    } else if (!call && binding?.value !== undefined) {
      follow(owner, binding.value, context);
    } else if (!call && binding?.parameter) {
      if (context !== root) {
        const dependency = { ...binding.parameter, module, offset };
        context.dependencies.push(dependency);
        for (const resolve of context.callers) resolve(dependency);
        return;
      }
      // The sink can be inside a wrapper itself, with no specific call in
      // the value trace. Only then look for callers of that binding.
      for (const arg of wrapperArguments(module, binding.parameter)) {
        follow(module, arg, context);
      }
    }
  };

  for (const module of modules.values()) {
    for (const match of module.code.matchAll(
      /\binjectedJavaScript(?:BeforeContentLoaded)?\s*=\s*\{|\.(?:injectJavaScript|executeJavaScript)\s*(?:\?\.)?\s*\(/g,
    )) {
      follow(module, match.index + match[0].length);
    }
  }
  // Tracing a value can append its dependencies to this queue.
  while (pending.length) {
    const [module, offset, context] = pending.pop();
    trace(module, offset, context);
  }
  return selected;
}

function scriptTemplateScanner(files, scan) {
  const changed = new Map();
  for (const file of files.filter(
    ({ path: name, addedLines }) =>
      JS_SOURCE_FILE_RE.test(name) && addedLines.length,
  )) {
    const lines = matchingHeadLines(file, scan);
    const prefix = lines ? null : diffHeadSegments(file).next().value;
    const source =
      lines?.join('\n') ?? (prefix?.line === 1 ? prefix.lines.join('\n') : '');
    changed.set(file.path, { lines, source });
  }
  const modules = new Map();
  if ([...changed.values()].some(({ source }) => source.includes('`'))) {
    for (const [file, { source }] of changed) {
      if (
        source.includes('`') ||
        /injectJavaScript|executeJavaScript|injectedJavaScript/.test(source)
      ) {
        modules.set(file, scriptModule(scriptStructure(source, file)));
      }
    }
  }

  const missing = new Set();
  let treeIndex;
  const loadModule = (file, required = false) => {
    if (modules.has(file)) return modules.get(file);
    if (
      missing.has(file) ||
      !JS_SOURCE_FILE_RE.test(file) ||
      !validRelativePath(file) ||
      TEST_FILE_RE.test(file) ||
      GENERATED_DIFF_RE.test(file)
    )
      return undefined;
    let source = changed.get(file)?.source;
    if (source === undefined) {
      if (!scan.repoRoot) {
        scan.recordGap('module_context_unavailable');
        return undefined;
      }
      const { buf, reason } = readCommittedBlob(
        scan.repoRoot,
        scan.headSha,
        file,
      );
      if (reason) {
        missing.add(file);
        // Relative imports try multiple suffixes. Check whether an unreadable
        // candidate is absent from the pinned tree before counting it as a gap.
        if (!required && reason === 'source_read_failed') {
          if (treeIndex === undefined) {
            treeIndex = loadCommittedTreeIndex(scan.repoRoot, scan.headSha);
          }
          if (treeIndex && !treeIndex.files.has(file)) return undefined;
        }
        scan.recordGap(reason, file);
        return undefined;
      }
      source = buf.toString('utf8').replaceAll('\r\n', '\n');
    }
    try {
      const module = scriptModule(scriptStructure(source, file));
      modules.set(file, module);
      return module;
    } catch {
      missing.add(file);
      scan.recordGap('module_analysis_failed', file);
      return undefined;
    }
  };

  // Search the pinned tree for consumers even when only an exported script changed.
  const needsConsumers = [...modules.values()].some(
    ({ code, templates }) =>
      templates.length && /\bexport\s+(?:const|function)\b/.test(code),
  );
  if (needsConsumers) {
    for (const file of committedScriptConsumers(scan)) loadModule(file, true);
  }
  return { changed, selected: injectedTemplates(modules, loadModule) };
}

function markInterpolatedLogs(lines, interpolations, startLine, addedLines) {
  if (!interpolations.length) return;
  const code = lines.map(({ code: text }) => text).join('\n');
  const snippet = lines.map(({ snippet: text }) => text).join('\n');
  const { pairs } = scriptDelimiters(code);
  const calls = new RegExp(`${LOG_CHANNEL_RE.source}\\s*\\(`, 'gi');
  let callLine = 0;
  let previous = 0;
  for (const match of code.matchAll(calls)) {
    callLine += newlineCount(code.slice(previous, match.index));
    previous = match.index;
    const open = match.index + match[0].length - 1;
    const close = pairs.get(open);
    // The placeholder survives in the snippet for arguments, including quoted
    // arguments. The lexer removes it from comments, even inside a call.
    for (const { offset, firstLine, fieldLine } of interpolations) {
      if (
        close !== undefined &&
        open < offset &&
        offset < close &&
        snippet[offset] === '0'
      ) {
        const anchor = [startLine + callLine, firstLine, fieldLine].find(
          (line) => addedLines.has(line),
        );
        if (anchor !== undefined) {
          lines[anchor - startLine].sensitiveInterpolation = true;
          break;
        }
      }
    }
  }
}

function injectedScriptSyntax(script, gaps) {
  const lines = script
    .split('\n')
    .map(createDiffLexer(false, true, null, true));
  if (!gaps.length) return lines;

  // Host expression newlines do not end a browser string or line comment.
  // Restore them after lexing so evidence still uses the host source lines.
  const restoreLines = (key) => {
    const text = lines.map((syntax) => syntax[key]).join('\n');
    const parts = [];
    let start = 0;
    for (const { end, newlines } of gaps) {
      parts.push(text.slice(start, end), '\n'.repeat(newlines));
      start = end;
    }
    parts.push(text.slice(start));
    return parts.join('').split('\n');
  };
  const snippets = restoreLines('snippet');
  return restoreLines('code').map((code, index) => ({
    code,
    snippet: snippets[index],
    only: !code.trim() && !snippets[index].trim(),
  }));
}

function* injectedScriptSegments(source, templates, addedLines) {
  const unescapeTemplateText = (text) => text.replace(/\\([`$\\])/g, '$1');
  for (const { start, end, line, holes } of templates) {
    let cursor = start + 1;
    let offset = 0;
    let sourceLine = line;
    const pieces = [];
    const interpolations = [];
    const gaps = [];
    let restoredNewlines = 0;
    for (const [from, to] of holes) {
      const text = unescapeTemplateText(source.slice(cursor, from));
      const expression = source.slice(from + 2, to - 1);
      sourceLine += newlineCount(text);
      const fieldLine = expression
        .split('\n')
        .map(createDiffLexer(false))
        .findIndex(({ snippet }) => SENSITIVE_FIELD_RE.test(snippet));
      if (fieldLine !== -1) {
        interpolations.push({
          offset: offset + text.length + restoredNewlines,
          firstLine: sourceLine,
          fieldLine: sourceLine + fieldLine,
        });
      }
      pieces.push(text, '0');
      offset += text.length + 1;
      const newlines = newlineCount(expression);
      if (newlines) gaps.push({ end: offset, newlines });
      sourceLine += newlines;
      restoredNewlines += newlines;
      cursor = to;
    }
    pieces.push(unescapeTemplateText(source.slice(cursor, end - 1)));
    const lines = injectedScriptSyntax(pieces.join(''), gaps);
    markInterpolatedLogs(lines, interpolations, line, addedLines);
    yield { line, lines };
  }
}

function nativeSourceSyntax(source, nestedComments) {
  const tokens =
    /\/\*|\/\/[^\n]*|"""[\s\S]*?(?:"""|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g;
  const commentTokens = nestedComments ? /\/\*|\*\//g : /\*\//g;
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  let commentDepth = 0;
  let offset = 0;
  const snippet = [];
  const code = [];
  while (offset < source.length) {
    const lexer = commentDepth ? commentTokens : tokens;
    lexer.lastIndex = offset;
    const match = lexer.exec(source);
    const gap = source.slice(offset, match?.index ?? source.length);
    snippet.push(commentDepth ? blank(gap) : gap);
    code.push(snippet.at(-1));
    if (!match) break;

    const [token] = match;
    const comment = commentDepth || token.startsWith('/');
    if (token === '/*') commentDepth += 1;
    if (token === '*/') commentDepth -= 1;
    snippet.push(comment ? blank(token) : token);
    code.push(comment ? blank(token) : `0${blank(token.slice(1))}`);
    offset = lexer.lastIndex;
  }
  const snippets = snippet.join('').split('\n');
  return code
    .join('')
    .split('\n')
    .map((text, index) => ({
      code: text,
      snippet: snippets[index],
      only: !text.trim(),
    }));
}

function* executableSegments(file, scan, scriptSource, templates) {
  if (!file.addedLines.length) return;
  if (JS_SOURCE_FILE_RE.test(file.path)) {
    // Diff hunks can start inside a template or block comment opened earlier.
    const source = scriptSource?.lines;
    if (source) {
      const scanLine = createDiffLexer(/\.[jt]sx$/i.test(file.path));
      yield { line: 1, lines: source.map(scanLine) };
    } else {
      for (const { line, lines } of diffHeadSegments(file)) {
        yield {
          line,
          lines: lines.map(
            (_, index) => file.lineSyntax.get(`RIGHT:${line + index}`)[0],
          ),
        };
      }
    }
    if (templates) {
      yield* injectedScriptSegments(
        scriptSource.source,
        templates,
        new Set(file.addedLines.map(({ line }) => line)),
      );
    }
  } else if (HTML_SOURCE_FILE_RE.test(file.path)) {
    const source = matchingHeadLines(file, scan);
    // Without the blob, only a contiguous prefix has a known HTML parsing state.
    const prefix = source ? null : diffHeadSegments(file).next().value;
    yield* inlineScriptSegments(
      source?.join('\n') ?? (prefix?.line === 1 ? prefix.lines.join('\n') : ''),
    );
  } else if (NATIVE_SOURCE_FILE_RE.test(file.path)) {
    const source = matchingHeadLines(file, scan);
    const segments = source
      ? [{ line: 1, lines: source }]
      : diffHeadSegments(file);
    for (const { line, lines } of segments) {
      yield {
        line,
        lines: nativeSourceSyntax(
          lines.join('\n'),
          /\.(?:kt|swift)$/i.test(file.path),
        ),
        native: true,
      };
    }
  }
}

function allowsDiffLine(file, side, line, text) {
  const syntax = file.lineSyntax.get(`${side}:${line}`);
  const looksLikeComment = COMMENT_LINE_RE.test(text.trimStart());
  return syntax
    ? syntax.some(
        ({ only, code }) => code.trim() || (!only && !looksLikeComment),
      )
    : !looksLikeComment;
}

function findSensitiveLog(code, snippet) {
  const channel = LOG_CHANNEL_RE.exec(code);
  return (
    channel &&
    SENSITIVE_FIELD_RE.test(snippet.slice(channel.index + channel[0].length))
  );
}

function checkExecutableLines(
  file,
  segments,
  { rawConsoleHits, silentCatchHits },
) {
  const addedLines = new Set(file.addedLines.map(({ line }) => line));
  const rawConsoleRestricted = isRawConsoleRestrictedFile(file.path);
  const catchLines = new Set();
  const consoleLines = new Map();
  const addedSyntax = new Map();
  for (const { line, lines, native = false } of segments) {
    const codeLines = lines.map((syntax, index) => {
      const currentLine = line + index;
      if (addedLines.has(currentLine)) {
        if (!addedSyntax.has(currentLine)) addedSyntax.set(currentLine, []);
        addedSyntax.get(currentLine).push(syntax);
        if (
          !native &&
          rawConsoleRestricted &&
          RAW_CONSOLE_RE.test(syntax.code) &&
          !consoleLines.has(currentLine)
        ) {
          consoleLines.set(currentLine, syntax.snippet.trim().slice(0, 120));
        }
      }
      return syntax.code;
    });

    const code = codeLines.join('\n');
    let offset = 0;
    let startLine = line;
    for (const match of code.matchAll(
      native ? NATIVE_EMPTY_CATCH_RE : SILENT_CATCH_RE,
    )) {
      startLine += newlineCount(code.slice(offset, match.index));
      offset = match.index;
      const endLine = startLine + newlineCount(match[0]);
      for (let changed = startLine; changed <= endLine; changed += 1) {
        if (addedLines.has(changed) && codeLines[changed - line].trim()) {
          catchLines.add(changed);
          break;
        }
      }
    }
  }
  for (const [line, snippet] of [...consoleLines].toSorted(
    ([a], [b]) => a - b,
  )) {
    rawConsoleHits.push({ file: file.path, line, snippet });
  }
  for (const line of catchLines)
    silentCatchHits.push({ file: file.path, line });
  for (const [line, syntax] of addedSyntax)
    file.lineSyntax.set(`RIGHT:${line}`, syntax);
}

const JS_FILE_SIGNALS = [
  ['asyncErrorFiles', ASYNC_ERROR_RE],
  ['expoOrThirdPartyWrapperFiles', EXPO_WRAPPER_RE],
  ['globalAtomFiles', GLOBAL_ATOM_RE],
  ['pollingOrFocusFiles', POLLING_FOCUS_RE],
];
const FILE_SIGNAL_RULES = [
  ...JS_FILE_SIGNALS.map(([signal, pattern]) => [
    signal,
    pattern,
    (file) => file.isJs,
  ]),
  [
    'uiThrowFiles',
    UI_THROW_RE,
    ({ isJs, path: file }) =>
      isJs &&
      (SHARED_COMPONENT_RE.test(file) ||
        /(?:validation|validator|schema|parser)/i.test(file)),
  ],
  [
    'singletonMutableStateFiles',
    SINGLETON_MUTABLE_RE,
    ({ isJs, path: file }) =>
      isJs && /(?:Service|Manager)[A-Za-z0-9]*\.[cm]?[jt]sx?$/.test(file),
  ],
  ['mmkvFiles', MMKV_DIFF_RE, (file) => file.isCode],
  [
    'securityBoundaryFiles',
    SECURITY_DIFF_RE,
    (file) => !DOC_FILE_RE.test(file.path),
  ],
];

// GitHub can omit a large patch while still returning its path and counts.
function missingSourcePatch(file, patch, meta) {
  if (
    TEST_FILE_RE.test(file) ||
    patch?.isDeletedFile ||
    meta?.status === 'removed' ||
    meta?.changeType === 'DELETED' ||
    (meta?.additions === 0 && meta?.deletions === 0)
  )
    return false;
  const source =
    JS_SOURCE_FILE_RE.test(file) ||
    NATIVE_SOURCE_FILE_RE.test(file) ||
    HTML_SOURCE_FILE_RE.test(file);
  return (
    source &&
    (!patch?.hunkLines.length ||
      patch.added < (meta?.additions ?? 0) ||
      patch.deleted < (meta?.deletions ?? 0))
  );
}

const JIRA_KEY_RE = /\bOK-\d+\b/gi;
const SYNC_OR_RELEASE_TITLE_RE =
  /^\s*(?:revert(?:(?:\([^)]+\))?:|\s+")|(?:chore|fix|ci)(?:\([^)]+\))?:\s*(?:sync\s+release\/|back[- ]?merge\b|release\s*#\d+|upgrade\s+app[- ]modules\b|bump\s+(?:(?:app\s+)?version\s+)?(?:to\s+)?v?\d+\.\d+\.\d+\b))/i;
const SHARED_VIEW_DOMAINS = new Set([
  'Components',
  'Common',
  'Developer',
  'Overlay',
  'Tab',
  'AssetSelector',
  'ChainSelector',
]);

function extractPrPuritySignals({
  title = '',
  body = '',
  changedFiles = [],
} = {}) {
  const titleStr = String(title || '');
  const jiraKeys = uniq(
    (`${titleStr}\n${body}`.match(JIRA_KEY_RE) || []).map((key) =>
      key.toUpperCase(),
    ),
  );
  const isSyncOrReleasePr =
    SYNC_OR_RELEASE_TITLE_RE.test(titleStr) ||
    /^This reverts commit [0-9a-f]{7,40}\b/im.test(body);
  const domainFiles = new Map();
  let sharedStakingFile;
  let sharedSwapFile;

  const productFiles = (changedFiles || [])
    .map(normalizePath)
    .filter((file) => file && !TEST_FILE_RE.test(file))
    .toSorted();
  for (const file of productFiles) {
    // Count product areas once across layers. Shared account/network services
    // alone are not evidence of a separate feature.
    const viewPath = file.match(/^packages\/kit\/src\/views\/([^/]+)\/(.+)$/);
    const [, view, viewFile = ''] = viewPath || [];
    const service = file.match(
      /^packages\/kit-bg\/src\/services\/Service(Swap|Market(?:V2|WS)?|Staking|WebviewPerp|HyperLiquid|Discovery|FiatCrypto)(?=[./])/,
    )?.[1];
    const domain = (view || service)
      ?.replace(/^(?:WebviewPerp|HyperLiquid|PerpTrade)$/, 'Perp')
      .replace(/^Market(?:V2|WS)$/, 'Market')
      .replace(/^Staking$/, 'Earn');
    if (
      service === 'Staking' ||
      (view === 'Staking' &&
        (/^(?:components|utils)\//.test(viewFile) ||
          /^hooks\/(?:useBorrowApiParams|useCommittedEarnScopeGuard|useEarnAccount|useUtilsHooks)(?=[./]|$)/.test(
            viewFile,
          )))
    ) {
      sharedStakingFile ??= file;
    } else if (
      view === 'Swap' &&
      /^components\/(?:SwapPopularTokenGroup|SwapTokenContractLookupSuggestions|SwapTokenSelectorDesktop)(?=[./]|$)/.test(
        viewFile,
      )
    ) {
      sharedSwapFile ??= file;
    } else if (
      domain &&
      !SHARED_VIEW_DOMAINS.has(domain) &&
      !domainFiles.has(domain)
    ) {
      domainFiles.set(domain, file);
    }
  }

  // Borrow and Earn reuse Staking internals. Earn also reuses the token
  // selector UI, while Swap screens and services still count independently.
  if (
    sharedStakingFile &&
    !domainFiles.has('Borrow') &&
    !domainFiles.has('Earn')
  ) {
    domainFiles.set('Earn', sharedStakingFile);
  }
  if (sharedSwapFile && !domainFiles.has('Earn') && !domainFiles.has('Swap')) {
    domainFiles.set('Swap', sharedSwapFile);
  }
  const featureDomains = [...domainFiles.keys()].toSorted();
  const sampleFiles = featureDomains
    .slice(0, 10)
    .map((domain) => domainFiles.get(domain));
  return {
    jiraKeys,
    featureDomains,
    sampleFiles,
    isSyncOrReleasePr,
  };
}

function extractArchFacts(prContext, { repoRoot = null } = {}) {
  const diffFiles = parsePrDiff(prContext.diffText || '');
  const contextFiles = new Map();
  for (const item of Array.isArray(prContext.files) ? prContext.files : []) {
    const file = normalizePath(typeof item === 'string' ? item : item?.path);
    if (file) contextFiles.set(file, item);
  }
  const patches = new Map(diffFiles.map((file) => [file.path, file]));
  const changedFiles = uniq([...patches.keys(), ...contextFiles.keys()]);
  const addedFiles = diffFiles
    .filter((file) => file.isNewFile)
    .map((file) => file.path);
  const deletedFiles = diffFiles
    .filter((file) => file.isDeletedFile)
    .map((file) => file.path);

  const productionFiles = diffFiles.filter(
    ({ path: file }) => !TEST_FILE_RE.test(file),
  );
  const sumAdditions = (files) =>
    files.reduce((total, file) => total + file.added, 0);
  const additions = sumAdditions(diffFiles);
  const prodAdditions = sumAdditions(productionFiles);
  const deletions = diffFiles.reduce((total, file) => total + file.deleted, 0);

  const hits = {
    rawConsoleHits: [],
    sensitiveLogHits: [],
    restrictedImportHits: [],
    silentCatchHits: [],
  };
  const deadStubFiles = [];
  const fileSignals = new Map(
    FILE_SIGNAL_RULES.map(([signal]) => [signal, new Set()]),
  );
  const scan = createScanCoverage(
    repoRoot,
    prContext.headRefOid ?? prContext.headSha,
  );
  for (const file of changedFiles) {
    if (missingSourcePatch(file, patches.get(file), contextFiles.get(file))) {
      scan.recordGap('source_patch_missing', file);
    }
  }
  const { changed: scriptSources, selected } = scriptTemplateScanner(
    productionFiles,
    scan,
  );

  for (const file of productionFiles) {
    const filePath = file.path;
    const isJsSource = JS_SOURCE_FILE_RE.test(filePath);
    const isNativeSource = NATIVE_SOURCE_FILE_RE.test(filePath);
    const isHtmlSource = HTML_SOURCE_FILE_RE.test(filePath);
    const isCodeSource = isJsSource || isNativeSource;

    if (
      isJsSource &&
      file.deleted >= 15 &&
      file.added > 0 &&
      file.added <= 4 &&
      file.addedLines.every((entry) =>
        /^\s*(?:return\s*(?:null|undefined|false)?;|export\s+(?:function|const)|\}|\s*)$/.test(
          entry.text,
        ),
      )
    ) {
      deadStubFiles.push(filePath);
    }

    if (isCodeSource || isHtmlSource) {
      checkExecutableLines(
        file,
        executableSegments(
          file,
          scan,
          scriptSources.get(filePath),
          selected.get(filePath),
        ),
        hits,
      );
    }

    const fileType = { path: filePath, isJs: isJsSource, isCode: isCodeSource };
    const lineRules = FILE_SIGNAL_RULES.filter(([, , applies]) =>
      applies(fileType),
    );
    const changedCode = file.addedLines.filter(({ line, text }) =>
      allowsDiffLine(file, 'RIGHT', line, text),
    );
    for (const { line, text } of changedCode) {
      const syntax = file.lineSyntax.get(`RIGHT:${line}`);
      const restricted =
        isJsSource && checkRestrictedImports(filePath, syntax[0]);
      if (restricted)
        hits.restrictedImportHits.push({
          file: filePath,
          line,
          reason: restricted,
        });
      if (
        (isCodeSource || isHtmlSource) &&
        (syntax
          ? syntax.some(
              ({ code, snippet, sensitiveInterpolation }) =>
                sensitiveInterpolation || findSensitiveLog(code, snippet),
            )
          : findSensitiveLog(text, text))
      ) {
        hits.sensitiveLogHits.push({
          file: filePath,
          line,
          snippet: text.trim().slice(0, 120),
        });
      }
      for (const [signal, pattern] of lineRules) {
        if (pattern.test(text)) fileSignals.get(signal).add(filePath);
      }
    }
  }

  const packages = uniq(changedFiles.map(detectPackageBucket));
  const boundaries = {
    sharedComponents: changedFiles.filter((file) =>
      SHARED_COMPONENT_RE.test(file),
    ),
    buildConfig: changedFiles.filter((file) => BUILD_CONFIG_RE.test(file)),
    storage: changedFiles.filter((file) => STORAGE_FILE_RE.test(file)),
    coreCrypto: changedFiles.filter((file) => CORE_CRYPTO_RE.test(file)),
  };

  const platformMatrix = buildPlatformMatrix(changedFiles, repoRoot);
  const prPurity = extractPrPuritySignals({
    title: prContext.title,
    body: prContext.body,
    changedFiles,
  });

  const facts = {
    prNumber: prContext.number ?? prContext.prNumber ?? null,
    headSha: prContext.headRefOid ?? prContext.headSha ?? null,
    baseSha: prContext.baseRefOid ?? prContext.baseSha ?? null,
    title: String(prContext.title || ''),
    body: String(prContext.body || '').slice(0, 2000),
    changedFiles,
    addedFiles,
    deletedFiles,
    additions,
    deletions,
    prodAdditions,
    testAdditions: additions - prodAdditions,
    packages,
    boundaries,
    platformMatrix,
    prPurity,
    diffFiles,
    ...scan.finish(scriptSources),
    signals: {
      ...hits,
      ...Object.fromEntries(
        Object.entries(hits).map(([signal, entries]) => [
          signal.replace(/Hits$/, 'Files'),
          uniq(entries.map(({ file }) => file)),
        ]),
      ),
      deadStubFiles: uniq(deadStubFiles),
      ...Object.fromEntries(
        [...fileSignals].map(([signal, files]) => [signal, [...files]]),
      ),
    },
  };

  return facts;
}

// Read-only committed-tree repository tools for Layer B (fail-closed)
// ---------------------------------------------------------------------------

function loadCommittedTreeIndex(root, commitRef) {
  try {
    const raw = execFileSync(
      'git',
      ['ls-tree', '-r', '-z', '--name-only', commitRef],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    const files = new Set();
    const dirEntries = new Map();
    const addDirEntry = (dir, name) => {
      if (!dirEntries.has(dir)) dirEntries.set(dir, new Set());
      dirEntries.get(dir).add(name);
    };
    for (const rel of raw.split('\0')) {
      if (rel && validRelativePath(rel)) {
        files.add(rel);
        const parts = rel.split('/');
        for (let i = 0; i < parts.length; i += 1) {
          const parent = i === 0 ? '.' : parts.slice(0, i).join('/');
          const entryName = i < parts.length - 1 ? `${parts[i]}/` : parts[i];
          addDirEntry(parent, entryName);
        }
      }
    }
    return { commitRef, files, dirEntries };
  } catch {
    return null;
  }
}

function createRepoTools(
  repoRoot,
  { commitRef = 'HEAD', diffFiles = [] } = {},
) {
  let root;
  try {
    root = fs.realpathSync(repoRoot);
  } catch {
    return null;
  }
  // Serve reads/searches/listings strictly from the committed PR tree so
  // untracked local credentials (e.g. config.local.json) can never be exposed
  // to the model. Fail closed (disable tools) if Git tree indexing fails.
  const committedTree = loadCommittedTreeIndex(root, commitRef);
  if (!committedTree) return null;
  const diffsByPath = new Map(
    diffFiles.map((file) => [file.path, file.hunkLines]),
  );
  const inspectedFiles = new Map();
  const inspectedSearches = new Map();
  const inspectedDirs = new Map();

  function normalizeRepoRelative(relative) {
    if (!validRelativePath(relative)) throw new Error('Path denied');
    const norm = path.posix.normalize(relative);
    if (norm === '..' || norm.startsWith('../') || norm.startsWith('/')) {
      throw new Error('Path denied');
    }
    return norm;
  }

  function readCommittedBuffer(relative) {
    const rel = normalizeRepoRelative(relative);
    if (!committedTree.files.has(rel)) throw new Error('Path denied');
    const { buf } = readCommittedBlob(root, committedTree.commitRef, rel);
    if (!buf) throw new Error('File unavailable');
    return { rel, buf };
  }

  function readCommittedLines(relative) {
    const { rel, buf } = readCommittedBuffer(relative);
    if (!diffsByPath.has(rel) && inspectedFiles.size < 40) {
      inspectedFiles.set(rel, sha256(buf));
    }
    const lines = buf.toString('utf8').split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    return lines;
  }

  function normalizeSearchGlob(glob) {
    if (!glob) return null;
    const normalized = path.posix.normalize(glob);
    return normalized === '.' ? null : normalized;
  }

  function matchesSearchGlob(rel, glob) {
    if (!glob) return true;
    return glob.includes('/')
      ? path.matchesGlob(rel, glob)
      : path.matchesGlob(path.posix.basename(rel), glob);
  }

  function gitPathFilterForGlob(glob) {
    if (!glob) return null;
    // Git :(glob) does not expand {a,b} brace patterns; narrow git grep to the
    // literal directory prefix (if any) and let matchesSearchGlob filter hits.
    if (/[{}]/.test(glob)) {
      const metaIndex = glob.search(/[*?[{]/);
      const literalPrefix = metaIndex === -1 ? glob : glob.slice(0, metaIndex);
      const slashIndex = literalPrefix.lastIndexOf('/');
      const dirPrefix =
        slashIndex > 0 ? literalPrefix.slice(0, slashIndex) : '';
      return dirPrefix ? `:(literal)${dirPrefix}` : null;
    }
    const gitGlob = glob.includes('/') ? glob : `**/${glob}`;
    return `:(glob)${gitGlob}`;
  }

  function searchCommittedTree(query, rawGlob, signal) {
    const glob = normalizeSearchGlob(rawGlob);
    const args = [
      'grep',
      '-n',
      '-F',
      '-I',
      '--null',
      '--',
      query,
      committedTree.commitRef,
    ];
    const pathFilter = gitPathFilterForGlob(glob);
    if (pathFilter) {
      args.push('--', pathFilter);
    }
    return new Promise((resolve, reject) => {
      const child = spawn('git', args, {
        cwd: root,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const prefix = `${committedTree.commitRef}:`;
      const lines = [];
      let buffer = '';
      let settled = false;
      let stoppedEarly = false;

      const finish = (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      };
      const fail = (err) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      };
      const onAbort = () => {
        child.kill('SIGTERM');
        fail(signal.reason || new Error('Aborted'));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });

      const consumeLine = (rawLine) => {
        if (!rawLine || lines.length >= 30) return;
        const firstNul = rawLine.indexOf('\0');
        if (firstNul <= 0) return;
        let rel = rawLine.slice(0, firstNul);
        if (rel.startsWith(prefix)) rel = rel.slice(prefix.length);
        if (!committedTree.files.has(rel) || !matchesSearchGlob(rel, glob)) {
          return;
        }
        const secondNul = rawLine.indexOf('\0', firstNul + 1);
        const formatted =
          secondNul > firstNul
            ? `${rel}:${rawLine.slice(firstNul + 1, secondNul)}: ${rawLine.slice(secondNul + 1)}`
            : `${rel}:${rawLine.slice(firstNul + 1)}`;
        lines.push(formatted);
        if (lines.length >= 30) {
          stoppedEarly = true;
          child.kill('SIGTERM');
        }
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        if (stoppedEarly) return;
        buffer += chunk;
        let nl = buffer.indexOf('\n');
        while (nl !== -1) {
          consumeLine(buffer.slice(0, nl).replace(/\r$/, ''));
          buffer = buffer.slice(nl + 1);
          if (stoppedEarly) break;
          nl = buffer.indexOf('\n');
        }
      });
      child.on('error', () => finish('No matches'));
      child.on('close', () => {
        if (!stoppedEarly && buffer) {
          consumeLine(buffer.replace(/\r$/, ''));
        }
        finish(
          lines.length > 0
            ? truncateBytes(lines.join('\n'), MAX_TOOL_BYTES)
            : 'No matches',
        );
      });
    });
  }

  return {
    async call(name, args, signal) {
      try {
        signal.throwIfAborted();
        if (name === 'read_file_lines' || name === 'read_pr_diff') {
          const { startLine, endLine } = args;
          if (
            !Number.isSafeInteger(startLine) ||
            !Number.isSafeInteger(endLine) ||
            startLine < 1 ||
            endLine < startLine
          ) {
            return 'Invalid line range';
          }
          const lines =
            name === 'read_pr_diff'
              ? diffsByPath.get(normalizeRepoRelative(args.path))
              : readCommittedLines(args.path);
          if (!lines) return 'File diff unavailable';
          const end = Math.min(endLine, lines.length, startLine + 159);
          return truncateBytes(
            lines
              .slice(startLine - 1, end)
              .map((line, index) => `${startLine + index}: ${line}`)
              .join('\n'),
            MAX_TOOL_BYTES,
          );
        }
        if (name === 'search_code') {
          const { query, glob } = args;
          if (
            typeof query !== 'string' ||
            !query.trim() ||
            query.length > 200 ||
            query.includes('\0') ||
            /[\r\n]/.test(query) ||
            (glob !== null && (!validRelativePath(glob) || glob.length > 200))
          ) {
            return 'Invalid query or glob';
          }
          const result = await searchCommittedTree(query, glob, signal);
          const searchKey = JSON.stringify([query, glob]);
          if (inspectedSearches.size < 20) {
            inspectedSearches.set(searchKey, {
              kind: 'search',
              query,
              glob,
              resultHash: sha256(result),
            });
          }
          return result;
        }
        if (name === 'list_dir') {
          const dirKey =
            normalizeRepoRelative(args.path).replace(/\/+$/, '') || '.';
          const entries = committedTree.dirEntries.get(dirKey);
          if (!entries) return 'Path denied or unavailable';
          const listing = truncateBytes(
            [...entries].toSorted().join('\n'),
            MAX_TOOL_BYTES,
          );
          if (inspectedDirs.size < 20) {
            inspectedDirs.set(dirKey, sha256(listing));
          }
          return listing;
        }
      } catch {
        return 'Path denied or unavailable';
      }
      return 'Unknown tool';
    },
    getInspectedContext() {
      const entries = [];
      for (const [filePath, digest] of inspectedFiles.entries()) {
        entries.push({ kind: 'file', path: filePath, sha256: digest });
      }
      for (const entry of inspectedSearches.values()) {
        entries.push(entry);
      }
      for (const [dirPath, digest] of inspectedDirs.entries()) {
        entries.push({ kind: 'dir', path: dirPath, resultHash: digest });
      }
      return entries;
    },
    async verifyInspectedContext(entries, signal) {
      if (!Array.isArray(entries) || entries.length === 0) return true;
      for (const entry of entries) {
        try {
          if (entry.kind === 'file') {
            const { buf } = readCommittedBuffer(entry.path);
            if (sha256(buf) !== entry.sha256) return false;
          } else if (entry.kind === 'search') {
            const result = await searchCommittedTree(
              entry.query,
              entry.glob ?? null,
              signal,
            );
            if (sha256(result) !== entry.resultHash) return false;
          } else if (entry.kind === 'dir') {
            const dirKey =
              normalizeRepoRelative(entry.path).replace(/\/+$/, '') || '.';
            const dirSet = committedTree.dirEntries.get(dirKey);
            if (!dirSet) return false;
            const listing = truncateBytes(
              [...dirSet].toSorted().join('\n'),
              MAX_TOOL_BYTES,
            );
            if (sha256(listing) !== entry.resultHash) return false;
          } else {
            return false;
          }
        } catch {
          return false;
        }
      }
      return true;
    },
  };
}

module.exports = {
  GENERATED_DIFF_RE,
  uniq,
  normalizePath,
  truncateBytes,
  sha256,
  parsePrDiff,
  allowsDiffLine,
  extractPrPuritySignals,
  extractArchFacts,
  createRepoTools,
};
