/* eslint-disable onekey/no-raw-error */
// cspell:ignore lavamoat
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const parser = require('@babel/parser');

const {
  CHROMIUM_BASELINE_LABEL,
  CHROMIUM_BASELINE_VERSION,
} = require('./browser-compat-baseline');

const DEFAULT_CHROMIUM_BASELINE = 67;
const buildDir = path.resolve(__dirname, '../web-build');
const unsupportedNodeTypes = new Set([
  'ClassAccessorProperty',
  'ClassPrivateMethod',
  'DecimalLiteral',
  'ModuleExpression',
  'RecordExpression',
  'StaticBlock',
  'TupleExpression',
]);
const chromium67OnlyUnsupportedNodeTypes = new Set([
  'ClassPrivateProperty',
  'ClassProperty',
  'ExportNamespaceSpecifier',
  'OptionalCallExpression',
  'OptionalMemberExpression',
  'PrivateName',
]);
const unsupportedAssignmentOperators = new Set(['&&=', '||=', '??=']);
const functionNodeTypes = new Set([
  'ArrowFunctionExpression',
  'ClassMethod',
  'ClassPrivateMethod',
  'FunctionDeclaration',
  'FunctionExpression',
  'ObjectMethod',
]);
const ignoredTraversalKeys = new Set([
  'comments',
  'end',
  'errors',
  'extra',
  'loc',
  'start',
  'tokens',
]);

function collectJavaScriptFiles(directoryPath) {
  return fs
    .readdirSync(directoryPath, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directoryPath, entry.name);
      if (entry.isDirectory()) {
        return collectJavaScriptFiles(entryPath);
      }
      return entry.isFile() && entry.name.endsWith('.js') ? [entryPath] : [];
    });
}

function getUnsupportedReason(
  node,
  functionDepth,
  baseline = DEFAULT_CHROMIUM_BASELINE,
) {
  if (unsupportedNodeTypes.has(node.type)) {
    return node.type;
  }
  if (
    baseline < CHROMIUM_BASELINE_VERSION &&
    chromium67OnlyUnsupportedNodeTypes.has(node.type)
  ) {
    return node.type;
  }
  if (node.type === 'AwaitExpression' && functionDepth === 0) {
    return 'top-level await';
  }
  if (
    [
      'ExportAllDeclaration',
      'ExportNamedDeclaration',
      'ImportDeclaration',
    ].includes(node.type) &&
    ((node.attributes?.length ?? 0) > 0 || (node.assertions?.length ?? 0) > 0)
  ) {
    return 'import attributes';
  }
  if (
    node.type === 'CallExpression' &&
    node.callee?.type === 'Import' &&
    node.arguments.length > 1
  ) {
    return 'dynamic import attributes';
  }
  if (
    node.type === 'AssignmentExpression' &&
    unsupportedAssignmentOperators.has(node.operator)
  ) {
    return `assignment operator ${node.operator}`;
  }
  if (
    baseline < CHROMIUM_BASELINE_VERSION &&
    node.type === 'LogicalExpression' &&
    node.operator === '??'
  ) {
    return 'nullish coalescing';
  }
  if (
    baseline < CHROMIUM_BASELINE_VERSION &&
    (node.type === 'NumericLiteral' || node.type === 'BigIntLiteral') &&
    node.extra?.raw?.includes('_')
  ) {
    return 'numeric separator';
  }
  if (
    node.type === 'RegExpLiteral' &&
    (node.flags.includes('d') || node.flags.includes('v'))
  ) {
    return `regular expression flag ${node.flags}`;
  }
  return undefined;
}

function findUnsupportedSyntax(
  node,
  filePath,
  failures,
  functionDepth = 0,
  baseline = DEFAULT_CHROMIUM_BASELINE,
) {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item) =>
      findUnsupportedSyntax(item, filePath, failures, functionDepth, baseline),
    );
    return;
  }
  if (typeof node.type === 'string') {
    const reason = getUnsupportedReason(node, functionDepth, baseline);
    if (reason) {
      failures.push({
        filePath,
        reason,
        line: node.loc?.start.line ?? 0,
        column: node.loc?.start.column ?? 0,
      });
    }
  }
  const childFunctionDepth = functionNodeTypes.has(node.type)
    ? functionDepth + 1
    : functionDepth;
  Object.entries(node).forEach(([key, value]) => {
    if (!ignoredTraversalKeys.has(key)) {
      findUnsupportedSyntax(
        value,
        filePath,
        failures,
        childFunctionDepth,
        baseline,
      );
    }
  });
}

function getScriptAttribute(attributes, name) {
  const match = attributes.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'),
  );
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function inspectJavaScript(
  source,
  filePath,
  failures,
  { baseline = DEFAULT_CHROMIUM_BASELINE } = {},
) {
  try {
    const ast = parser.parse(source, {
      sourceType: 'unambiguous',
    });
    findUnsupportedSyntax(ast, filePath, failures, 0, baseline);
  } catch (error) {
    failures.push({
      filePath,
      reason: `parse error: ${error.message}`,
      line: error.loc?.line ?? 0,
      column: error.loc?.column ?? 0,
    });
  }
}

function isHtmlTagNameBoundary(character) {
  return (
    character === undefined ||
    character === '>' ||
    character === '/' ||
    character.trim() === ''
  );
}

function findHtmlTagStart(html, tagPrefix, fromIndex) {
  let tagStart = html.indexOf(tagPrefix, fromIndex);
  while (tagStart !== -1) {
    if (isHtmlTagNameBoundary(html[tagStart + tagPrefix.length])) {
      return tagStart;
    }
    tagStart = html.indexOf(tagPrefix, tagStart + tagPrefix.length);
  }
  return -1;
}

function findOpeningTagEnd(html, tagStart) {
  let quote;
  for (let index = tagStart; index < html.length; index += 1) {
    const character = html[index];
    if (quote) {
      if (character === quote) {
        quote = undefined;
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '>') {
      return index;
    }
  }
  return -1;
}

function extractHtmlScripts(html) {
  const normalizedHtml = html.toLowerCase();
  const openingTagPrefix = '<script';
  const closingTagPrefix = '</script';
  const scripts = [];
  let cursor = 0;

  while (cursor < html.length) {
    const openingTagStart = findHtmlTagStart(
      normalizedHtml,
      openingTagPrefix,
      cursor,
    );
    if (openingTagStart === -1) {
      break;
    }
    const openingTagEnd = findOpeningTagEnd(html, openingTagStart);
    if (openingTagEnd === -1) {
      throw new Error(`Unterminated script opening tag at ${openingTagStart}`);
    }
    const closingTagStart = findHtmlTagStart(
      normalizedHtml,
      closingTagPrefix,
      openingTagEnd + 1,
    );
    if (closingTagStart === -1) {
      throw new Error(`Missing script end tag at ${openingTagStart}`);
    }
    const closingTagEnd = html.indexOf(
      '>',
      closingTagStart + closingTagPrefix.length,
    );
    if (closingTagEnd === -1) {
      throw new Error(`Unterminated script end tag at ${closingTagStart}`);
    }
    scripts.push({
      attributes: html.slice(
        openingTagStart + openingTagPrefix.length,
        openingTagEnd,
      ),
      source: html.slice(openingTagEnd + 1, closingTagStart),
    });
    cursor = closingTagEnd + 1;
  }

  return scripts;
}

function inspectHtmlScripts(
  failures,
  {
    baseline = DEFAULT_CHROMIUM_BASELINE,
    protectedCandidate = false,
    targetBuildDir = buildDir,
  } = {},
) {
  const html = fs.readFileSync(path.join(targetBuildDir, 'index.html'), 'utf8');
  const scripts = extractHtmlScripts(html);
  const entryScripts = scripts.filter((script) =>
    getScriptAttribute(script.attributes, 'src'),
  );
  const expectedSources = protectedCandidate
    ? ['lavamoat-runtime', 'web-embed-sentry', 'main'].map(
        (name) => new RegExp(`^\\./${name}\\.[a-f0-9]{10}\\.bundle\\.js$`),
      )
    : [
        /^\.\/release-meta\.js$/,
        /^\.\/web-embed\.runtime\./,
        /^\.\/web-embed\.vendor\./,
        /^\.\/web-embed\.sentry\./,
        /^\.\/web-embed\.main\./,
      ];
  if (entryScripts.length !== expectedSources.length) {
    throw new Error(
      protectedCandidate
        ? `Expected ${expectedSources.length} protected web-embed entry scripts, found ${entryScripts.length}`
        : `Expected release metadata, runtime, vendor and two web-embed entry scripts, found ${entryScripts.length}`,
    );
  }
  entryScripts.forEach((script, index) => {
    const source = getScriptAttribute(script.attributes, 'src');
    const type = getScriptAttribute(script.attributes, 'type');
    if (!source || !expectedSources[index].test(source)) {
      throw new Error(
        protectedCandidate
          ? `Protected web-embed entry script ${index} has an invalid relative URL or order: ${source}`
          : `Web-embed scripts must load in release metadata, runtime, vendor, Sentry and main order: ${source}`,
      );
    }
    if (type?.toLowerCase() === 'module') {
      throw new Error(
        `Web-embed entry scripts must be classic scripts: ${source}`,
      );
    }
    const scriptFilePath = path.resolve(targetBuildDir, source);
    if (!fs.existsSync(scriptFilePath)) {
      throw new Error(`Web-embed entry script is missing: ${source}`);
    }
    if (protectedCandidate) {
      const integrity = getScriptAttribute(script.attributes, 'integrity');
      const sriMatch = integrity?.match(/^sha(256|384|512)-([A-Za-z0-9+/=]+)$/);
      if (!sriMatch) {
        throw new Error(
          `Protected web-embed entry script must include SRI integrity: ${source}`,
        );
      }
      const actualHash = crypto
        .createHash(`sha${sriMatch[1]}`)
        .update(fs.readFileSync(scriptFilePath))
        .digest('base64');
      if (actualHash !== sriMatch[2]) {
        throw new Error(
          `Protected web-embed entry script SRI mismatch: ${source}`,
        );
      }
    }
  });

  let inlineScriptIndex = 0;
  scripts.forEach((script) => {
    if (getScriptAttribute(script.attributes, 'src')) {
      return;
    }
    const type = getScriptAttribute(script.attributes, 'type')?.toLowerCase();
    if (type === 'module') {
      throw new Error('Web-embed inline scripts must be classic scripts.');
    }
    if (type && !['application/javascript', 'text/javascript'].includes(type)) {
      return;
    }
    if (script.source.trim()) {
      inlineScriptIndex += 1;
      inspectJavaScript(
        script.source,
        `index.html:inline-script-${inlineScriptIndex}`,
        failures,
        { baseline },
      );
    }
  });
  return inlineScriptIndex;
}

function resolveCliOptions(args = process.argv.slice(2)) {
  let baseline = DEFAULT_CHROMIUM_BASELINE;
  let protectedCandidate = false;
  let targetBuildDir = buildDir;
  for (const arg of args) {
    if (
      arg === `--baseline=${CHROMIUM_BASELINE_VERSION}` ||
      arg === '--lavamoat'
    ) {
      baseline = CHROMIUM_BASELINE_VERSION;
      protectedCandidate = true;
    } else if (arg === `--baseline=${DEFAULT_CHROMIUM_BASELINE}`) {
      baseline = DEFAULT_CHROMIUM_BASELINE;
      protectedCandidate = false;
    } else if (arg.startsWith('--build-dir=')) {
      const customDir = arg.slice('--build-dir='.length);
      if (!customDir) {
        throw new Error('Missing value for --build-dir');
      }
      targetBuildDir = path.resolve(customDir);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { baseline, protectedCandidate, targetBuildDir };
}

function main() {
  const { baseline, protectedCandidate, targetBuildDir } = resolveCliOptions();
  const targetIndexHtmlPath = path.join(targetBuildDir, 'index.html');
  const baselineLabel =
    baseline === CHROMIUM_BASELINE_VERSION
      ? CHROMIUM_BASELINE_LABEL
      : `Chromium ${baseline}`;
  if (!fs.existsSync(targetIndexHtmlPath)) {
    throw new Error(
      `Web-embed build output is missing: ${targetIndexHtmlPath}`,
    );
  }
  const failures = [];
  const inlineScriptCount = inspectHtmlScripts(failures, {
    baseline,
    protectedCandidate,
    targetBuildDir,
  });
  const javaScriptFiles = collectJavaScriptFiles(targetBuildDir);
  javaScriptFiles.forEach((filePath) => {
    const source = fs.readFileSync(filePath, 'utf8');
    inspectJavaScript(
      source,
      path.relative(targetBuildDir, filePath),
      failures,
      { baseline },
    );
  });

  if (failures.length > 0) {
    failures.slice(0, 20).forEach((failure) => {
      console.error(
        `${failure.filePath}:${failure.line}:${failure.column} uses unsupported ${baselineLabel} syntax (${failure.reason})`,
      );
    });
    if (failures.length > 20) {
      console.error(
        `...and ${failures.length - 20} more compatibility failures.`,
      );
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `Verified ${javaScriptFiles.length} web-embed JavaScript assets and ${inlineScriptCount} inline scripts for ${baselineLabel} syntax compatibility.`,
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  extractHtmlScripts,
  inspectJavaScript,
};
