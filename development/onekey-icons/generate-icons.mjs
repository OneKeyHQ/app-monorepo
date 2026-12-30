/* cspell:words xlink */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRootDefault = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const outputRootDefault = path.join(
  appRootDefault,
  'development/generated/onekey-icons',
);
const formatTypeScript = async (source) => {
  const { format } = await import('oxfmt');
  const result = await format('assetUrls.ts', source, {
    printWidth: 80,
    quoteProps: 'preserve',
    singleQuote: true,
    trailingComma: 'all',
  });
  if (result.errors.length) throw new TypeError(result.errors.join(', '));
  return result.code;
};

const compare = (a, b) => {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
};
const fail = (message) => {
  throw new Error(message);
};
const digest = (data) => crypto.createHash('sha256').update(data).digest('hex');
// url(#id) paint servers, clip paths and masks inside an external <use>
// resolve against a separate resource document, which is not reliable on
// first paint (the Prime logo's gradient half was observed blank on desktop).
// Small non-illustration symbols with internal references ship inline and are
// injected into the page. Illustrations keep the external URL so the JS bundle
// stays small, so they remain exposed to the same first-paint gap.
const INLINE_SYMBOL_MAX_BYTES = 4096;
const INLINE_SYMBOL_EXCLUDED_DIRECTORY = 'illus';
// Bundle both variants of the main routes and the sidebar's overflow button.
// The route icons are configured in packages/kit/src/routes/Tab/router.ts.
const SIDEBAR_ICONS = new Set(
  [
    'CodeBrackets',
    'Coins',
    'Compass',
    'DotHor',
    'Gift',
    'Phone',
    'SwitchHor',
    'Trade',
    'TradingViewCandles',
    'Wallet4',
  ].flatMap((name) => [`${name}Outline`, `${name}Solid`]),
);

export function loadTools(appRoot) {
  const appRequire = createRequire(
    path.join(appRoot, 'packages/components/package.json'),
  );
  const svgoRequire = createRequire(appRequire.resolve('@svgr/plugin-svgo'));
  // The parser/stringify modules are svgo 3 internals; other majors move them.
  if (!svgoRequire('svgo/package.json').version.startsWith('3.'))
    fail('Expected App svgo 3.x');
  return {
    parse: svgoRequire('svgo/lib/parser.js').parseSvg,
    stringify: svgoRequire('svgo/lib/stringifier.js').stringifySvg,
    camelCase: appRequire('lodash/camelCase'),
  };
}

// Classification only enables fast paths when visible paint semantics are proven.
export function classifyRecolor(root, currentColor) {
  if (currentColor === 0) return 'fixed';
  const shapes = new Set([
    'path',
    'rect',
    'circle',
    'ellipse',
    'line',
    'polyline',
  ]);
  const attributes = new Set([
    'xmlns',
    'width',
    'height',
    'viewBox',
    'preserveAspectRatio',
    'id',
    'd',
    'x',
    'y',
    'x1',
    'y1',
    'x2',
    'y2',
    'cx',
    'cy',
    'r',
    'rx',
    'ry',
    'points',
    'fill',
    'stroke',
    'fill-rule',
    'clip-rule',
    'fill-opacity',
    'stroke-opacity',
    'opacity',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-miterlimit',
    'stroke-dasharray',
    'stroke-dashoffset',
    'transform',
  ]);
  let dynamic = 0,
    fixed = 0,
    ambiguous = false;
  const walk = (node, inherited, hidden = false) => {
    if (node.type !== 'element') return;
    if (!shapes.has(node.name) && !['svg', 'g'].includes(node.name))
      ambiguous = true;
    if (node !== root && node.name === 'svg') ambiguous = true;
    for (const [key, value] of Object.entries(node.attributes)) {
      if (!attributes.has(key) || /url\(/i.test(value)) ambiguous = true;
      if (
        ['fill', 'stroke'].includes(key) &&
        !/^(?:none|transparent|currentColor|inherit|black|white|#(?:[\da-fA-F]{3}|[\da-fA-F]{4}|[\da-fA-F]{6}|[\da-fA-F]{8}))$/.test(
          value,
        )
      )
        ambiguous = true;

      if (
        ['opacity', 'fill-opacity', 'stroke-opacity'].includes(key) &&
        !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)
      )
        ambiguous = true;
    }
    const paint = { ...inherited };
    for (const key of [
      'fill',
      'stroke',
      'fill-opacity',
      'stroke-opacity',
      'stroke-width',
    ]) {
      if (
        node.attributes[key] !== undefined &&
        node.attributes[key] !== 'inherit'
      )
        paint[key] = node.attributes[key];
    }
    const invisible = hidden || Number(node.attributes.opacity ?? 1) === 0;
    if (shapes.has(node.name) && !invisible) {
      const paints = node.name === 'line' ? ['stroke'] : ['fill', 'stroke'];
      for (const key of paints) {
        const value = paint[key];
        const invisiblePaint =
          value === 'none' ||
          value === 'transparent' ||
          Number(paint[`${key}-opacity`]) === 0 ||
          (key === 'stroke' && Number(paint['stroke-width']) === 0);
        if (!invisiblePaint) {
          if (value === 'currentColor') dynamic += 1;
          else fixed += 1;
        }
      }
    }
    node.children.forEach((child) => walk(child, paint, invisible));
  };
  walk(root, {
    'fill': 'black',
    'stroke': 'none',
    'fill-opacity': '1',
    'stroke-opacity': '1',
    'stroke-width': '1',
  });
  if (ambiguous || (dynamic > 0 && fixed > 0)) return 'raster';
  if (dynamic === 0) return 'fixed';
  return dynamic === 1 ? 'single' : 'multiple';
}

export function compileSource(source, name, tools) {
  const ast = tools.parse(source, `${name}.svg`);
  const roots = ast.children.filter((node) => node.type === 'element');
  if (roots.length !== 1 || roots[0].name !== 'svg')
    fail(`${name}: expected SVG root`);
  const root = roots[0];
  if (
    root.attributes.xmlns !== undefined &&
    root.attributes.xmlns !== 'http://www.w3.org/2000/svg'
  )
    fail(`${name}: invalid namespace`);
  if (
    ast.children.some(
      (node) => !['element', 'comment', 'text'].includes(node.type),
    )
  )
    fail(`${name}: unsupported XML instruction/declaration`);
  const viewBox = root.attributes.viewBox?.trim().split(/[ ,]+/).map(Number);
  if (
    viewBox?.length !== 4 ||
    !viewBox.every(Number.isFinite) ||
    viewBox[2] <= 0 ||
    viewBox[3] <= 0
  )
    fail(`${name}: invalid viewBox`);
  const ids = new Set();
  const refs = [];
  let currentColor = 0;
  const walk = (node) => {
    if (node.type !== 'element') return;
    if (
      ![
        'svg',
        'path',
        'rect',
        'circle',
        'ellipse',
        'line',
        'polyline',
        'g',
        'defs',
        'linearGradient',
        'radialGradient',
        'stop',
        'clipPath',
        'mask',
      ].includes(node.name)
    )
      fail(`${name}: unsupported element ${node.name}`);
    if (
      [
        'script',
        'style',
        'foreignObject',
        'image',
        'animate',
        'animateTransform',
        'set',
      ].includes(node.name)
    )
      fail(`${name}: unsupported active/external element ${node.name}`);
    for (const [key, value] of Object.entries(node.attributes)) {
      if (/^on/i.test(key) || key === 'style' || key === 'xml:base')
        fail(`${name}: unsafe attribute ${key}`);
      if (/currentColor/i.test(value)) {
        if (!['fill', 'stroke'].includes(key) || value !== 'currentColor')
          fail(`${name}: unsupported currentColor in ${key}`);
        currentColor += 1;
      }
      if (key === 'id') {
        if (!/^[A-Za-z_][\w:.-]*$/.test(value) || ids.has(value))
          fail(`${name}: invalid/duplicate ID ${value}`);
        ids.add(value);
      }
      if (key === 'href' || key === 'xlink:href') {
        if (!/^#[\w:.-]+$/.test(value)) fail(`${name}: external reference`);
        refs.push(value.slice(1));
      }
      if (/url\s*\(/i.test(value) && !/^url\(#[\w:.-]+\)$/.test(value))
        fail(`${name}: unsupported URL syntax`);
      for (const match of value.matchAll(/url\(([^)]+)\)/g)) {
        const ref = match[1].replace(/^['"]|['"]$/g, '');
        if (!/^#[\w:.-]+$/.test(ref)) fail(`${name}: external URL`);
        refs.push(ref.slice(1));
      }
    }
    node.children.forEach(walk);
  };
  walk(root);
  if (
    [...source.matchAll(/(?:fill|stroke)\s*=\s*["']currentColor["']/g)]
      .length !== currentColor
  )
    fail(`${name}: currentColor must use literal fill/stroke attribute tokens`);
  const missingReferences = [
    ...new Set(refs.filter((ref) => !ids.has(ref))),
  ].toSorted(compare);
  const recolorMode = classifyRecolor(root, currentColor);
  const raw = source.endsWith('\n') ? source : `${source}\n`;
  const prefix = `onekey-${name}-`;
  const namespace = (node) => {
    if (node.type !== 'element') return;
    for (const [key, value] of Object.entries(node.attributes)) {
      if (key === 'id') node.attributes[key] = prefix + value;
      else if (key === 'href' || key === 'xlink:href')
        node.attributes[key] = `#${prefix}${value.slice(1)}`;
      else
        node.attributes[key] = value.replace(
          /url\((['"]?)#([\w:.-]+)\1\)/g,
          `url(#${prefix}$2)`,
        );
    }
    node.children.forEach(namespace);
  };
  namespace(root);
  delete root.attributes.xmlns;
  delete root.attributes.width;
  delete root.attributes.height;
  root.name = 'symbol';
  root.attributes.id = `onekey-${name}`;
  return {
    raw,
    recolorMode,
    symbol: tools.stringify({ type: 'root', children: [root] }),
    viewBox,
    currentColor,
    digest: digest(raw),
    missingReferences,
    hasInternalReferences: refs.length > 0,
  };
}

export async function generateOutputs(
  appRoot = appRootDefault,
  outputRoot = outputRootDefault,
  { web = true } = {},
) {
  const tools = loadTools(appRoot);
  const svgRoot = path.join(appRoot, 'packages/components/svg');
  const pascal = (value) => {
    const camel = tools.camelCase(value);
    return camel[0].toUpperCase() + camel.slice(1);
  };
  const entries = [];
  for (const directory of fs
    .readdirSync(svgRoot, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
    .toSorted(compare)) {
    for (const file of fs
      .readdirSync(path.join(svgRoot, directory))
      .filter((item) => item.endsWith('.svg'))
      .toSorted(compare)) {
      const name = pascal(
        pascal(path.basename(file, '.svg')) + directory.toUpperCase(),
      );
      entries.push({ name, source: `${directory}/${file}` });
    }
  }
  entries.sort((a, b) => compare(a.name, b.name));
  if (
    new Set(entries.map((entry) => entry.name.toLowerCase())).size !==
    entries.length
  )
    fail('Duplicate canonical icon name');
  const outputs = new Map();
  const manifest = {};
  const urls = [];
  const inlineSymbols = [];
  const sidebarSymbols = [];
  const diagnostics = [];
  for (const entry of entries) {
    const result = compileSource(
      fs.readFileSync(path.join(svgRoot, entry.source), 'utf8'),
      entry.name,
      tools,
    );
    outputs.set(
      path.join(outputRoot, 'native/icons', `${entry.name}.svg`),
      result.raw,
    );
    manifest[entry.name] = {
      source: entry.source,
      digest: result.digest,
      viewBox: result.viewBox,
      recolorMode: result.recolorMode,
    };
    if (result.missingReferences.length)
      diagnostics.push({
        name: entry.name,
        source: entry.source,
        missingReferences: result.missingReferences,
      });
    if (web) {
      const webAsset = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${result.symbol}</svg>\n`;
      const markup = JSON.stringify(webAsset.trimEnd());
      outputs.set(
        path.join(outputRoot, 'web/assets', `${entry.name}.svg`),
        webAsset,
      );
      if (SIDEBAR_ICONS.has(entry.name)) {
        sidebarSymbols.push(`  ${entry.name}: ${markup},`);
      } else if (
        result.hasInternalReferences &&
        !entry.source.startsWith(`${INLINE_SYMBOL_EXCLUDED_DIRECTORY}/`) &&
        Buffer.byteLength(webAsset) <= INLINE_SYMBOL_MAX_BYTES
      ) {
        inlineSymbols.push(`  ${entry.name}: ${markup},`);
      }
      urls.push(
        `  ${entry.name}: () => new URL('./assets/${entry.name}.svg', import.meta.url).href,`,
      );
    }
  }
  // An alert shows how severe it is by its icon alone, and may be there to say
  // that the network is gone, so these never wait for a download.
  // Wallet avatar corner badges (Google/Apple/Bot) render on every wallet list
  // open and should paint synchronously without a network round-trip.
  if (web)
    for (const name of [
      'AppleBrand',
      'BotIllus',
      'CheckRadioOutline',
      'ErrorOutline',
      'ErrorSolid',
      'GoogleIllus',
      'InfoCircleOutline',
    ]) {
      const asset = outputs.get(
        path.join(outputRoot, 'web/assets', `${name}.svg`),
      );
      if (asset && !inlineSymbols.some((line) => line.startsWith(`  ${name}:`)))
        inlineSymbols.push(`  ${name}: ${JSON.stringify(asset.trimEnd())},`);
    }
  outputs.set(
    path.join(outputRoot, 'native/icons/manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  // Native builds skip the web table so they never load the oxfmt binding.
  if (web)
    outputs.set(
      path.join(outputRoot, 'web/assetUrls.ts'),
      await formatTypeScript(
        `// Generated by development/onekey-icons/generate-icons.mjs; all canonical resources are retained.
const urls: Record<string, () => string> = {
${urls.join('\n')}
};

// Symbols with internal url(#id) references resolve in-document only.
const inlineSymbols: Record<string, string> = {
${inlineSymbols.join('\n')}
};

// A selected sidebar icon must be drawable on its first render after a switch.
const sidebarSymbols: Record<string, string> = {
${sidebarSymbols.join('\n')}
};

const SPRITE_ROOT_ID = 'onekey-icon-sprite-root';
const SVG_NS = 'http://www.w3.org/2000/svg';
const pendingSymbols = new Map<string, Promise<void>>();
const symbolMarkupCache = new Map<string, string>();

function symbolIdFor(name: string): string {
  return \`onekey-\${name}\`;
}

function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

// The Rspack build defines ONEKEY_PLATFORM per target. Other file: hosts (the
// iOS web-embed WKWebView) may refuse fetch() of file: URLs. Builds that do not
// define it reference a missing \`process\` and count as non-desktop.
function isDesktopBuild(): boolean {
  try {
    return process.env.ONEKEY_PLATFORM === 'desktop';
  } catch {
    return false;
  }
}

// Cross-origin documents cannot reference external symbols. Chromium never
// reuses desktop file: resources, so every external <use> href change re-reads
// the file through Electron's protocol handler and paints blank until it
// resolves (OK-68236). Both load each symbol once and keep it in the page sprite.
function shouldInjectDocumentSymbol(assetUrl: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof location === 'undefined' ||
    !location.href
  ) {
    return false;
  }
  try {
    const resolved = new URL(assetUrl, location.href);
    if (resolved.protocol === 'file:') {
      return isDesktopBuild();
    }
    if (resolved.protocol === 'data:' || resolved.protocol === 'blob:') {
      return false;
    }
    return resolved.origin !== location.origin;
  } catch {
    return false;
  }
}

function ensureSpriteRoot(doc: Document): SVGSVGElement | undefined {
  const existing = doc.getElementById(SPRITE_ROOT_ID);
  if (existing) {
    return existing as unknown as SVGSVGElement;
  }
  const host = doc.body ?? doc.documentElement;
  if (!host) {
    return undefined;
  }
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('id', SPRITE_ROOT_ID);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute(
    'style',
    'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none',
  );
  host.appendChild(svg);
  return svg;
}

// Returns whether the symbol is available in the document afterwards.
function injectSymbolMarkup(symbolId: string, markup: string): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  if (document.getElementById(symbolId)) {
    return true;
  }
  const spriteRoot = ensureSpriteRoot(document);
  if (!spriteRoot) {
    return false;
  }
  let parsedSymbol: Element | null = null;
  if (typeof DOMParser !== 'undefined') {
    const parsedDoc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const candidate = parsedDoc.querySelector('symbol');
    if (candidate && candidate.getAttribute('id') === symbolId) {
      parsedSymbol = document.importNode
        ? document.importNode(candidate, true)
        : (candidate.cloneNode(true) as Element);
    }
  }
  if (!parsedSymbol) {
    const container = document.createElement('div');
    container.innerHTML = markup;
    const candidate = container.querySelector('symbol');
    if (candidate && candidate.getAttribute('id') === symbolId) {
      parsedSymbol = candidate;
    }
  }
  if (!parsedSymbol) {
    return false;
  }
  spriteRoot.appendChild(parsedSymbol);
  for (const useNode of Array.from(
    document.querySelectorAll(\`use[href="#\${symbolId}"]\`),
  )) {
    useNode.setAttribute('href', \`#\${symbolId}\`);
  }
  return true;
}

export function preloadDesktopSidebarIcons(): void {
  for (const [name, markup] of Object.entries(sidebarSymbols)) {
    injectSymbolMarkup(symbolIdFor(name), markup);
  }
}

function ensureDocumentSymbol(name: string, assetUrl: string): string {
  const symbolId = symbolIdFor(name);
  const fragment = \`#\${symbolId}\`;
  if (typeof document === 'undefined') {
    return fragment;
  }
  if (document.getElementById(symbolId)) {
    return fragment;
  }
  const cachedMarkup = symbolMarkupCache.get(name);
  if (cachedMarkup) {
    injectSymbolMarkup(symbolId, cachedMarkup);
    return fragment;
  }
  if (!pendingSymbols.has(name) && typeof fetch === 'function') {
    const resolvedUrl = new URL(assetUrl, location.href).href;
    const request = fetch(resolvedUrl)
      .then((response) => {
        if (!response.ok) {
          throw new Error(\`HTTP \${response.status}\`);
        }
        return response.text();
      })
      .then((markup) => {
        symbolMarkupCache.set(name, markup);
        pendingSymbols.delete(name);
        injectSymbolMarkup(symbolId, markup);
      })
      .catch(() => {
        pendingSymbols.delete(name);
      });
    pendingSymbols.set(name, request);
  }
  return fragment;
}

export function iconResourceHref(name: string): string | undefined {
  const load = ownValue(urls, name);
  if (!load) {
    return undefined;
  }
  const symbolId = symbolIdFor(name);
  const inlineMarkup =
    ownValue(sidebarSymbols, name) ?? ownValue(inlineSymbols, name);
  if (inlineMarkup && injectSymbolMarkup(symbolId, inlineMarkup)) {
    return \`#\${symbolId}\`;
  }
  const assetUrl = load();
  if (shouldInjectDocumentSymbol(assetUrl)) {
    return ensureDocumentSymbol(name, assetUrl);
  }
  return \`\${assetUrl}#\${symbolId}\`;
}
`,
      ),
    );
  return { outputs, count: entries.length, diagnostics };
}

export function writeOutputs(
  outputs,
  check = false,
  temporaryRoot = path.join(appRootDefault, '.tmp'),
) {
  const directories = new Set(
    [...outputs.keys()]
      .filter(
        (file) =>
          file.endsWith('.svg') || path.basename(file) === 'manifest.json',
      )
      .map(path.dirname),
  );
  const obsolete = [];
  for (const directory of [...directories].filter((entry) =>
    fs.existsSync(entry),
  )) {
    for (const name of fs
      .readdirSync(directory)
      .filter((entry) => !outputs.has(path.join(directory, entry)))) {
      const file = path.join(directory, name);
      if (!/^[A-Z][A-Za-z0-9]*\.svg$/.test(name))
        fail(`Unexpected generated icon resource: ${file}`);
      obsolete.push(file);
    }
  }
  const changed = [...outputs].filter(
    ([file, data]) =>
      !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== data,
  );
  if (check && (changed.length || obsolete.length))
    fail(
      `Generated icons stale: ${[...obsolete, ...changed.map(([file]) => file)].map((file) => path.basename(file)).join(', ')}`,
    );
  if (!check && (changed.length || obsolete.length)) {
    fs.mkdirSync(temporaryRoot, { recursive: true });
    const staging = fs.mkdtempSync(path.join(temporaryRoot, 'onekey-icons-'));
    try {
      for (const [index, [file, data]] of changed.entries()) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = path.join(staging, String(index));
        fs.writeFileSync(temporary, data);
        fs.renameSync(temporary, file);
      }
      for (const file of obsolete) fs.rmSync(file, { force: true });
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  }
  return changed.length + obsolete.length;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const argument = (name, fallback) => {
    const index = process.argv.indexOf(name);
    return index >= 0 ? path.resolve(process.argv[index + 1]) : fallback;
  };
  const appRoot = argument('--app-root', appRootDefault);
  const outputRoot = argument('--output-root', outputRootDefault);
  const bundleRoot = argument('--ios-bundle', undefined);
  const { outputs, count, diagnostics } = await generateOutputs(
    appRoot,
    outputRoot,
    { web: !bundleRoot && !process.argv.includes('--native-only') },
  );
  let selected = outputs;
  if (bundleRoot) {
    selected = new Map(
      [...outputs]
        .filter(([file]) =>
          file.startsWith(path.join(outputRoot, 'native/icons') + path.sep),
        )
        .map(([file, data]) => [
          path.join(bundleRoot, path.basename(file)),
          data,
        ]),
    );
  } else if (process.argv.includes('--native-only')) {
    selected = new Map(
      [...outputs].filter(([file]) =>
        file.startsWith(path.join(outputRoot, 'native') + path.sep),
      ),
    );
  }
  const changed = writeOutputs(
    selected,
    process.argv.includes('--check'),
    bundleRoot
      ? (process.env.TARGET_BUILD_DIR ?? path.dirname(bundleRoot))
      : path.dirname(outputRoot),
  );
  console.log(
    JSON.stringify({ count, outputs: selected.size, changed, diagnostics }),
  );
}
