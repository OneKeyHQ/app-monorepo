#!/usr/bin/env node
'use strict';

const fs = require('fs');
const { execFileSync } = require('node:child_process');
const path = require('path');

const { collectClosedThreadContext } = require('./review-closed-threads');

const PR_TYPES = [
  'revert',
  'deps_or_ci',
  'cross_platform_migration',
  'core_feature',
  'targeted_bugfix',
  'general',
];

const SEVERITIES = new Set(['P0', 'P1', 'P2']);

const GATE_MODES = new Set(['shadow', 'soft', 'strict']);
const CLOSED_DUPLICATE_REASON = 'closed_thread_without_new_evidence';

const HIGH_RISK_SAFETY_CATEGORIES = new Set([
  'security',
  'funds_loss',
  'crash',
  'data_corruption',
  'concurrency_race',
  'half_migration',
  'cross_platform_divergence',
]);

const RECLASSIFY_EXEMPT_CATEGORIES = new Set([
  'security',
  'funds_loss',
  'crash',
  'build_registry',
  'data_corruption',
  'concurrency_race',
  'runtime_boundary',
]);

// Only consider low-signal findings on unchanged files.
const WAVE_DECAY_CATEGORIES = new Set([
  'edge_case',
  'code_duplication',
  'ui_polish',
  'style_nit',
]);

const BASE_IMPACT = {
  security: 44,
  funds_loss: 44,
  crash: 44,
  build_registry: 44,
  cross_platform_divergence: 36,
  half_migration: 36,
  code_duplication: 36,
  concurrency_race: 36,
  data_corruption: 36,
  runtime_boundary: 34,
  memory_leak: 34,
  error_handling: 30,
  performance: 18,
  edge_case: 18,
  a11y_or_motion: 8,
  ui_polish: 8,
  style_nit: 8,
};

const FINDING_CATEGORIES = Object.keys(BASE_IMPACT);

// Alignment multiplier: [prType][category]
const TYPE_ALIGNMENT_MATRIX = {
  revert: {
    security: 1.3,
    funds_loss: 1.3,
    crash: 1.3,
    build_registry: 1.3,
    data_corruption: 1.2,
    half_migration: 1.1,
    concurrency_race: 0.9,
    runtime_boundary: 0.9,
    memory_leak: 0.8,
    cross_platform_divergence: 0.6,
    error_handling: 0.5,
    performance: 0.5,
    code_duplication: 0.0,
    edge_case: 0.0,
    a11y_or_motion: 0.0,
    ui_polish: 0.0,
    style_nit: 0.0,
  },
  deps_or_ci: {
    security: 1.4,
    funds_loss: 1.3,
    crash: 1.2,
    build_registry: 1.4,
    data_corruption: 1.1,
    runtime_boundary: 1.0,
    concurrency_race: 0.7,
    memory_leak: 0.6,
    error_handling: 0.5,
    performance: 0.4,
    cross_platform_divergence: 0.0,
    half_migration: 0.0,
    code_duplication: 0.0,
    edge_case: 0.0,
    a11y_or_motion: 0.0,
    ui_polish: 0.0,
    style_nit: 0.0,
  },
  cross_platform_migration: {
    security: 1.2,
    funds_loss: 1.3,
    crash: 1.2,
    build_registry: 1.2,
    cross_platform_divergence: 1.4,
    half_migration: 1.4,
    code_duplication: 1.4,
    runtime_boundary: 1.3,
    concurrency_race: 1.2,
    data_corruption: 1.2,
    memory_leak: 1.2,
    error_handling: 0.9,
    performance: 0.9,
    edge_case: 0.5,
    a11y_or_motion: 0.2,
    ui_polish: 0.3,
    style_nit: 0.0,
  },
  core_feature: {
    security: 1.4,
    funds_loss: 1.4,
    crash: 1.3,
    build_registry: 1.2,
    data_corruption: 1.3,
    concurrency_race: 1.3,
    runtime_boundary: 1.2,
    memory_leak: 1.2,
    cross_platform_divergence: 1.1,
    half_migration: 1.0,
    code_duplication: 1.1,
    error_handling: 1.0,
    performance: 0.9,
    edge_case: 0.7,
    a11y_or_motion: 0.2,
    ui_polish: 0.4,
    style_nit: 0.0,
  },
  targeted_bugfix: {
    security: 1.3,
    funds_loss: 1.3,
    crash: 1.3,
    build_registry: 1.2,
    data_corruption: 1.3,
    concurrency_race: 1.3,
    runtime_boundary: 1.2,
    memory_leak: 1.2,
    error_handling: 1.0,
    cross_platform_divergence: 1.1,
    half_migration: 0.9,
    code_duplication: 0.9,
    performance: 0.8,
    edge_case: 0.6,
    a11y_or_motion: 0.2,
    ui_polish: 0.3,
    style_nit: 0.0,
  },
  general: {
    security: 1.3,
    funds_loss: 1.3,
    crash: 1.2,
    build_registry: 1.2,
    data_corruption: 1.2,
    concurrency_race: 1.2,
    runtime_boundary: 1.2,
    memory_leak: 1.1,
    error_handling: 0.9,
    cross_platform_divergence: 1.0,
    half_migration: 0.9,
    code_duplication: 1.0,
    performance: 0.8,
    edge_case: 0.6,
    a11y_or_motion: 0.2,
    ui_polish: 0.3,
    style_nit: 0.0,
  },
};

const THRESHOLDS = {
  PUBLISH_MIN_SCORE: 70,
  PUBLISH_P0_MIN_SCORE: 55,
  SUMMARY_MIN_SCORE: 50,
  REQUEST_CHANGES_P1_MIN_SCORE: 78,
};

const A11Y_OR_MOTION_RE =
  /\b(voiceover|talkback|screen\s*readers?|assistive\s+technolog|accessibilitylabel|accessibilityrole|aria-[a-z]+|contentdescription|spoken\s+(?:value|text)|reduce[d]?\s+motion|keyboard\s+(?:navigation|focus|operable|accessible)|focus\s+(?:ring|indicator|frame)|tab\s*order|tabindex|separating\s+hinge|accessible\s+name)\b|(旁白|读屏|屏幕阅读器|无障碍|辅助功能|减弱动态效果|减少动态效果|键盘导航|焦点框|折叠屏铰链)/i;

const SPECULATIVE_TITLE_RE =
  /^\s*(?:P[0-2]\s*:\s*)?\[?\s*(?:(?:confirm|verify|check)\s+(?:whether|if|that)\b|double[- ]check\b|确认是否|验证是否|检查是否|请确认|核实)/i;

const IMPERATIVE_CHECK_TITLE_RE =
  /^\s*(?:P[0-2]\s*:\s*)?\[?\s*(?:confirm|verify|ensure\s+that)\b/i;

const DEPS_OR_CI_FILE_RE =
  /(^|\/)(package\.json|yarn\.lock|Podfile\.lock|Gemfile\.lock|Cargo\.lock|renovate\.json|Dockerfile|\.yarnrc\.yml|\.github\/workflows\/|\.github\/actions\/)|\.podspec$/i;

const DEPS_OR_CI_TITLE_RE =
  /^\s*(?:(?:chore|build)\(deps[^)]*\)|ci(?:\([^)]+\))?):/i;

const PLATFORM_SUFFIX_RE =
  /\.(native|ios|android|web|desktop|ext)\.(ts|tsx|js|jsx)$/i;

const CROSS_PLATFORM_MIGRATION_HINT_RE =
  /(NativeList|AppPager|CollapsiblePagerView|Tabs\.Container|legacy[A-Z]|module-id-registry\.json)/;

const CROSS_PLATFORM_TITLE_RE =
  /\b(cross[- ]platform|multi[- ]platform)\b|(跨端|三端同构|跨平台迁移)/i;

const SECURITY_CRITICAL_FILE_RE =
  /(^|\/)(vault|signing|crypto|auth|manifest|keyring|hardware|bundle-registry|dbs\/local\/consts\.ts)/i;

const A11Y_PR_HINT_RE =
  /\b(a11y|accessibility|voiceover|talkback|screen\s*reader|wcag)\b|(无障碍|旁白|读屏)/i;

const CONFIDENCE_LABELS = {
  high: 'high',
  '🔵 high': 'high',
  '🔵': 'high',
  medium: 'medium',
  '🟠 medium': 'medium',
  '🟠': 'medium',
  low: 'low',
  '⚪ low': 'low',
  '⚪': 'low',
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function decodeGitQuotedPath(quoted) {
  const inner = quoted.slice(1, -1);
  const bytes = [];
  const escapeMap = {
    a: 0x07,
    b: 0x08,
    f: 0x0c,
    n: 0x0a,
    r: 0x0d,
    t: 0x09,
    v: 0x0b,
    '"': 0x22,
    '\\': 0x5c,
  };
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (/^[0-7]{3}$/.test(inner.slice(i + 1, i + 4))) {
        bytes.push(Number.parseInt(inner.slice(i + 1, i + 4), 8));
        i += 3;
      } else if (Object.prototype.hasOwnProperty.call(escapeMap, next)) {
        bytes.push(escapeMap[next]);
        i += 1;
      } else {
        bytes.push(...Buffer.from(next, 'utf8'));
        i += 1;
      }
    } else {
      bytes.push(...Buffer.from(ch, 'utf8'));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function normalizePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  let clean = filePath.trim();
  if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
    clean = decodeGitQuotedPath(clean);
  }
  return clean
    .replace(/^a\/|^b\//, '')
    .replace(/^\.\//, '')
    .trim();
}

function stripLineSuffix(target) {
  if (!target || typeof target !== 'string') return '';
  return normalizePath(target.replace(/:L?\d+(?:-L?\d+)?$/i, ''));
}

function normalizeTitleForDedup(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\*\*（signalscore: \d+\/100）\s*$/, '')
    .replace(
      /^\*{0,2}<sub><sub>!\[[^\]]*\]\([^)]*\)<\/sub><\/sub>\*{0,2}\s*/i,
      '',
    )
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim()
    .replace(/^p[0-3]\s+/i, '')
    .trim();
}

function normalizedFindingSide(finding) {
  return String(finding.side || finding.evidence?.side || '').toUpperCase() ===
    'LEFT'
    ? 'LEFT'
    : 'RIGHT';
}

function normalizedThreadSide(thread) {
  return String(thread.diffSide || 'RIGHT').toUpperCase();
}

function recordedDefectLocation(body) {
  // Read only the location metadata immediately after the generated title.
  const match =
    /^\*\*\[P[0-3]\] [^\r\n]+\*\*（SignalScore: \d+\/100）\r?\n\r?\n> 实际缺陷位置：`([^\r\n]+?)(?::(\d+))?`(（base\/LEFT 删除行）)?(?=\r?\n|$)/u.exec(
      String(body || ''),
    );
  if (!match) return null;
  const [, file, line, left] = match;
  return {
    file,
    line: line ? Number(line) : null,
    side: left ? 'LEFT' : 'RIGHT',
  };
}

function matchesOpenThreadFinding(thread, finding, options) {
  const title = normalizeTitleForDedup(finding.title);
  const minDedupLen = /[\u4e00-\u9fff]/.test(title) ? 4 : 8;
  return (
    title.length >= minDedupLen &&
    normalizeTitleForDedup(
      thread.title || String(thread.body || '').split('\n', 1)[0],
    ) === title &&
    matchesThreadLocation(thread, finding, options)
  );
}

function createDefectLineMapper(repoRoot, head) {
  const sha = /^[0-9a-f]{40}$/i;
  if (!repoRoot || typeof head !== 'string' || !sha.test(head)) return null;
  const history = new Map();
  const ancestors = new Set();
  const git = (args) =>
    execFileSync('git', args, {
      cwd: repoRoot,
      env: {
        ...process.env,
        GIT_ALLOW_PROTOCOL: '',
        GIT_NO_LAZY_FETCH: '1',
        GIT_NO_REPLACE_OBJECTS: '1',
        GIT_TERMINAL_PROMPT: '0',
      },
      encoding: 'latin1',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    });
  return (original, file, oldLine, newLine) => {
    if (
      typeof original !== 'string' ||
      !sha.test(original) ||
      original === head ||
      !Number.isSafeInteger(oldLine) ||
      !Number.isSafeInteger(newLine) ||
      oldLine < 1 ||
      newLine < 1
    )
      return false;
    const key = `${original}:${file}`;
    if (!history.has(key)) {
      history.set(key, null);
      try {
        if (!ancestors.has(original)) {
          git(['merge-base', '--is-ancestor', original, head]);
          ancestors.add(original);
        }
        const before = git(['cat-file', 'blob', key]).split('\n');
        const afterRef = `${head}:${file}`;
        const after = git(['cat-file', 'blob', afterRef]).split('\n');
        const diff = git([
          'diff',
          '--no-ext-diff',
          '--no-textconv',
          '--no-color',
          '--no-indent-heuristic',
          '--inter-hunk-context=0',
          '-U0',
          key,
          afterRef,
          '--',
        ]);
        const hunks = [
          ...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm),
        ];
        if (hunks.length) history.set(key, { before, after, hunks });
      } catch {
        // Missing objects, divergence or unavailable diffs leave exact matching in place.
      }
    }
    const revision = history.get(key);
    if (!revision) return false;
    const { before, after, hunks } = revision;
    const source = before[oldLine - 1];
    if (
      !source?.trim() ||
      source !== after[newLine - 1] ||
      before.indexOf(source) !== before.lastIndexOf(source) ||
      after.indexOf(source) !== after.lastIndexOf(source)
    )
      return false;
    let offset = 0;
    for (const [, start, oldCount = '1', , newCount = '1'] of hunks) {
      const firstAffected = Number(start) + (oldCount === '0' ? 1 : 0);
      if (oldLine < firstAffected) break;
      if (oldLine < firstAffected + Number(oldCount)) return false;
      offset += Number(newCount) - Number(oldCount);
    }
    return oldLine + offset === newLine;
  };
}

function matchesThreadLocation(
  thread,
  finding,
  {
    allowMissingLine = false,
    requireDefectLocationForAlternateAnchor = false,
    mapDefectLine,
  } = {},
) {
  const hasLine = Number.isInteger(thread.line) && thread.line >= 1;
  const hasLegacyLocation = allowMissingLine && thread.line === undefined;
  if (thread.isOutdated || (!hasLine && !hasLegacyLocation)) return false;
  const threadPath = normalizePath(thread.path);
  if (!threadPath) return false;
  const side = normalizedThreadSide(thread);
  const findingSide = normalizedFindingSide(finding);
  const defect = recordedDefectLocation(thread.body);
  if (
    defect &&
    ((defect.file !== finding.file &&
      normalizePath(defect.file) !== finding.file) ||
      defect.side !== findingSide)
  ) {
    return false;
  }
  const alternateAnchor =
    (!requireDefectLocationForAlternateAnchor || defect) &&
    finding.hasValidInlineAnchor &&
    threadPath === finding.anchorFile &&
    thread.line === finding.anchorLine &&
    side === 'RIGHT';
  if (defect && defect.line !== finding.line) {
    // LEFT coordinates refer to the historical PR base, which is unavailable.
    return Boolean(
      alternateAnchor &&
      findingSide === 'RIGHT' &&
      mapDefectLine?.(
        thread.originalCommit,
        finding.file,
        defect.line,
        finding.line,
      ),
    );
  }
  return (
    alternateAnchor ||
    (threadPath === finding.file &&
      (hasLegacyLocation || thread.line === finding.line) &&
      side === findingSide)
  );
}

function escapeMdCell(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

/**
 * Parse both plain ('high'|'medium'|'low') and SKILL.md emoji ('🔵 High'|'🟠 Medium'|'⚪ Low') confidence labels.
 * Matches documented labels exactly; missing or unknown confidence defaults to 'low'.
 */
function parseConfidence(raw) {
  if (typeof raw !== 'string') return 'low';
  const norm = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return Object.prototype.hasOwnProperty.call(CONFIDENCE_LABELS, norm)
    ? CONFIDENCE_LABELS[norm]
    : 'low';
}

/**
 * Safely parse LLM JSON output, tolerating markdown code fences or surrounding prose.
 * Scans all fenced blocks (prioritizing ```json) and rejects non-plain-object JSON (e.g. null, arrays).
 */
function parseReviewDraftSafely(rawText) {
  if (isPlainObject(rawText)) {
    return { ok: true, draft: rawText, error: null, recoveredFromFence: false };
  }
  const text = String(rawText || '').trim();
  if (!text) {
    return {
      ok: false,
      draft: null,
      error: 'Empty review draft input.',
      recoveredFromFence: false,
    };
  }
  try {
    const direct = JSON.parse(text);
    if (!isPlainObject(direct)) {
      return {
        ok: false,
        draft: null,
        error: 'Review draft JSON must be an object.',
        recoveredFromFence: false,
      };
    }
    return { ok: true, draft: direct, error: null, recoveredFromFence: false };
  } catch {
    // Scan all fenced blocks line-by-line (handles indented fences and preceding non-json blocks)
    const jsonBlocks = [];
    const otherBlocks = [];
    const rawLines = text.split(/\r?\n/);
    let inFence = false;
    let fenceLang = '';
    let blockLines = [];
    for (const rawLine of rawLines) {
      if (!inFence) {
        const openMatch = rawLine.match(/^[ \t]*```([a-zA-Z0-9_-]*)[ \t]*$/);
        if (openMatch) {
          inFence = true;
          fenceLang = (openMatch[1] || '').toLowerCase();
          blockLines = [];
        }
      } else if (/^[ \t]*```[ \t]*$/.test(rawLine)) {
        const content = blockLines.join('\n').trim();
        if (fenceLang === 'json') {
          jsonBlocks.push(content);
        } else {
          otherBlocks.push(content);
        }
        inFence = false;
        fenceLang = '';
        blockLines = [];
      } else {
        blockLines.push(rawLine);
      }
    }

    for (const candidate of [...jsonBlocks, ...otherBlocks]) {
      try {
        const parsed = JSON.parse(candidate);
        if (isPlainObject(parsed)) {
          return {
            ok: true,
            draft: parsed,
            error: null,
            recoveredFromFence: true,
          };
        }
      } catch {
        // continue trying remaining blocks
      }
    }

    // Last resort: extract outermost { ... }
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const parsed = JSON.parse(text.slice(firstBrace, lastBrace + 1));
        if (isPlainObject(parsed)) {
          return {
            ok: true,
            draft: parsed,
            error: null,
            recoveredFromFence: true,
          };
        }
      } catch (innerErr) {
        return {
          ok: false,
          draft: null,
          error: `Failed to parse extracted JSON: ${innerErr.message}`,
          recoveredFromFence: false,
        };
      }
    }

    return {
      ok: false,
      draft: null,
      error: 'No valid JSON object found in review draft.',
      recoveredFromFence: false,
    };
  }
}

function pushHunkRange(dict, fileKey, start, end) {
  if (!dict[fileKey]) {
    dict[fileKey] = [];
  }
  const ranges = dict[fileKey];
  const prev = ranges[ranges.length - 1];
  if (prev && start <= prev.end + 1 && end >= prev.start) {
    prev.end = Math.max(prev.end, end);
    return;
  }
  ranges.push({ start, end });
}

/**
 * Internal unified diff parser returning right-side changed hunks (for inline RIGHT anchors),
 * base-side deletion ranges (for deleted files and removed lines in context-bearing hunks),
 * and the set of completely deleted files. Uses prototype-free dictionaries keyed by repo path.
 */
function parseUnifiedDiffIndex(diffText) {
  const rightHunks = Object.create(null);
  const deletionHunks = Object.create(null);
  const deletedFiles = new Set();
  const filesWithAdditions = new Set();
  if (!diffText || typeof diffText !== 'string') {
    return { rightHunks, deletionHunks, deletedFiles, filesWithAdditions };
  }
  let currentFile = null;
  let currentLeftFile = null;
  let expectingPlusHeader = false;
  let inHunk = false;
  let hunkLeftLine = 0;
  let trackInlineDeletions = false;
  const lines = diffText.split(/\r?\n/);
  // Reviewers can reference a LEFT line by either path of a rename.
  const recordDeletion = (start, end) => {
    if (currentLeftFile)
      pushHunkRange(deletionHunks, currentLeftFile, start, end);
    if (currentFile && currentFile !== currentLeftFile)
      pushHunkRange(deletionHunks, currentFile, start, end);
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      currentFile = null;
      currentLeftFile = null;
      expectingPlusHeader = false;
      inHunk = false;
      trackInlineDeletions = false;
    } else if (!inHunk && line.startsWith('--- ')) {
      expectingPlusHeader = true;
      const leftCandidate = line.slice(4).trim();
      currentLeftFile =
        leftCandidate === '/dev/null' ? null : normalizePath(leftCandidate);
    } else if (!inHunk && expectingPlusHeader && line.startsWith('+++ ')) {
      expectingPlusHeader = false;
      const candidate = line.slice(4).trim();
      if (candidate === '/dev/null') {
        currentFile = null;
        if (currentLeftFile) {
          deletedFiles.add(currentLeftFile);
        }
      } else {
        currentFile = normalizePath(candidate);
        if (!rightHunks[currentFile]) {
          rightHunks[currentFile] = [];
        }
      }
    } else if (line.startsWith('@@ ')) {
      inHunk = true;
      trackInlineDeletions = false;
      const hunkMatch = line.match(
        /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/,
      );
      if (hunkMatch) {
        const leftStart = Number(hunkMatch[1]);
        const leftCount = hunkMatch[2] === undefined ? 1 : Number(hunkMatch[2]);
        const rightStart = Number(hunkMatch[3]);
        const rightCount =
          hunkMatch[4] === undefined ? 1 : Number(hunkMatch[4]);
        hunkLeftLine = leftStart;
        if (currentFile && rightCount > 0) {
          rightHunks[currentFile].push({
            start: rightStart,
            end: rightStart + rightCount - 1,
          });
        }
        if (leftCount > 0) {
          if (!currentFile || rightCount === 0) {
            recordDeletion(leftStart, leftStart + leftCount - 1);
          } else {
            trackInlineDeletions = true;
          }
        }
      }
    } else if (inHunk && currentFile && line.startsWith('+')) {
      filesWithAdditions.add(currentFile);
    } else if (inHunk && trackInlineDeletions) {
      if (line.startsWith('-')) {
        if (hunkLeftLine >= 1) recordDeletion(hunkLeftLine, hunkLeftLine);
        hunkLeftLine += 1;
      } else if (line.startsWith(' ')) {
        hunkLeftLine += 1;
      }
    }
  }
  return { rightHunks, deletionHunks, deletedFiles, filesWithAdditions };
}

/**
 * Parse unified diff text into a map of changed right-side line ranges per file.
 */
function parseUnifiedDiffHunks(diffText) {
  return parseUnifiedDiffIndex(diffText).rightHunks;
}

function isLineInDiffHunks(fileHunks, filePath, lineNumber) {
  const norm = normalizePath(filePath);
  const hunks = fileHunks[norm];
  if (!hunks || hunks.length === 0) return false;
  if (
    typeof lineNumber !== 'number' ||
    !Number.isFinite(lineNumber) ||
    lineNumber < 1
  ) {
    return false;
  }
  return hunks.some((h) => lineNumber >= h.start && lineNumber <= h.end);
}

/**
 * Verify a relative file path exists as a regular file strictly inside repoRoot.
 */
function isVerifiedRepoFile(repoRoot, rawTarget) {
  if (!repoRoot) return false;
  const clean = stripLineSuffix(rawTarget);
  if (!clean || path.isAbsolute(clean)) return false;
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedFile = path.resolve(resolvedRoot, clean);
  if (
    resolvedFile !== resolvedRoot &&
    !resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return false;
  }
  try {
    return fs.statSync(resolvedFile).isFile();
  } catch {
    return false;
  }
}

/**
 * Extract an objective PR profile from PR metadata and diff signals.
 * Supports both plain string arrays and `gh pr view --json` object arrays ({name}, {path}).
 */
function extractObservedProfile(prContext = {}) {
  const title = String(prContext.title || '');
  const body = String(prContext.body || '');
  const labels = Array.isArray(prContext.labels)
    ? prContext.labels
        .map((l) => {
          if (typeof l === 'string') return l;
          return l && l.name ? String(l.name) : '';
        })
        .filter(Boolean)
    : [];
  const files = Array.isArray(prContext.files)
    ? prContext.files
        .map((f) => {
          const raw = typeof f === 'string' ? f : String((f && f.path) || '');
          return normalizePath(raw);
        })
        .filter(Boolean)
    : [];
  const diffText = String(prContext.diffText || '');
  const existingAutoThreadCount = Number(
    prContext.existingAutoThreadCount || 0,
  );
  const rawWave = prContext.reviewWave ?? prContext.reviewRound;
  const parsedWave = Number(rawWave);
  let reviewWave = existingAutoThreadCount > 0 ? 2 : 1;
  if (Number.isFinite(parsedWave) && parsedWave >= 1) {
    reviewWave = Math.floor(parsedWave);
  }

  const isRevert =
    /^\s*revert(\([^)]+\))?:/i.test(title) ||
    /^\s*revert\s+"/i.test(title) ||
    /^this reverts commit\b/im.test(body);

  const depsOrCiFiles = files.filter((f) => DEPS_OR_CI_FILE_RE.test(f));
  const isStrictlyDepsOrCi =
    !isRevert && files.length > 0 && depsOrCiFiles.length === files.length;
  const isDepsOrCiDominant =
    !isRevert && files.length > 0 && depsOrCiFiles.length / files.length >= 0.8;
  const isDepsOrCiTitle = !isRevert && DEPS_OR_CI_TITLE_RE.test(title);

  const platformFiles = files.filter((f) => PLATFORM_SUFFIX_RE.test(f));
  const hasNonDocFiles = files.some(
    (f) => !/\.(md|mdx|txt|rst)$/i.test(f) && !/(^|\/)docs\//i.test(f),
  );
  const hasCrossPlatformSignals =
    !isRevert &&
    (platformFiles.length > 0 ||
      (hasNonDocFiles &&
        (CROSS_PLATFORM_TITLE_RE.test(title) ||
          CROSS_PLATFORM_MIGRATION_HINT_RE.test(title))) ||
      files.some((f) => CROSS_PLATFORM_MIGRATION_HINT_RE.test(f)) ||
      CROSS_PLATFORM_MIGRATION_HINT_RE.test(diffText));

  const hasSecurityCriticalSignals = files.some((f) =>
    SECURITY_CRITICAL_FILE_RE.test(f),
  );

  const isA11yTarget =
    A11Y_PR_HINT_RE.test(title) || labels.some((l) => A11Y_PR_HINT_RE.test(l));

  const isFollowUpRound = existingAutoThreadCount > 0 || reviewWave >= 2;
  const isFixTitle = /^\s*fix(\([^)]+\))?:/i.test(title);

  let expectedTypes;
  if (isRevert) {
    expectedTypes = ['revert'];
  } else if (isStrictlyDepsOrCi) {
    expectedTypes = ['deps_or_ci'];
  } else if (isDepsOrCiTitle || isDepsOrCiDominant) {
    expectedTypes = [
      'deps_or_ci',
      'core_feature',
      'cross_platform_migration',
      'targeted_bugfix',
    ];
  } else if (hasCrossPlatformSignals) {
    expectedTypes = [
      'cross_platform_migration',
      'core_feature',
      'targeted_bugfix',
    ];
  } else if (isFixTitle) {
    expectedTypes = ['targeted_bugfix', 'core_feature'];
  } else if (files.length === 0 && !title.trim()) {
    expectedTypes = ['general', 'core_feature', 'targeted_bugfix'];
  } else {
    expectedTypes = ['core_feature', 'targeted_bugfix', 'general'];
  }

  return {
    isRevert,
    isDepsOrCi: isStrictlyDepsOrCi,
    hasCrossPlatformSignals,
    hasSecurityCriticalSignals,
    isA11yTarget,
    isFollowUpRound,
    reviewWave,
    expectedTypes,
    fileCount: files.length,
    platformFileCount: platformFiles.length,
  };
}

/**
 * Cross-verify LLM's claimed characterization against objective PR signals.
 */
function verifyCharacterization(claimed, observed) {
  const errors = [];
  const warnings = [];

  if (!isPlainObject(claimed)) {
    errors.push({
      code: 'E_MISSING_CHARACTERIZATION',
      message: 'Missing characterization object in review draft.',
    });
    return {
      valid: false,
      effectiveType: observed.expectedTypes[0] || 'general',
      errors,
      warnings,
    };
  }

  if (!PR_TYPES.includes(claimed.type)) {
    errors.push({
      code: 'E_INVALID_PR_TYPE',
      message: `Invalid characterization.type "${claimed.type}". Expected one of: ${PR_TYPES.join(', ')}.`,
    });
  }

  if (!claimed.summary || !String(claimed.summary).trim()) {
    errors.push({
      code: 'E_MISSING_SUMMARY',
      message: 'characterization.summary must be a non-empty string.',
    });
  }

  if (!Array.isArray(claimed.focusAreas) || claimed.focusAreas.length === 0) {
    errors.push({
      code: 'E_MISSING_FOCUS_AREAS',
      message:
        'characterization.focusAreas must contain at least 1 focus area.',
    });
  }

  if (
    PR_TYPES.includes(claimed.type) &&
    !observed.expectedTypes.includes(claimed.type)
  ) {
    errors.push({
      code: 'E_CHARACTERIZATION_MISMATCH',
      message: `Claimed PR type "${claimed.type}" contradicts observed PR signals (expected: ${observed.expectedTypes.join(' | ')}).`,
    });
  }

  if (
    observed.hasCrossPlatformSignals &&
    claimed.type !== 'cross_platform_migration' &&
    !observed.isRevert
  ) {
    warnings.push({
      code: 'W_CROSS_PLATFORM_SIGNALS_PRESENT',
      message:
        'Observed cross-platform files/symbols; cross-platform alignment boost enabled automatically.',
    });
  }

  let effectiveType = observed.expectedTypes[0] || 'general';
  if (observed.isRevert) {
    effectiveType = 'revert';
  } else if (observed.isDepsOrCi) {
    effectiveType = 'deps_or_ci';
  } else if (
    PR_TYPES.includes(claimed.type) &&
    observed.expectedTypes.includes(claimed.type)
  ) {
    effectiveType = claimed.type;
  }

  return {
    valid: errors.length === 0,
    effectiveType,
    errors,
    warnings,
  };
}

/**
 * Compute deterministic SignalScore (0-100) for a single candidate finding.
 */
function scoreFinding(finding, options = {}) {
  const {
    effectiveType = 'core_feature',
    observed = {},
    fileHunks = Object.create(null),
    deletionHunks = Object.create(null),
    deletedFiles = new Set(),
    hasDiff = false,
    repoRoot = null,
    existingThreads = [],
    latestPushFiles,
    mapDefectLine,
    mode = 'soft',
  } = options;

  const title = String(finding.title || '').trim();
  const problem = String(finding.problem || '').trim();
  const combinedText = `${title}\n${problem}`;
  const file = normalizePath(finding.file);
  const line =
    typeof finding.line === 'number' && Number.isFinite(finding.line)
      ? finding.line
      : null;
  const hasExplicitAnchorLine =
    typeof finding.anchorLine === 'number' &&
    Number.isFinite(finding.anchorLine);
  const anchorFile = normalizePath(finding.anchorFile || finding.file);
  const anchorLine = hasExplicitAnchorLine ? finding.anchorLine : line;

  const severity = SEVERITIES.has(finding.severity) ? finding.severity : 'P2';
  const confidence = parseConfidence(finding.confidence);

  // Anti-gaming reclassification: detect a11y/motion nitpicks unless category is core safety/runtime
  let effectiveCategory = FINDING_CATEGORIES.includes(finding.category)
    ? finding.category
    : 'edge_case';
  const reclassifiedReasons = [];

  if (
    A11Y_OR_MOTION_RE.test(combinedText) &&
    effectiveCategory !== 'a11y_or_motion' &&
    !RECLASSIFY_EXEMPT_CATEGORIES.has(effectiveCategory) &&
    !(severity === 'P0' && HIGH_RISK_SAFETY_CATEGORIES.has(effectiveCategory))
  ) {
    effectiveCategory = 'a11y_or_motion';
    reclassifiedReasons.push('reclassified_to_a11y_or_motion');
  }

  let baseImpact = BASE_IMPACT[effectiveCategory] ?? 18;
  const typeMatrix =
    TYPE_ALIGNMENT_MATRIX[effectiveType] || TYPE_ALIGNMENT_MATRIX.core_feature;
  let typeAlignment = typeMatrix[effectiveCategory] ?? 0.5;

  // Dynamic signal-based alignment adjustments
  if (observed.isA11yTarget && effectiveCategory === 'a11y_or_motion') {
    baseImpact = 32;
    typeAlignment = 1.5;
  }
  if (
    observed.hasCrossPlatformSignals &&
    !observed.isRevert &&
    [
      'cross_platform_divergence',
      'half_migration',
      'code_duplication',
    ].includes(effectiveCategory)
  ) {
    typeAlignment = Math.max(typeAlignment, 1.4);
  }
  if (
    observed.hasSecurityCriticalSignals &&
    ['security', 'funds_loss', 'data_corruption'].includes(effectiveCategory)
  ) {
    typeAlignment = Math.max(typeAlignment, 1.4);
  }

  // Evidence verification (0-40)
  const evidence = isPlainObject(finding.evidence) ? finding.evidence : {};
  const isExplicitLeftSide = normalizedFindingSide(finding) === 'LEFT';
  const hasAnchorLine =
    typeof anchorLine === 'number' &&
    Number.isFinite(anchorLine) &&
    anchorLine >= 1;
  // A LEFT-side finding without an explicit right-side anchorLine cannot attach to a RIGHT hunk
  const canCheckRightAnchor = !isExplicitLeftSide || hasExplicitAnchorLine;
  let inDiffVerified =
    Boolean(evidence.inDiff) && hasAnchorLine && canCheckRightAnchor;
  let inDeletionHunk = false;
  let inModifiedFileWithoutLine = false;
  if (hasDiff) {
    inDiffVerified =
      canCheckRightAnchor &&
      isLineInDiffHunks(fileHunks, anchorFile, anchorLine);
    const hasOnlyDeletionsFor = (targetPath) => {
      const norm = normalizePath(targetPath);
      return (
        Boolean(norm) &&
        !(fileHunks[norm] && fileHunks[norm].length > 0) &&
        Boolean(deletionHunks[norm] && deletionHunks[norm].length > 0)
      );
    };
    const isBaseSideLocation =
      isExplicitLeftSide ||
      deletedFiles.has(file) ||
      deletedFiles.has(anchorFile) ||
      hasOnlyDeletionsFor(file) ||
      hasOnlyDeletionsFor(anchorFile);
    inDeletionHunk =
      isBaseSideLocation &&
      (isLineInDiffHunks(deletionHunks, file, line) ||
        isLineInDiffHunks(deletionHunks, anchorFile, anchorLine));
    if (line === null && !hasExplicitAnchorLine && file) {
      inModifiedFileWithoutLine =
        Boolean(fileHunks[file] && fileHunks[file].length > 0) ||
        Boolean(deletionHunks[file] && deletionHunks[file].length > 0);
    }
  }
  const hasValidInlineAnchor =
    Boolean(anchorFile) &&
    hasAnchorLine &&
    canCheckRightAnchor &&
    inDiffVerified;
  const inDiffEvidence =
    inDiffVerified || inDeletionHunk || inModifiedFileWithoutLine;

  const hasRawProof =
    Boolean(String(evidence.executionPath || '').trim()) ||
    Boolean(String(evidence.reproduction || '').trim());
  const isSpeculative =
    !hasRawProof &&
    (SPECULATIVE_TITLE_RE.test(title) || IMPERATIVE_CHECK_TITLE_RE.test(title));
  const hasConcreteProof = !isSpeculative && hasRawProof;

  // Verify referenced repository files (codeReferences or existingReuseTargets) strictly inside repoRoot
  const verifiedCodeRefs = [];
  const missingCodeRefs = [];
  const rawRefs = [
    ...(Array.isArray(evidence.existingReuseTargets)
      ? evidence.existingReuseTargets
      : []),
    ...(Array.isArray(evidence.codeReferences) ? evidence.codeReferences : []),
  ];
  for (const raw of rawRefs) {
    if (isVerifiedRepoFile(repoRoot, raw)) {
      verifiedCodeRefs.push(raw);
    } else if (raw && typeof raw === 'string') {
      missingCodeRefs.push(raw);
    }
  }

  let evidenceScore = 0;
  const evidenceNotes = [];
  if (inDiffEvidence) {
    evidenceScore += 15;
    let diffNote = 'in_deletion_diff(+15)';
    if (inDiffVerified) {
      diffNote = 'in_diff(+15)';
    } else if (inModifiedFileWithoutLine) {
      diffNote = 'in_diff_file(+15)';
    }
    evidenceNotes.push(diffNote);
  }
  if (hasConcreteProof) {
    evidenceScore += 15;
    evidenceNotes.push('concrete_proof(+15)');
  }
  if (verifiedCodeRefs.length > 0) {
    evidenceScore += 10;
    evidenceNotes.push(`verified_refs:${verifiedCodeRefs.length}(+10)`);
  }

  // Noise & spiral penalties
  let noisePenalty = 0;
  const penaltyReasons = [];

  if (isSpeculative) {
    noisePenalty += 25;
    penaltyReasons.push('speculative_question(-25)');
  }

  // Only penalize pre-existing issues when explicitly marked pre-existing, OR out-of-diff without proof linking to this diff
  const isPreExisting =
    finding.isPreExisting === true ||
    (finding.isPreExisting !== false &&
      hasDiff &&
      !inDiffEvidence &&
      !hasConcreteProof);
  if (isPreExisting) {
    noisePenalty += 30;
    penaltyReasons.push('pre_existing(-30)');
  }

  if (observed.isFollowUpRound && severity === 'P2') {
    noisePenalty += 35;
    penaltyReasons.push('follow_up_round_p2_spiral(-35)');
  }

  if (repoRoot && missingCodeRefs.length > 0 && verifiedCodeRefs.length === 0) {
    noisePenalty += 15;
    penaltyReasons.push('unverified_code_ref(-15)');
  }

  // Duplicate unresolved thread handling: NEVER penalize score or drop blockers; route to REPLY_THREAD
  const matchesOpenThread = (th, mapper) => {
    if (!isPlainObject(th) || th.isResolved || !th.id) return false;
    if (finding.existingThreadId) return th.id === finding.existingThreadId;
    return matchesOpenThreadFinding(
      th,
      {
        title,
        file,
        line,
        anchorFile,
        anchorLine,
        side: isExplicitLeftSide ? 'LEFT' : 'RIGHT',
        hasValidInlineAnchor,
      },
      { allowMissingLine: true, mapDefectLine: mapper },
    );
  };
  let matchedThread = existingThreads.find((th) => matchesOpenThread(th));
  if (!matchedThread && mapDefectLine && !finding.existingThreadId) {
    const mapped = existingThreads.filter((th) =>
      matchesOpenThread(th, mapDefectLine),
    );
    if (mapped.length === 1) [matchedThread] = mapped;
  }
  const duplicateOfThreadId = matchedThread ? matchedThread.id : null;

  const reviewWave = Math.max(
    1,
    Number(observed.reviewWave || (observed.isFollowUpRound ? 2 : 1)) || 1,
  );
  const hasNewEvidence = hasCurrentDiffEvidence(
    finding.newEvidence,
    fileHunks,
    deletionHunks,
    options.filesWithAdditions,
  );
  let waveDecayApplied = false;
  if (
    reviewWave >= 3 &&
    severity === 'P1' &&
    !hasConcreteProof &&
    !hasNewEvidence &&
    finding.isNewRegressionInLatestPush !== true &&
    latestPushFiles instanceof Set &&
    file &&
    anchorFile &&
    !latestPushFiles.has(file) &&
    !latestPushFiles.has(anchorFile) &&
    WAVE_DECAY_CATEGORIES.has(effectiveCategory) &&
    !duplicateOfThreadId
  ) {
    waveDecayApplied = true;
    typeAlignment = Number((typeAlignment * 0.5).toFixed(2));
    noisePenalty += 25;
    penaltyReasons.push(`wave_${reviewWave}_nitpick_decay(-25,x0.5)`);
  }

  const weightedImpact = Number((baseImpact * typeAlignment).toFixed(2));
  const rawScore = weightedImpact + evidenceScore - noisePenalty;
  const signalScore = clamp(Math.round(rawScore), 0, 100);

  const publishThreshold =
    severity === 'P0'
      ? THRESHOLDS.PUBLISH_P0_MIN_SCORE
      : THRESHOLDS.PUBLISH_MIN_SCORE;

  // Inline publication eligibility: P0 (any confidence) or P1 with high confidence
  const meetsInlineEligibility =
    severity === 'P0' || (severity === 'P1' && confidence === 'high');

  let preliminaryDecision = 'DROP';
  if (
    !isSpeculative &&
    meetsInlineEligibility &&
    (hasValidInlineAnchor || Boolean(duplicateOfThreadId)) &&
    signalScore >= publishThreshold &&
    typeAlignment > 0
  ) {
    preliminaryDecision = 'PUBLISH';
  } else if (
    !isSpeculative &&
    (signalScore >= THRESHOLDS.SUMMARY_MIN_SCORE ||
      (meetsInlineEligibility &&
        !hasValidInlineAnchor &&
        signalScore >= publishThreshold)) &&
    typeAlignment > 0
  ) {
    preliminaryDecision = 'SUMMARY_ONLY';
    if (meetsInlineEligibility && !hasValidInlineAnchor) {
      penaltyReasons.push('missing_valid_diff_anchor');
    }
  }

  // High-risk P0 safety valve in pilot modes (shadow/soft): preserve non-speculative, non-pre-existing high-risk P0s
  let safetyValveApplied = false;
  if (
    preliminaryDecision === 'DROP' &&
    mode !== 'strict' &&
    !isSpeculative &&
    finding.isPreExisting !== true &&
    severity === 'P0' &&
    HIGH_RISK_SAFETY_CATEGORIES.has(effectiveCategory)
  ) {
    preliminaryDecision = 'SUMMARY_ONLY';
    safetyValveApplied = true;
    penaltyReasons.push('safety_valve_p0_preserved');
  }

  const publishAction = duplicateOfThreadId ? 'REPLY_THREAD' : 'NEW_THREAD';

  return {
    ...finding,
    file,
    line,
    anchorFile,
    anchorLine,
    severity,
    confidence,
    effectiveCategory,
    publishAction,
    duplicateOfThreadId,
    replyMatchesAnchor: replyMatchesAnchor(
      matchedThread,
      anchorFile,
      anchorLine,
    ),
    // Only the matched review decision can request non-author confirmation.
    requiresNonAuthorConfirm: undefined,
    priorClosedDecision: undefined,
    scoreBreakdown: {
      baseImpact,
      typeAlignment,
      weightedImpact,
      evidenceScore,
      evidenceNotes,
      noisePenalty,
      penaltyReasons,
      reclassifiedReasons,
      verifiedCodeRefs,
      missingCodeRefs,
      hasValidInlineAnchor,
      meetsInlineEligibility,
      isSpeculative,
      safetyValveApplied,
      reviewWave,
      waveDecayApplied,
      hasNewEvidence,
    },
    signalScore,
    decision: preliminaryDecision,
  };
}

function hasCurrentDiffEvidence(
  evidence,
  fileHunks,
  deletionHunks,
  filesWithAdditions,
) {
  if (!evidence) return false;
  const file = normalizePath(evidence?.file);
  // Surviving context produces right-side ranges even for a pure deletion.
  const added =
    filesWithAdditions?.has(file) ?? Boolean(fileHunks[file]?.length);
  const side =
    evidence.side ?? (deletionHunks[file]?.length && !added ? 'LEFT' : 'RIGHT');
  return (
    typeof evidence?.explanation === 'string' &&
    Boolean(evidence.explanation.trim()) &&
    typeof evidence.file === 'string' &&
    Number.isInteger(evidence.line) &&
    (side === 'LEFT' || side === 'RIGHT') &&
    isLineInDiffHunks(
      side === 'LEFT' ? deletionHunks : fileHunks,
      evidence.file,
      evidence.line,
    )
  );
}

// GitHub applies suggestions to the original thread's range.
function replyMatchesAnchor(thread, file, line) {
  return Boolean(
    thread?.line &&
    !thread.isOutdated &&
    (!thread.startLine || thread.startLine === thread.line) &&
    normalizePath(thread.path) === file &&
    thread.line === line &&
    normalizedThreadSide(thread) === 'RIGHT',
  );
}

function findOpenFollowUp(finding, threads, mapDefectLine) {
  const location = {
    ...finding,
    hasValidInlineAnchor: finding.scoreBreakdown.hasValidInlineAnchor,
  };
  const matches = threads.filter(
    (thread) =>
      isPlainObject(thread) &&
      !thread.isResolved &&
      thread.id &&
      matchesOpenThreadFinding(thread, location, {
        requireDefectLocationForAlternateAnchor: true,
        mapDefectLine,
      }),
  );
  return matches.length === 1 ? matches[0] : null;
}

function closedThreadActions(scored, threads, mapDefectLine) {
  const closed = threads.filter(
    (thread) => thread?.isResolved === true && thread.reviewerDecision?.id,
  );
  return scored.map((finding) => {
    const baselineAction = canAttachInlineComment(finding)
      ? finding.publishAction
      : 'UNANCHORED';
    const matches = closed.filter((thread) => {
      const threadPath = normalizePath(thread.path);
      if (finding.existingThreadId)
        return (
          thread.id === finding.existingThreadId &&
          (threadPath === finding.file || threadPath === finding.anchorFile)
        );
      if (
        !matchesThreadLocation(
          thread,
          {
            ...finding,
            hasValidInlineAnchor: finding.scoreBreakdown.hasValidInlineAnchor,
          },
          { mapDefectLine },
        )
      )
        return false;
      const title = normalizeTitleForDedup(finding.title);
      return (
        title.length >= 8 && normalizeTitleForDedup(thread.title) === title
      );
    });
    const action = {
      file: finding.file,
      title: finding.title,
      baselineAction,
      action: baselineAction,
    };
    if (
      matches.length !== 1 ||
      (baselineAction === 'REPLY_THREAD' && !finding.existingThreadId)
    )
      return action;

    const [thread] = matches;
    const { hasNewEvidence, hasValidInlineAnchor } = finding.scoreBreakdown;
    const canPublishNewThread =
      hasNewEvidence && hasValidInlineAnchor && finding.decision === 'PUBLISH';
    const requiresNonAuthorConfirm =
      !canPublishNewThread &&
      finding.severity === 'P0' &&
      thread.reviewerDecision.byPrAuthor === true;
    let nextAction = 'KEEP_CLOSED';
    if (canPublishNewThread) {
      nextAction = 'NEW_THREAD';
    } else if (hasNewEvidence || requiresNonAuthorConfirm) {
      nextAction = 'SUMMARY_ONLY';
    }
    return {
      ...action,
      action: nextAction,
      threadId: thread.id,
      decisionCommentId: thread.reviewerDecision.id,
      decisionByPrAuthor: thread.reviewerDecision.byPrAuthor,
      ...(requiresNonAuthorConfirm && { requiresNonAuthorConfirm: true }),
    };
  });
}

/**
 * Evaluate a full review draft against PR context and diff.
 */
function evaluateReview(draft, prContext = {}, options = {}) {
  const mode = GATE_MODES.has(options.mode) ? options.mode : 'soft';
  const closedThreadShadow =
    mode === 'shadow' && options.closedThreadShadow === true;
  const inputErrors = Array.isArray(options.initialErrors)
    ? options.initialErrors.filter(
        (err) => isPlainObject(err) && typeof err.code === 'string',
      )
    : [];

  if (!isPlainObject(draft)) {
    inputErrors.push({
      code: 'E_INVALID_DRAFT_OBJECT',
      message: 'Review draft must be a plain JSON object.',
    });
  }
  const safeDraft = isPlainObject(draft) ? draft : {};
  const safeContext = isPlainObject(prContext) ? prContext : {};

  // Independently collected prContext is the source of truth for PR identity
  const contextPrNumber = safeContext.prNumber ?? safeContext.number;
  const resolvedPrNumber = contextPrNumber ?? safeDraft.prNumber ?? null;
  const contextSha = safeContext.headSha ?? safeContext.headRefOid;
  const resolvedHeadSha = contextSha ?? safeDraft.headSha ?? null;
  if (
    closedThreadShadow &&
    (!contextPrNumber ||
      !safeDraft.prNumber ||
      !contextSha ||
      !safeDraft.headSha ||
      !safeContext.diffText)
  ) {
    inputErrors.push({
      code: 'E_CLOSED_THREAD_SHADOW_CONTEXT',
      message:
        'Closed-thread shadow requires matching PR number and head SHA in draft and context, and the current PR diff.',
    });
  }
  if (
    contextPrNumber !== undefined &&
    contextPrNumber !== null &&
    safeDraft.prNumber !== undefined &&
    safeDraft.prNumber !== null &&
    Number(contextPrNumber) !== Number(safeDraft.prNumber)
  ) {
    inputErrors.push({
      code: 'E_CONTEXT_MISMATCH',
      message: `Draft prNumber (${safeDraft.prNumber}) does not match independently collected context (${contextPrNumber}).`,
    });
  }
  if (
    contextSha &&
    safeDraft.headSha &&
    String(contextSha) !== String(safeDraft.headSha)
  ) {
    inputErrors.push({
      code: 'E_CONTEXT_MISMATCH',
      message: `Draft headSha (${safeDraft.headSha}) does not match independently collected context (${contextSha}).`,
    });
  }
  if (!Array.isArray(safeDraft.findings)) {
    inputErrors.push({
      code: 'E_MISSING_FINDINGS_ARRAY',
      message: 'Review draft must include an explicit "findings" array.',
    });
  }

  const observed = extractObservedProfile(safeContext);
  const characterizationCheck = verifyCharacterization(
    safeDraft.characterization,
    observed,
  );
  const diffText = String(safeContext.diffText || '');
  const hasDiff = diffText.trim().length > 0;
  const {
    rightHunks: fileHunks,
    deletionHunks,
    deletedFiles,
    filesWithAdditions,
  } = parseUnifiedDiffIndex(diffText);

  const rawFindings = Array.isArray(safeDraft.findings)
    ? safeDraft.findings
    : [];
  const validFindings = [];
  for (let i = 0; i < rawFindings.length; i += 1) {
    if (isPlainObject(rawFindings[i])) {
      validFindings.push(rawFindings[i]);
    } else {
      inputErrors.push({
        code: 'E_INVALID_FINDING_ENTRY',
        message: `findings[${i}] must be a plain JSON object.`,
      });
    }
  }

  const latestPushFiles =
    Array.isArray(safeContext.latestPushFiles) &&
    safeContext.latestPushFiles.every((name) => normalizePath(name))
      ? new Set(safeContext.latestPushFiles.map(normalizePath))
      : null;
  const existingThreads = Array.isArray(safeContext.existingThreads)
    ? safeContext.existingThreads
    : [];
  const mapDefectLine = createDefectLineMapper(options.repoRoot, contextSha);
  const scored = validFindings.map((f) =>
    scoreFinding(f, {
      effectiveType: characterizationCheck.effectiveType,
      observed,
      fileHunks,
      deletionHunks,
      deletedFiles,
      filesWithAdditions,
      hasDiff,
      repoRoot: options.repoRoot || null,
      latestPushFiles,
      mapDefectLine,
      existingThreads,
      mode,
    }),
  );

  // Sort by severity rank (P0 > P1 > P2), then signalScore descending
  const sevRank = { P0: 0, P1: 1, P2: 2 };
  scored.sort((a, b) => {
    if (sevRank[a.severity] !== sevRank[b.severity]) {
      return sevRank[a.severity] - sevRank[b.severity];
    }
    return b.signalScore - a.signalScore;
  });

  // Block inline publication when draft PR/SHA contradicts independently collected context
  const hasContextMismatch = inputErrors.some(
    (err) => err.code === 'E_CONTEXT_MISMATCH',
  );
  if (hasContextMismatch) {
    for (const item of scored) {
      if (item.decision === 'PUBLISH') {
        item.decision = 'SUMMARY_ONLY';
        item.scoreBreakdown.penaltyReasons.push('stale_context_mismatch');
      }
    }
  }

  // Keep verified blockers in the verdict without spending a live inline slot
  // on a decided duplicate. Shadow mode continues to show the original baseline.
  if (mode !== 'shadow' && existingThreads.length > 0) {
    const actions = closedThreadActions(scored, existingThreads, mapDefectLine);
    scored.forEach((item, index) => {
      const { action, threadId, decisionCommentId, requiresNonAuthorConfirm } =
        actions[index];
      if (threadId && item.scoreBreakdown.hasNewEvidence) {
        item.priorClosedDecision = { threadId, decisionCommentId };
        if (action === 'NEW_THREAD') {
          const followUp =
            item.existingThreadId === threadId
              ? findOpenFollowUp(item, existingThreads, mapDefectLine)
              : null;
          if (followUp) {
            item.publishAction = 'REPLY_THREAD';
            item.duplicateOfThreadId = followUp.id;
            item.replyMatchesAnchor = replyMatchesAnchor(
              followUp,
              item.anchorFile,
              item.anchorLine,
            );
          }
          return;
        }
      }
      if (item.isNewRegressionInLatestPush === true) return;
      if (requiresNonAuthorConfirm) item.requiresNonAuthorConfirm = true;
      if (
        item.decision === 'PUBLISH' &&
        item.publishAction === 'NEW_THREAD' &&
        ['KEEP_CLOSED', 'SUMMARY_ONLY'].includes(action)
      ) {
        item.decision = 'SUMMARY_ONLY';
        item.scoreBreakdown.penaltyReasons.push(CLOSED_DUPLICATE_REASON);
      }
    });
  }

  // Score-driven publishing: publish all qualifying findings by default; optional caller cap if explicitly set
  const maxInlineComments =
    typeof options.maxInlineComments === 'number' &&
    options.maxInlineComments > 0
      ? options.maxInlineComments
      : null;
  if (maxInlineComments !== null) {
    let publishCount = 0;
    for (const item of scored) {
      if (item.decision === 'PUBLISH') {
        if (publishCount < maxInlineComments) {
          publishCount += 1;
        } else {
          item.decision = 'SUMMARY_ONLY';
          item.scoreBreakdown.penaltyReasons.push('capped_over_caller_limit');
        }
      }
    }
  }

  const published = scored.filter((f) => f.decision === 'PUBLISH');
  const summaryOnly = scored.filter((f) => f.decision === 'SUMMARY_ONLY');
  const dropped = scored.filter((f) => f.decision === 'DROP');

  const gateErrors = [
    ...inputErrors,
    ...(characterizationCheck.valid ? [] : characterizationCheck.errors),
  ];

  // Compute merge verdict from all verified non-speculative, non-pre-existing blockers
  const verifiedBlockers = [...published, ...summaryOnly].filter(
    (f) =>
      !f.scoreBreakdown.isSpeculative &&
      f.isPreExisting !== true &&
      ((f.severity === 'P0' &&
        (f.decision === 'PUBLISH' ||
          f.signalScore >= THRESHOLDS.SUMMARY_MIN_SCORE ||
          f.scoreBreakdown.safetyValveApplied)) ||
        (f.severity === 'P1' &&
          f.confidence === 'high' &&
          f.signalScore >= THRESHOLDS.SUMMARY_MIN_SCORE)),
  );
  const hasP0Blocker = verifiedBlockers.some((f) => f.severity === 'P0');
  const hasHighP1Blocker = verifiedBlockers.some(
    (f) =>
      f.severity === 'P1' &&
      f.signalScore >= THRESHOLDS.REQUEST_CHANGES_P1_MIN_SCORE,
  );

  let verdict = 'APPROVE';
  if (hasP0Blocker || hasHighP1Blocker) {
    verdict = 'REQUEST_CHANGES';
  } else if (
    published.length > 0 ||
    verifiedBlockers.length > 0 ||
    gateErrors.length > 0
  ) {
    verdict = 'COMMENT';
  }

  return {
    mode,
    ...(closedThreadShadow && {
      closedThreadShadow:
        inputErrors.length === 0
          ? closedThreadActions(scored, existingThreads, mapDefectLine)
          : [],
    }),
    status: gateErrors.length === 0 ? 'ok' : 'validation_errors',
    gateErrors,
    prNumber: resolvedPrNumber,
    headSha: resolvedHeadSha,
    observedProfile: observed,
    characterizationCheck,
    claimedCharacterization: safeDraft.characterization || null,
    verdict,
    counts: {
      totalCandidates: scored.length,
      published: published.length,
      summaryOnly: summaryOnly.length,
      dropped: dropped.length,
    },
    published,
    summaryOnly,
    dropped,
    allScored: scored,
  };
}

function formatNewEvidence(f) {
  return `**新证据** \`${f.newEvidence.file}:${f.newEvidence.line}\` ${f.newEvidence.explanation}`;
}

function formatInlineBody(f) {
  const isBaseSide = normalizedFindingSide(f) === 'LEFT';
  const isAlternateAnchor =
    isBaseSide || f.anchorFile !== f.file || f.anchorLine !== f.line;
  const isReply = f.publishAction === 'REPLY_THREAD';
  const locationNote =
    isAlternateAnchor || isReply
      ? `> 实际缺陷位置：\`${f.file}${f.line ? `:${f.line}` : ''}\`${isBaseSide ? '（base/LEFT 删除行）' : ''}\n`
      : '';
  let suggestionBlock = '';
  if (f.autoFix) {
    suggestionBlock =
      isAlternateAnchor || (isReply && !f.replyMatchesAnchor)
        ? `\n**建议修复（请应用至实际缺陷位置 \`${f.file}${f.line ? `:${f.line}` : ''}\`）:**\n\`\`\`\n${f.autoFix}\n\`\`\``
        : `\n**建议修复:**\n\`\`\`suggestion\n${f.autoFix}\n\`\`\``;
  } else if (f.suggestedFix) {
    suggestionBlock = `\n**建议修复:** ${f.suggestedFix}`;
  }

  return [
    `**[${f.severity}] ${f.title}**（SignalScore: ${f.signalScore}/100）`,
    '',
    locationNote ? locationNote.trim() : null,
    f.problem,
    (isReply || f.priorClosedDecision) && f.scoreBreakdown.hasNewEvidence
      ? formatNewEvidence(f)
      : null,
    f.impact ? `**影响**: ${f.impact}` : null,
    suggestionBlock ? suggestionBlock.trim() : null,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function canAttachInlineComment(f) {
  return (
    Boolean(f.duplicateOfThreadId) ||
    (Boolean(f.anchorFile) &&
      typeof f.anchorLine === 'number' &&
      f.anchorLine >= 1 &&
      Boolean(f.scoreBreakdown && f.scoreBreakdown.hasValidInlineAnchor))
  );
}

function buildPublishPayload(result) {
  if (result.closedThreadShadow) return null;

  // In shadow mode, pass through all anchored findings while keeping unanchored ones separate (never trigger 422)
  const sourceItems =
    result.mode === 'shadow'
      ? result.allScored || result.published
      : result.published;

  const comments = [];
  const unanchoredComments = [];

  for (const f of sourceItems) {
    const canAttach = canAttachInlineComment(f);

    const entry = {
      action: f.publishAction || 'NEW_THREAD',
      replyToThreadId: f.duplicateOfThreadId || null,
      path: f.anchorFile || f.file,
      line: f.anchorLine || f.line,
      side: 'RIGHT',
      severity: f.severity,
      confidence: f.confidence,
      signalScore: f.signalScore,
      gateDecision: f.decision,
      ...(f.priorClosedDecision && {
        priorClosedDecision: f.priorClosedDecision,
      }),
      body: formatInlineBody(f),
    };

    if (canAttach) {
      comments.push(entry);
    } else {
      unanchoredComments.push(entry);
    }
  }

  return {
    mode: result.mode || 'soft',
    status: result.status || 'ok',
    prNumber: result.prNumber,
    headSha: result.headSha,
    verdict: result.verdict,
    appendixMarkdown: renderMarkdownReport(result),
    comments,
    unanchoredComments,
  };
}

/**
 * Render a scoring appendix Markdown block (designed to complement the Unified Report Format).
 */
function renderMarkdownReport(result) {
  const verdictLabel = {
    APPROVE: '✅ APPROVE（无高信噪比阻塞问题）',
    COMMENT: '⚠️ COMMENT（建议修改后复审）',
    REQUEST_CHANGES: '❌ REQUEST_CHANGES（存在高分 P0/P1 阻塞项）',
  }[result.verdict];

  const isShadow = result.mode === 'shadow';
  const shadowSourceItems = isShadow
    ? result.allScored || result.published || []
    : [];
  const shadowAnchoredCount = isShadow
    ? shadowSourceItems.filter(canAttachInlineComment).length
    : 0;
  const shadowUnanchoredCount = isShadow
    ? shadowSourceItems.length - shadowAnchoredCount
    : 0;

  const lines = [];
  lines.push(
    `### 量化门禁评分附录${result.prNumber ? `（PR #${result.prNumber}）` : ''}`,
  );
  lines.push('');
  if (result.closedThreadShadow) {
    lines.push('#### 已关闭线程影子判定（只读）', '');
    for (const err of result.gateErrors) {
      lines.push(`- \`${err.code}\` ${err.message}`);
    }
    if (result.closedThreadShadow.length === 0) {
      lines.push('本次没有可对照的发评动作。');
      return lines.join('\n');
    }
    lines.push(
      '| 发现 | 原有动作 | 试跑动作 | 原线程 |',
      '| --- | --- | --- | --- |',
    );
    for (const item of result.closedThreadShadow) {
      const actionLabel = item.requiresNonAuthorConfirm
        ? `${item.action} (P0 需非作者确认)`
        : item.action;
      lines.push(
        `| ${escapeMdCell(item.title)} | ${item.baselineAction} | ${actionLabel} | ${item.threadId ?? '–'} |`,
      );
    }
    lines.push('');
    return lines.join('\n');
  }
  lines.push(
    `- **门禁模式**: \`${result.mode}\` | **PR 定性（已核验）**: \`${result.characterizationCheck.effectiveType}\` ${result.characterizationCheck.valid ? '✅' : '⚠️ (已按客观信号自动纠偏)'}`,
  );
  if (isShadow) {
    lines.push(
      `- **Shadow 透传结果**: 候选 ${result.counts.totalCandidates} 条 → **实际透传 ${shadowAnchoredCount} 条行内评论**（未锚定 ${shadowUnanchoredCount} 条不发内联）`,
    );
    lines.push(
      `- **门禁模拟对照**: 建议发布 ${result.counts.published} 条 / 仅报告 ${result.counts.summaryOnly} 条 / 模拟过滤 ${result.counts.dropped} 条`,
    );
  } else {
    lines.push(
      `- **门禁筛选结果**: 候选 ${result.counts.totalCandidates} 条 → **发布 ${result.counts.published} 条** / 仅报告 ${result.counts.summaryOnly} 条 / 自动过滤 ${result.counts.dropped} 条`,
    );
  }
  lines.push(`- **门禁判定**: ${verdictLabel}`);
  if (!isShadow) {
    for (const finding of result.summaryOnly) {
      if (finding.requiresNonAuthorConfirm)
        lines.push(
          `- **P0 需非作者确认** ${escapeMdCell(finding.title)}（\`${finding.file}${finding.line ? `:${finding.line}` : ''}\`）`,
        );
    }
  }
  lines.push('');

  if (Array.isArray(result.gateErrors) && result.gateErrors.length > 0) {
    lines.push('> [!WARNING]');
    lines.push(
      '> 门禁校验发现以下输入/定性问题（`soft`/`shadow` 模式下未阻断流程）：',
    );
    for (const err of result.gateErrors) {
      lines.push(`> - \`${err.code}\`: ${err.message}`);
    }
    lines.push('');
  }

  if (result.published.length === 0) {
    if (result.gateErrors.length === 0) {
      if (isShadow) {
        lines.push(
          shadowAnchoredCount > 0
            ? `门禁模拟判定为 0 条达到发布阈值；当前 \`shadow\` 模式实际透传 ${shadowAnchoredCount} 条已锚定候选评论用于对照观察。`
            : '未发现达到行内发布阈值的高信噪比问题，`shadow` 模式实际透传 0 条行内评论。',
        );
      } else {
        const duplicateCount = result.summaryOnly.filter((finding) =>
          finding.scoreBreakdown.penaltyReasons.includes(
            CLOSED_DUPLICATE_REASON,
          ),
        ).length;
        lines.push(
          duplicateCount > 0
            ? `有 ${duplicateCount} 条问题达到行内发布阈值。对应讨论已有明确结论，本轮没有新证据或新回归，因此仅保留在报告中，不重复发布行内评论。`
            : '未发现达到行内发布阈值的高信噪比问题，本次发布 0 条行内评论。',
        );
      }
      lines.push('');
    }
  } else {
    lines.push(
      '| 优先级 | 置信度 | SignalScore | 动作 | 类别 | 文件 | 标题 | 分数拆解 |',
    );
    lines.push('|---|---|---:|---|---|---|---|---|');
    for (const f of result.published) {
      const b = f.scoreBreakdown;
      const loc = f.anchorLine
        ? `\`${f.anchorFile}:${f.anchorLine}\``
        : `\`${f.anchorFile}\``;
      const breakdown = `${b.baseImpact}×${b.typeAlignment} +${b.evidenceScore} -${b.noisePenalty}`;
      lines.push(
        `| **${f.severity}** | \`${f.confidence}\` | **${f.signalScore}** | \`${f.publishAction}\` | \`${f.effectiveCategory}\` | ${loc} | ${escapeMdCell(f.title)} | \`${breakdown}\` |`,
      );
    }
    lines.push('');
  }

  const filteredCount = result.summaryOnly.length + result.dropped.length;
  if (filteredCount > 0) {
    lines.push('<details>');
    lines.push(
      isShadow
        ? `<summary>🔍 门禁模拟未达内联阈值明细（共 ${filteredCount} 条：仅报告 ${result.summaryOnly.length} 条 / 模拟过滤 ${result.dropped.length} 条，点击展开核查）</summary>`
        : `<summary>🔍 门禁未发内联评论明细（共 ${filteredCount} 条：仅报告 ${result.summaryOnly.length} 条 / 自动过滤 ${result.dropped.length} 条，点击展开核查）</summary>`,
    );
    lines.push('');
    if (result.summaryOnly.length > 0) {
      lines.push('#### 仅报告（SUMMARY_ONLY）');
      for (const f of result.summaryOnly) {
        const valve = f.scoreBreakdown.safetyValveApplied
          ? ' ⚠️ `safety_valve_p0_preserved`'
          : '';
        lines.push(
          `- [${f.severity}][${f.confidence}][Score ${f.signalScore}] \`${f.file}${f.line ? `:${f.line}` : ''}\` — ${escapeMdCell(f.title)}${valve}`,
        );
        if (f.priorClosedDecision) lines.push(`  - ${formatNewEvidence(f)}`);
      }
      lines.push('');
    }
    if (result.dropped.length > 0) {
      lines.push('#### 自动过滤（DROPPED）');
      for (const f of result.dropped) {
        const reasons = [
          ...f.scoreBreakdown.reclassifiedReasons,
          ...f.scoreBreakdown.penaltyReasons,
        ];
        lines.push(
          `- [Score ${f.signalScore}] \`${f.effectiveCategory}\` \`${f.file}${f.line ? `:${f.line}` : ''}\` — ${escapeMdCell(f.title)}${reasons.length ? ` (${reasons.join(', ')})` : ''}`,
        );
      }
      lines.push('');
    }
    lines.push('</details>');
    lines.push('');
  }

  return lines.join('\n');
}

function parseCliArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function runCli(argv) {
  const args = parseCliArgs(argv);
  const cmd = args._[0] || 'evaluate';
  if (cmd === 'collect-context') {
    try {
      if (
        typeof args['github-repo'] !== 'string' ||
        typeof args.pr !== 'string'
      ) {
        throw new Error(
          'Usage: review-score-gate.js collect-context --github-repo OWNER/REPO --pr NUMBER [--out-json FILE]',
        );
      }
      const context = collectClosedThreadContext(
        args['github-repo'],
        Number(args.pr),
      );
      const json = `${JSON.stringify(context, null, 2)}\n`;
      if (typeof args['out-json'] === 'string')
        fs.writeFileSync(args['out-json'], json);
      else process.stdout.write(json);
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    }
    return;
  }
  if (cmd !== 'evaluate' || typeof args.input !== 'string' || !args.input) {
    process.stderr.write(
      'Usage: node development/scripts/review-score-gate.js evaluate --input <draft.json> [--mode shadow|soft|strict] [--closed-thread-shadow] [--context <pr-context.json>] [--diff <pr.diff>] [--repo <path>] [--out-json <validated.json>] [--out-md <appendix.md>] [--strict]\n',
    );
    process.exit(1);
  }

  let mode = 'soft';
  const closedThreadShadow = args['closed-thread-shadow'] === true;
  if (args['closed-thread-shadow'] !== undefined && !closedThreadShadow) {
    process.stderr.write('--closed-thread-shadow does not take a value.\n');
    process.exit(2);
  }
  if (args.strict) {
    mode = 'strict';
  } else if (args.mode !== undefined) {
    if (typeof args.mode !== 'string' || !GATE_MODES.has(args.mode)) {
      process.stderr.write(
        `Invalid --mode "${args.mode}". Expected one of: shadow, soft, strict.\n`,
      );
      process.exit(1);
    }
    mode = args.mode;
  }
  if (
    closedThreadShadow &&
    (mode !== 'shadow' || typeof args.context !== 'string' || args.diff)
  ) {
    process.stderr.write(
      '--closed-thread-shadow requires --mode shadow and collected --context containing the PR diff.\n',
    );
    process.exit(2);
  }

  const rawDraftText = fs.readFileSync(args.input, 'utf8');
  const parsed = parseReviewDraftSafely(rawDraftText);

  if (mode === 'strict' && (!parsed.ok || parsed.recoveredFromFence)) {
    const reason = parsed.recoveredFromFence
      ? 'Strict mode requires raw valid JSON without Markdown code fences or surrounding prose.'
      : `Draft JSON parse failed: ${parsed.error}`;
    process.stderr.write(`${reason}\n`);
    process.exit(2);
  }

  if (!parsed.ok) {
    const fallbackResult = {
      mode,
      ...(closedThreadShadow && {
        closedThreadShadow: [],
        publishPayload: null,
      }),
      status: 'fallback_passthrough',
      gateErrors: [{ code: 'E_INVALID_DRAFT_JSON', message: parsed.error }],
      rawDraft: rawDraftText,
      rawDraftPreview: rawDraftText.slice(0, 500),
    };
    if (typeof args['out-json'] === 'string') {
      fs.writeFileSync(
        args['out-json'],
        JSON.stringify(fallbackResult, null, 2),
      );
    }
    if (typeof args['out-md'] === 'string') {
      fs.writeFileSync(
        args['out-md'],
        `> ⚠️ Review score gate entered \`fallback_passthrough\` (${parsed.error}). Pipeline was not blocked; original draft preserved below.\n\n${rawDraftText}\n`,
      );
    }
    return;
  }

  const draft = parsed.draft;
  if (
    mode === 'strict' &&
    (typeof args.context !== 'string' || !args.context)
  ) {
    process.stderr.write(
      'Strict mode requires independently collected PR metadata via --context <pr-context.json>.\n',
    );
    process.exit(2);
  }

  let prContext = isPlainObject(draft.prContext) ? draft.prContext : {};
  const contextErrors = [];
  if (typeof args.context === 'string' && args.context) {
    try {
      const parsedCtx = JSON.parse(fs.readFileSync(args.context, 'utf8'));
      if (!isPlainObject(parsedCtx)) {
        const message = 'Context JSON must be a plain object.';
        if (mode === 'strict') {
          process.stderr.write(`${message}\n`);
          process.exit(2);
        }
        contextErrors.push({ code: 'E_INVALID_CONTEXT_JSON', message });
        prContext = {};
      } else {
        prContext = parsedCtx;
        if (
          mode === 'strict' &&
          (!(parsedCtx.prNumber ?? parsedCtx.number) ||
            !(parsedCtx.headSha ?? parsedCtx.headRefOid))
        ) {
          process.stderr.write(
            'Strict mode requires non-empty PR identity (prNumber/number and headSha/headRefOid) in --context.\n',
          );
          process.exit(2);
        }
      }
    } catch (ctxErr) {
      const message = `Context JSON parse failed: ${ctxErr.message}`;
      if (mode === 'strict') {
        process.stderr.write(`${message}\n`);
        process.exit(2);
      }
      contextErrors.push({ code: 'E_INVALID_CONTEXT_JSON', message });
      prContext = {};
    }
  }
  if (typeof args.diff === 'string' && args.diff) {
    prContext.diffText = fs.readFileSync(args.diff, 'utf8');
  }

  const result = evaluateReview(draft, prContext, {
    repoRoot: typeof args.repo === 'string' ? args.repo : process.cwd(),
    mode,
    closedThreadShadow,
    initialErrors: contextErrors,
  });

  // In strict mode, fail before writing any output files
  if (mode === 'strict' && result.gateErrors.length > 0) {
    process.stderr.write(
      `Strict gate validation failed:\n${JSON.stringify(result.gateErrors, null, 2)}\n`,
    );
    process.exit(2);
  }

  const payload = buildPublishPayload(result);
  const reportMd = renderMarkdownReport(result);

  if (typeof args['out-json'] === 'string') {
    fs.writeFileSync(
      args['out-json'],
      JSON.stringify({ ...result, publishPayload: payload }, null, 2),
    );
  }
  if (typeof args['out-md'] === 'string') {
    fs.writeFileSync(args['out-md'], reportMd);
  }

  if (!args['out-md'] && !args['out-json']) {
    process.stdout.write(`${reportMd}\n`);
  }
}

if (require.main === module) {
  runCli(process.argv.slice(2));
}

module.exports = {
  PR_TYPES,
  GATE_MODES,
  FINDING_CATEGORIES,
  BASE_IMPACT,
  TYPE_ALIGNMENT_MATRIX,
  THRESHOLDS,
  parseConfidence,
  normalizeTitleForDedup,
  parseReviewDraftSafely,
  parseUnifiedDiffHunks,
  extractObservedProfile,
  verifyCharacterization,
  scoreFinding,
  evaluateReview,
  buildPublishPayload,
  renderMarkdownReport,
};
