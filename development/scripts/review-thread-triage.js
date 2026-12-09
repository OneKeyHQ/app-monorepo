#!/usr/bin/env node
'use strict';

/**
 * Post-review thread triage orchestrator for GitHub PRs.
 *
 * Collects existing PR review threads (from any bot or human reviewer) without
 * requiring changes to external bot pipelines, converts unresolved external
 * threads into structured candidates, evaluates them with `review-score-gate.js`,
 * cross-checks against explicit closed-thread decisions, and renders a single
 * read-only Sticky PR comment.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const { collectClosedThreadContext } = require('./review-closed-threads');
const {
  HIGH_RISK_SAFETY_CATEGORIES,
  evaluateReview,
  extractObservedProfile,
  normalizeTitleForDedup,
  parseUnifiedDiffIndex,
} = require('./review-score-gate');
const {
  parseVerificationCache,
  renderVerificationCache,
  verifyFindings,
} = require('./review-verify-findings');

const COMMENT_MARKER = '<!-- onekey-pr-review-score-gate -->';

const PRE_EXISTING_RE =
  /(?:\bthis\s+(?:(?:issue|bug|problem|finding|gap|behavior|behaviour|race)\s+)?(?:predates|already\s+existed)\b|\bpredates\s+(?:this|the)\s+pr\b|\bpre-?existing\s+(?:issue|bug|problem|defect|gap|race|vulnerability|leak|behavior|behaviour)\b|\balready\s+existed\s+(?:before|prior\s+to)\s+(?:this|the)\s+pr\b|此前已存在|原有代码已存在)/i;

const AUTOMATED_BOT_AUTHORS = new Set([
  'chatgpt-codex-connector',
  'github-advanced-security',
  'devin-ai-integration',
]);

const AUTOMATED_BODY_RE =
  /devin-finding-id=|onekey-auto-review:|codex-code-review-finding:|!\[P[0-3]\s+Badge\]|^\s*Severity:\s*`?(?:critical|severe|non-severe|moderate|low)`?\s*$|^\s*#\s*\[?[🔴🟠🟡🔵]\s*P[0-3]\b|^\s*[🔴🟠🟡🔵]\s*P[0-3]\s*[:：]|^\s*P[0-2]:\s*\[/mu;

const DUPLICATE_LINE_PROXIMITY = 15;

const SPECULATIVE_ONLY_RE =
  /^\s*(?:confirm|verify|check|double[- ]check|ensure|could this|might this|is this intentional)\b/i;

const DECLARATIVE_PROOF_RE =
  /\b(?:will|causes?|breaks?|throws?|returns?|fails?|blocks?|ignores?|drops?|leaks?|overwrites?|leaves?|skips?|allows?|exposes?|keeps?)\b|导致|无法|会|未|跳过|泄露|阻塞|忽略/i;

const REPO_PATH_RE =
  /\b(?:packages|apps|development|\.github)\/[A-Za-z0-9._/@-]+\.(?:[cm]?[jt]sx?|json|ya?ml|py|sh|md)\b/g;

function detectPipeline(author, body) {
  const login = String(author || 'unknown');
  const text = String(body || '');
  if (login === 'chatgpt-codex-connector') return 'Codex App';
  if (login === 'github-advanced-security') return 'CodeQL';
  if (login === 'devin-ai-integration') return 'Devin Bot';
  if (
    text.includes('devin-finding-id') ||
    /Severity:\s*`?(?:severe|non-severe|moderate|low|critical)`?/i.test(text)
  ) {
    return `${login} (Devin)`;
  }
  if (/^#\s*\[?[🔴🟠🟡🔵]/mu.test(text)) {
    return `${login} (CodexCN)`;
  }
  if (/^P[0-2]:\s*\[/.test(text.trim())) {
    return `${login} (AI)`;
  }
  return login;
}

function isAutomatedReviewFinding(author, body) {
  if (AUTOMATED_BOT_AUTHORS.has(String(author || ''))) return true;
  return AUTOMATED_BODY_RE.test(String(body || ''));
}

function extractSeverity(author, body) {
  if (author === 'github-advanced-security') return 'P0';
  const lines = String(body || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const heading = lines[0] || '';
  if (/\bP0\b|🔴\s*P0|!\[P0\s+Badge\]/iu.test(heading)) return 'P0';
  if (/\bP1\b|🟠\s*P1|!\[P1\s+Badge\]/iu.test(heading)) return 'P1';
  if (/\bP[23]\b|[🟡🔵]\s*P[23]|!\[P[23]\s+Badge\]/iu.test(heading)) {
    return 'P2';
  }

  const severityLine = lines
    .slice(1, 6)
    .find((line) => /^Severity:\s*/i.test(line));
  if (severityLine) {
    const severityValue = severityLine
      .replace(/^Severity:\s*/i, '')
      .replace(/`/g, '')
      .trim()
      .toLowerCase();
    if (severityValue === 'critical') return 'P0';
    if (severityValue === 'severe') return 'P1';
  }
  return 'P2';
}

function extractCleanTitle(rawTitle, body) {
  const firstLine =
    String(rawTitle || '')
      .split(/\r?\n/, 1)[0]
      .trim() ||
    String(body || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ||
    'Untitled review thread';

  let cleaned = firstLine
    .replace(
      /^\*{0,2}<sub><sub>!\[[^\]]*\]\([^)]*\)<\/sub><\/sub>\*{0,2}\s*/i,
      '',
    )
    .replace(/^#+\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/^\[?[🔴🟠🟡🔵⚪]\s*P[0-3]\]?\s*[:：-]?\s*/iu, '')
    .replace(/^\[?P[0-3]\]?\s*[:：-]\s*/i, '')
    .replace(/^CodeQL\s*\/\s*/i, 'CodeQL: ')
    .trim();

  if (cleaned.startsWith('[') && cleaned.endsWith(']') && cleaned.length > 2) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\*\*$/g, '').trim() || firstLine;
}

function inferConfidence(author, severity, body, hasProof) {
  const text = String(body || '');
  if (/🔵\s*High/i.test(text)) return 'high';
  if (/🟠\s*Medium/i.test(text)) return 'medium';
  if (/⚪\s*Low/i.test(text)) return 'low';
  if (author === 'github-advanced-security') return 'high';
  if (/Severity:\s*`?(?:critical|severe)`?/i.test(text)) return 'high';
  if (severity === 'P0') return hasProof ? 'high' : 'medium';
  if (severity === 'P1') return hasProof ? 'high' : 'medium';
  return hasProof ? 'medium' : 'low';
}

function inferCategory(author, severity, body, filePath) {
  const text = String(body || '');
  const pathText = String(filePath || '');
  if (author === 'github-advanced-security') return 'security';

  if (
    /\b(?:voiceover|talkback|screen reader|assistive technology|reduce motion|reduced[- ]motion|focus ring|aria-hidden|tabindex|keyboard navigation|foldable|hinge)\b|屏幕阅读器|无障碍|折叠屏/i.test(
      text,
    ) &&
    !/\b(?:security|signing|xss|injection|redact|token|credential)\b|安全|隐私/i.test(
      text,
    )
  ) {
    return 'a11y_or_motion';
  }

  if (
    /\b(?:verify\b[^\n]*\bbefore\b[^\n]*\bsigning|unverified|(?:auth|permission|check|guard|gate|origin|csp|policy|verification|validation|security|sandbox|allowlist|whitelist|signer|signing)\s+bypass|bypass(?:es|ed|ing)?\s+(?:the\s+)?(?:auth|permission|check|guard|gate|origin|csp|policy|verification|validation|security|sandbox|allowlist|whitelist|backup|sign)|spoof|phish|xss|html.*injection|sanitiz|redirect.*approved|allowlist|trivy|cve|vulnerab|auth.*check|backup.*gate|credential|erasure|delegation|eip-?7702|redact|telemetry|analytics.*(?:token|address|balance|wallet)|x-onekey-request-token|account-bearing|travel mode|eval\(|dangerouslySetInnerHTML)\b|安全|漏洞|注入|鉴权|隐私|脱敏|备份门槛|写入控制台/i.test(
      text,
    )
  ) {
    return 'security';
  }

  if (
    /\b(?:funds|fee limit|destination tag|wrong recipient|amount|bignumber|decimal|truncat|overflow|balance.*wrong|overpay|double spend)\b|资金|手续费上限|收款地址|金额/i.test(
      text,
    )
  ) {
    return 'funds_loss';
  }

  if (
    /\b(?:module[- ]id|strict mobile builds|import hierarchy|circular dep|podfile|lockfile|yarn\.lock|bundle|metro.*registry|i18n pull workflow)\b|循环依赖|分层|注册表/i.test(
      text,
    )
  ) {
    return 'build_registry';
  }

  if (
    /\b(?:duplicate|duplicat|third copy|reuse|share the|shared implementation)\b|重复实现|复用/i.test(
      text,
    )
  ) {
    return 'code_duplication';
  }

  if (
    /\b(?:half[- ]migration|legacy|v4 migration|v5|indexeddb|mmkv|realm|LOCAL_DB_VERSION)\b|半迁移|历史迁移/i.test(
      text,
    )
  ) {
    return 'half_migration';
  }

  if (
    /\b(?:race condition|concurrent|in-flight|out[- ]of[- ]order|stale.*(?:quote|response|request|state)|nonce|deadlock|re-entrancy)\b|竞态|并发|时序/i.test(
      text,
    )
  ) {
    return 'concurrency_race';
  }

  if (
    /\b(?:memory leak|lease|evict|unsubscribe|dispose|teardown|listener.*leak|cleanup.*unmount)\b|内存泄漏|租约|未清理/i.test(
      text,
    )
  ) {
    return 'memory_leak';
  }

  if (
    /\b(?:kit-bg|background thread|split[- ]heap|main thread|mv2|mv3|firefox|cross[- ]platform|fabric)\b|跨端|三端|后台线程/i.test(
      text,
    )
  ) {
    return /\b(?:kit-bg|background|split[- ]heap|main thread|mv2|mv3)\b|后台/i.test(
      text,
    )
      ? 'runtime_boundary'
      : 'cross_platform_divergence';
  }

  if (
    /\b(?:crash(?:es|ed|ing)?|throws?|unhandled|null|undefined|freeze|hang|infinite loop|blank)\b|崩溃|空指针|卡死/i.test(
      text,
    )
  ) {
    return 'crash';
  }

  if (
    /\b(?:corrupt|overwrite|cached|stale cache|persist|invalidation|reset.*leave|erasure|override.*stays|ignores.*changes|blocks?.*swap|wrong account|stale account)\b|数据损坏|缓存|覆盖|阻塞/i.test(
      text,
    )
  ) {
    return 'data_corruption';
  }

  if (
    /\b(?:error handling|catch|timeout|retry|fallback|reject)\b|异常处理|超时/i.test(
      text,
    )
  ) {
    return 'error_handling';
  }

  if (/\b(?:performance|re-render|slow|lag|fps|jank)\b|性能|卡顿/i.test(text)) {
    return 'performance';
  }

  if (/\/(?:vaults|signing|crypto|auth)\//i.test(pathText)) {
    return 'security';
  }
  return severity === 'P0' || severity === 'P1'
    ? 'error_handling'
    : 'edge_case';
}

function extractExecutionPath(body, title) {
  const lines = String(body || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        Boolean(line) &&
        !line.startsWith('<!--') &&
        !/^Severity:/i.test(line) &&
        !/^#+\s*(?:Problem|Impact|Recommendation|Suggested Fix)/i.test(line),
    );
  const detailLines = lines.slice(1);
  const candidate = detailLines.find((line) => line.length >= 20) || '';
  if (!candidate) return '';
  if (
    SPECULATIVE_ONLY_RE.test(title) &&
    !DECLARATIVE_PROOF_RE.test(candidate)
  ) {
    return '';
  }
  if (!DECLARATIVE_PROOF_RE.test(candidate) && detailLines.length < 2) {
    return '';
  }
  return candidate.slice(0, 240);
}

function extractCodeReferences(body) {
  const matches = String(body || '').match(REPO_PATH_RE) || [];
  return [...new Set(matches)].slice(0, 8);
}

function parseThreadToFinding(thread) {
  const body = String(thread.body || '');
  const title = extractCleanTitle(thread.title, body);
  const severity = extractSeverity(thread.author, body);
  const executionPath = extractExecutionPath(body, title);
  const hasProof = Boolean(executionPath);
  const confidence = inferConfidence(thread.author, severity, body, hasProof);
  const category = inferCategory(thread.author, severity, body, thread.path);
  const isPreExisting = PRE_EXISTING_RE.test(body);
  const codeReferences = extractCodeReferences(body);

  return {
    sourceThreadId: thread.id,
    sourceAuthor: thread.author || 'unknown',
    sourcePipeline: detectPipeline(thread.author, body),
    isOutdated: Boolean(thread.isOutdated),
    severity,
    confidence,
    category,
    file: thread.path || '',
    line: Number.isInteger(thread.line) ? thread.line : null,
    side: thread.diffSide === 'LEFT' ? 'LEFT' : 'RIGHT',
    isPreExisting,
    title,
    problem: executionPath || title,
    evidence: {
      inDiff: !thread.isOutdated && Number.isInteger(thread.line),
      side: thread.diffSide === 'LEFT' ? 'LEFT' : 'RIGHT',
      ...(executionPath ? { executionPath } : {}),
      ...(codeReferences.length > 0 ? { codeReferences } : {}),
    },
  };
}

function inferPrimaryType(observed) {
  if (
    Array.isArray(observed.expectedTypes) &&
    observed.expectedTypes.length > 0
  ) {
    return observed.expectedTypes[0];
  }
  if (observed.isRevert) return 'revert';
  if (observed.isDepsOrCi) return 'deps_or_ci';
  if (observed.hasCrossPlatformSignals) return 'cross_platform_migration';
  return 'general';
}

function buildTriageDraft(prContext, { includeResolved = false } = {}) {
  const prAuthor = prContext.author?.login || '';
  const allThreads = Array.isArray(prContext.existingThreads)
    ? prContext.existingThreads
    : [];
  const targetThreads = allThreads.filter((thread) => {
    if (!thread || !thread.id) return false;
    if (!includeResolved && thread.isResolved) return false;
    const body = String(thread.body || '').trim();
    if (!body) return false;
    if (
      prAuthor &&
      thread.author === prAuthor &&
      !isAutomatedReviewFinding(thread.author, body)
    ) {
      return false;
    }
    return true;
  });

  const observed = extractObservedProfile(prContext);
  const findings = targetThreads.map((thread) => parseThreadToFinding(thread));
  return {
    prNumber: prContext.number ?? prContext.prNumber ?? null,
    headSha: prContext.headRefOid ?? prContext.headSha ?? null,
    characterization: {
      type: inferPrimaryType(observed),
      summary: String(prContext.title || 'PR review thread triage'),
      focusAreas: observed.hasSecurityCriticalSignals ? ['security'] : [],
    },
    findings,
  };
}

function evaluatePrReviewThreads(
  prContext,
  { repoRoot = null, includeResolved = false } = {},
) {
  const draft = buildTriageDraft(prContext, { includeResolved });
  const softResult = evaluateReview(draft, prContext, {
    repoRoot,
    mode: 'soft',
  });
  const shadowResult = evaluateReview(draft, prContext, {
    repoRoot,
    mode: 'shadow',
    closedThreadShadow: true,
  });

  const closedActionEntries = shadowResult.closedThreadShadow || [];
  const closedByThreadId = new Map();
  const closedByFileTitle = new Map();
  for (const entry of closedActionEntries) {
    if (
      entry.action === 'KEEP_CLOSED' ||
      entry.requiresNonAuthorConfirm ||
      entry.threadId
    ) {
      if (entry.sourceThreadId) {
        closedByThreadId.set(entry.sourceThreadId, entry);
      } else if (entry.file) {
        closedByFileTitle.set(`${entry.file}::${entry.title}`, entry);
      }
    }
  }

  const resolvedThreadsById = new Map(
    (prContext.existingThreads || [])
      .filter((t) => t?.isResolved && t.reviewerDecision?.id)
      .map((t) => [t.id, t]),
  );

  const keptOpenByFile = new Map();
  const isNearbyLine = (a, b) =>
    a === null || b === null || Math.abs(a - b) <= DUPLICATE_LINE_PROXIMITY;
  const titlesOverlap = (a, b) => {
    const minA = /[\u4e00-\u9fff]/.test(a) ? 4 : 8;
    const minB = /[\u4e00-\u9fff]/.test(b) ? 4 : 8;
    return (
      a.length >= minA && b.length >= minB && (a.includes(b) || b.includes(a))
    );
  };
  const hasNearbyRepresentative = (file, normTitle, line) => {
    const reps = keptOpenByFile.get(file);
    if (!reps || reps.length === 0) return false;
    return reps.some(
      (rep) =>
        isNearbyLine(line, rep.line) && titlesOverlap(rep.normTitle, normTitle),
    );
  };

  const items = softResult.allScored.map((scored) => {
    const closedMatch =
      (scored.sourceThreadId && closedByThreadId.get(scored.sourceThreadId)) ||
      closedByFileTitle.get(`${scored.file}::${scored.title}`) ||
      null;
    const closedThread = closedMatch?.threadId
      ? resolvedThreadsById.get(closedMatch.threadId) || null
      : null;
    const normTitle = normalizeTitleForDedup(scored.title);

    let triageBucket = 'LOW_SIGNAL';
    let triageAction = scored.decision;
    if (closedMatch?.requiresNonAuthorConfirm) {
      triageBucket = 'CLOSED_P0_CONFIRM';
      triageAction = 'SUMMARY_ONLY (P0 需非作者确认)';
    } else if (closedMatch?.action === 'KEEP_CLOSED') {
      triageBucket = 'CLOSED_DUPLICATE';
      triageAction = 'KEEP_CLOSED';
    } else if (scored.isPreExisting) {
      triageBucket = 'PRE_EXISTING';
      triageAction = 'OUT_OF_SCOPE_PRE_EXISTING';
    } else if (hasNearbyRepresentative(scored.file, normTitle, scored.line)) {
      triageBucket = 'CROSS_BOT_DUPLICATE';
      triageAction = 'CROSS_BOT_DUP';
    } else {
      const reps = keptOpenByFile.get(scored.file) || [];
      reps.push({ id: scored.sourceThreadId, line: scored.line, normTitle });
      keptOpenByFile.set(scored.file, reps);
      if (scored.decision === 'PUBLISH') {
        triageBucket = 'ACTIONABLE';
        triageAction = 'MUST_FIX';
      } else if (scored.decision === 'SUMMARY_ONLY') {
        triageBucket = 'ADVISORY';
        triageAction = 'REVIEW_ADVISORY';
      }
    }

    return {
      sourceThreadId: scored.sourceThreadId || null,
      sourceAuthor: scored.sourceAuthor || 'unknown',
      sourcePipeline: scored.sourcePipeline || 'unknown',
      severity: scored.severity,
      confidence: scored.confidence,
      category: scored.effectiveCategory,
      signalScore: scored.signalScore,
      file: scored.file,
      line: scored.line,
      title: scored.title,
      isPreExisting: Boolean(scored.isPreExisting),
      duplicateOfThreadId: scored.duplicateOfThreadId || null,
      closedDecisionThreadId: closedMatch?.threadId || null,
      closedDecisionAuthor: closedThread?.reviewerDecision?.author || null,
      closedDecisionByPrAuthor: Boolean(closedMatch?.decisionByPrAuthor),
      requiresNonAuthorConfirm: Boolean(closedMatch?.requiresNonAuthorConfirm),
      triageBucket,
      triageAction,
      gateDecision: scored.decision,
    };
  });

  const pipelineCounts = {};
  for (const item of items) {
    pipelineCounts[item.sourcePipeline] =
      (pipelineCounts[item.sourcePipeline] || 0) + 1;
  }

  return {
    prNumber: softResult.prNumber,
    headSha: softResult.headSha,
    prType: softResult.characterizationCheck.effectiveType,
    includeResolved,
    totalThreadsEvaluated: items.length,
    pipelineCounts,
    verdict: softResult.verdict,
    counts: {
      actionable: items.filter((i) => i.triageBucket === 'ACTIONABLE').length,
      closedP0Confirm: items.filter(
        (i) => i.triageBucket === 'CLOSED_P0_CONFIRM',
      ).length,
      closedDuplicate: items.filter(
        (i) => i.triageBucket === 'CLOSED_DUPLICATE',
      ).length,
      crossBotDuplicate: items.filter(
        (i) => i.triageBucket === 'CROSS_BOT_DUPLICATE',
      ).length,
      preExisting: items.filter((i) => i.triageBucket === 'PRE_EXISTING')
        .length,
      advisory: items.filter((i) => i.triageBucket === 'ADVISORY').length,
      lowSignal: items.filter((i) => i.triageBucket === 'LOW_SIGNAL').length,
    },
    items,
  };
}

async function applyL2Verification(triage, prContext, options) {
  const threads = new Map(
    (prContext.existingThreads || []).map((thread) => [thread.id, thread]),
  );
  const eligible = triage.items.filter(
    (item) =>
      !item.isPreExisting &&
      item.triageBucket !== 'CROSS_BOT_DUPLICATE' &&
      (item.gateDecision === 'PUBLISH' ||
        (item.gateDecision === 'SUMMARY_ONLY' &&
          item.severity === 'P0' &&
          HIGH_RISK_SAFETY_CATEGORIES.has(item.category))),
  );
  const { hunks } = parseUnifiedDiffIndex(prContext.diffText, {
    collectHunkText: eligible.length > 0,
  });
  const candidates = eligible.map((item) => {
    const thread = threads.get(item.sourceThreadId);
    const left = thread?.diffSide === 'LEFT';
    const hunk =
      item.line &&
      !thread?.isOutdated &&
      hunks.find((candidate) =>
        left
          ? (candidate.leftFile === item.file ||
              candidate.rightFile === item.file) &&
            item.line >= candidate.leftStart &&
            item.line <= candidate.leftEnd
          : candidate.rightFile === item.file &&
            item.line >= candidate.rightStart &&
            item.line <= candidate.rightEnd,
      );
    return {
      ...item,
      threadId: item.sourceThreadId,
      diffSide: thread?.diffSide || 'RIGHT',
      body: String(thread?.body || ''),
      diffHunk: hunk || null,
    };
  });
  const verification = await verifyFindings(candidates, {
    ...options,
    headSha: triage.headSha,
  });
  triage.l2Verifier = {
    status: verification.status,
    reason: verification.reason,
    cache: verification.cache,
  };
  triage.items.forEach((item) => {
    const l2 = verification.results.get(item.sourceThreadId);
    if (!l2) return;
    item.l2 = l2;
    if (l2.verdict === 'REFUTED') {
      item.triageBucket = 'DISPUTED';
      item.triageAction = 'L2_REFUTED';
    } else if (l2.verdict === 'CONFIRMED' && !item.requiresNonAuthorConfirm) {
      item.triageBucket = 'ACTIONABLE';
      item.triageAction = 'MUST_FIX';
    }
  });
  const l2Buckets = {
    ACTIONABLE: 'actionable',
    CLOSED_P0_CONFIRM: 'closedP0Confirm',
    ADVISORY: 'advisory',
    DISPUTED: 'disputed',
  };
  for (const [bucket, key] of Object.entries(l2Buckets)) {
    triage.counts[key] = triage.items.filter(
      (item) => item.triageBucket === bucket,
    ).length;
  }
  triage.counts.l2Confirmed = triage.items.filter(
    (item) => item.l2?.verdict === 'CONFIRMED',
  ).length;
  triage.counts.needsHuman = triage.items.filter(
    (item) => item.l2?.verdict === 'NEEDS_HUMAN',
  ).length;
  return triage;
}

function escapeCell(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

const L2_ESCAPE_MAP = {
  '\\': '\\\\',
  '<': '&lt;',
  '>': '&gt;',
  '|': '\\|',
  '`': '\\`',
  '[': '\\[',
  ']': '\\]',
  '*': '\\*',
  _: '\\_',
  '!': '\\!',
  '@': '&#64;',
};

function escapeL2Text(value) {
  // Single-pass escaping keeps backslash and markdown delimiters synchronized for CodeQL.
  return String(value || '')
    .replace(/[\\<>|`[\]*_!@]/g, (ch) => L2_ESCAPE_MAP[ch])
    .replace(/\r?\n/g, ' ')
    .trim();
}

function formatLocationCell(file, line) {
  const safeFile = escapeL2Text(file);
  return line ? `${safeFile}:${line}` : safeFile;
}

function renderLocations(locations) {
  return locations
    .map(
      ({ file, line, reason }) =>
        `${escapeL2Text(file)}:${line} · ${escapeL2Text(reason)}`,
    )
    .join(' → ');
}

function renderTriageComment(triage, { noiseCommentCount = 0 } = {}) {
  const lines = [
    COMMENT_MARKER,
    '### 🧭 Review Score Gate 统一仲裁视图（只读观测）',
    '',
  ];
  const headShort = triage.headSha
    ? `\`${String(triage.headSha).slice(0, 10)}\``
    : '`unknown`';
  const sourcesText = Object.entries(triage.pipelineCounts)
    .map(([name, count]) => `${name} (${count})`)
    .join(' · ');

  lines.push(
    `- **PR 定性**: \`${triage.prType}\` | **Head**: ${headShort} | **扫描未解决线程**: **${triage.totalThreadsEvaluated}** 条${sourcesText ? `（${sourcesText}）` : ''}`,
    `- **仲裁汇总**: 🔴 需重点处理 **${triage.counts.actionable}** · ⚠️ P0 需非作者确认 **${triage.counts.closedP0Confirm}** · 🔁 已裁决复发 **${triage.counts.closedDuplicate}** · 🔁 跨源重复 **${triage.counts.crossBotDuplicate}** · 📜 历史遗留 **${triage.counts.preExisting}** · ℹ️ 建议/低分 **${triage.counts.advisory + triage.counts.lowSignal}**`,
    '',
  );
  if (triage.l2Verifier?.status === 'skipped') {
    lines.push(`- **L2 Verifier:** skipped (${triage.l2Verifier.reason})`, '');
  } else if (triage.l2Verifier) {
    const skippedBudget = triage.items.filter(
      (item) => item.l2?.status === 'SKIPPED_BUDGET',
    ).length;
    const skippedContext = triage.items.filter(
      (item) => item.l2?.status === 'SKIPPED_NO_CONTEXT',
    ).length;
    const skippedError = triage.items.filter(
      (item) => item.l2?.status === 'SKIPPED_L2_ERROR',
    ).length;
    const confirmedCount = triage.counts.l2Confirmed || 0;
    const statusParts = [
      `✅ Confirmed **${confirmedCount}**`,
      `🔍 Disputed **${triage.counts.disputed || 0}**`,
      `⚖️ Needs Human Decision **${triage.counts.needsHuman || 0}**`,
    ];
    if (skippedBudget) statusParts.push(`SKIPPED_BUDGET **${skippedBudget}**`);
    if (skippedContext) {
      statusParts.push(`SKIPPED_NO_CONTEXT **${skippedContext}**`);
    }
    if (skippedError) statusParts.push(`SKIPPED_L2_ERROR **${skippedError}**`);
    if (triage.l2Verifier.status === 'partial' && triage.l2Verifier.reason) {
      statusParts.push(`⚠️ partial (${triage.l2Verifier.reason})`);
    }
    lines.push(`- **L2 Verifier:** ${statusParts.join(' · ')}`, '');
  }

  if (triage.totalThreadsEvaluated === 0) {
    lines.push('当前无未解决的外部评审线程。');
  }

  const actionable = triage.items.filter(
    (i) =>
      i.triageBucket === 'ACTIONABLE' || i.triageBucket === 'CLOSED_P0_CONFIRM',
  );
  const actionableIds = new Set(actionable.map((item) => item.sourceThreadId));
  if (actionable.length > 0) {
    lines.push('#### 🔴 高优待处理（建议优先修复或非作者确认）', '');
    lines.push('| 级别 | Score | 来源 | 类别 | 位置 | 问题 | 动作 |');
    lines.push('|---|---:|---|---|---|---|---|');
    for (const item of actionable) {
      const loc = item.line
        ? `\`${item.file}:${item.line}\``
        : `\`${item.file}\``;
      const actionLabel =
        item.triageBucket === 'CLOSED_P0_CONFIRM'
          ? '⚠️ P0 需非作者确认'
          : '🔴 建议修复';
      let verificationLabel = '';
      if (item.l2?.verdict === 'NEEDS_HUMAN') {
        const issue = item.l2.issue ? ` (\`${item.l2.issue}\`)` : '';
        verificationLabel = ` · ⚖️ L2 待人工核验：${escapeL2Text(item.l2.decisionQuestion)}${issue}`;
      } else if (item.l2?.verdict === 'CONFIRMED') {
        verificationLabel = ` · ✅ L2 Confirmed · ${renderLocations(item.l2.confirmedPath)}`;
      } else if (item.l2?.status === 'SKIPPED_L2_ERROR') {
        verificationLabel = ` · ⚠️ L2 skipped (${escapeL2Text(item.l2.error || 'error')})`;
      }
      lines.push(
        `| **${item.severity}** | **${item.signalScore}** | ${escapeCell(item.sourcePipeline)} | \`${item.category}\` | ${loc} | ${escapeCell(item.title)} | ${actionLabel}${verificationLabel} |`,
      );
    }
    lines.push('');
  }

  const disputedItems = triage.items.filter(
    (item) => item.l2?.verdict === 'REFUTED',
  );
  if (disputedItems.length > 0) {
    lines.push('#### 🔍 Disputed (L2 Refuted — 待确认)', '');
    lines.push('| 级别 | 位置 | 问题 | L2 |', '|---|---|---|---|');
    for (const item of disputedItems) {
      const explanation = renderLocations(item.l2.counterEvidence);
      const confirmation = item.requiresNonAuthorConfirm
        ? ' · ⚠️ P0 需非作者确认'
        : '';
      lines.push(
        `| ${item.severity} | ${formatLocationCell(item.file, item.line)} | ${escapeCell(item.title)} | ${explanation}${confirmation} |`,
      );
    }
    lines.push('');
  }

  // Render NEEDS_HUMAN items that are not already displayed in the high-priority table
  // so each thread appears once without duplicating actionable rows.
  const standaloneNeedsHuman = triage.items.filter(
    (item) =>
      item.l2?.verdict === 'NEEDS_HUMAN' &&
      !actionableIds.has(item.sourceThreadId),
  );
  const standaloneNeedsHumanIds = new Set(
    standaloneNeedsHuman.map((item) => item.sourceThreadId),
  );
  if (standaloneNeedsHuman.length > 0) {
    lines.push('#### ⚖️ Needs Human Decision（保留 L0 优先级）', '');
    lines.push('| 级别 | 位置 | 问题 | L2 |', '|---|---|---|---|');
    for (const item of standaloneNeedsHuman) {
      const issue = item.l2.issue ? ` (\`${item.l2.issue}\`)` : '';
      const confirmation = item.requiresNonAuthorConfirm
        ? ' · ⚠️ P0 需非作者确认'
        : '';
      lines.push(
        `| ${item.severity} | ${formatLocationCell(item.file, item.line)} | ${escapeCell(item.title)} | ${escapeL2Text(item.l2.decisionQuestion)}${issue}${confirmation} |`,
      );
    }
    lines.push('');
  }

  const closedDuplicates = triage.items.filter(
    (i) => i.triageBucket === 'CLOSED_DUPLICATE',
  );
  if (closedDuplicates.length > 0) {
    lines.push('#### 🔁 命中已关闭线程裁决（建议保持关闭）', '');
    lines.push('| 级别 | 来源 | 位置 | 问题 | 原裁决线程 | 裁决者 |');
    lines.push('|---|---|---|---|---|---|');
    for (const item of closedDuplicates) {
      const loc = item.line
        ? `\`${item.file}:${item.line}\``
        : `\`${item.file}\``;
      lines.push(
        `| ${item.severity} | ${escapeCell(item.sourcePipeline)} | ${loc} | ${escapeCell(item.title)} | \`${item.closedDecisionThreadId}\` | ${item.closedDecisionAuthor ? `@${item.closedDecisionAuthor}` : '–'} |`,
      );
    }
    lines.push('');
  }

  const secondary = triage.items.filter(
    (i) =>
      [
        'CROSS_BOT_DUPLICATE',
        'PRE_EXISTING',
        'ADVISORY',
        'LOW_SIGNAL',
      ].includes(i.triageBucket) &&
      !standaloneNeedsHumanIds.has(i.sourceThreadId),
  );
  if (secondary.length > 0) {
    lines.push('<details>');
    lines.push(
      `<summary>📦 非阻塞 / 重复 / 历史遗留明细（共 ${secondary.length} 条，点击展开）</summary>`,
    );
    lines.push('');
    lines.push('| 归类 | 级别 | Score | 来源 | 位置 | 问题 |');
    lines.push('|---|---|---:|---|---|---|');
    const bucketLabel = {
      CROSS_BOT_DUPLICATE: '🔁 跨源重复',
      PRE_EXISTING: '📜 历史遗留',
      ADVISORY: 'ℹ️ 建议参考',
      LOW_SIGNAL: '⬇️ 低分过滤',
    };
    for (const item of secondary) {
      const loc = item.line
        ? `\`${item.file}:${item.line}\``
        : `\`${item.file}\``;
      lines.push(
        `| ${bucketLabel[item.triageBucket] || item.triageBucket} | ${item.severity} | ${item.signalScore} | ${escapeCell(item.sourcePipeline)} | ${loc} | ${escapeCell(item.title)} |`,
      );
    }
    lines.push('');
    lines.push('</details>');
    lines.push('');
  }

  if (noiseCommentCount > 0) {
    lines.push(
      `> ℹ️ 检测到本 PR 存在 **${noiseCommentCount}** 条外部 Bot 报错/禁用提示（如 Cursor 403 / 禁用提醒），已自动忽略。`,
      '',
    );
  }

  lines.push(
    '> **说明**：当前处于只读影子观测阶段，仅汇总评分与防复发建议，不自动关闭线程、不阻断合并。若需正式裁决某条非修复项，请在对应线程以 `Final decision:` / `Scope decision:` / `最终结论：` 开头回复并关闭。',
  );
  if (triage.l2Verifier?.cache.verifiedThreads.length > 0) {
    lines.push('', renderVerificationCache(triage.l2Verifier.cache));
  }
  return lines.join('\n');
}

function parseCliArgs(argv) {
  const args = {};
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
    }
  }
  return args;
}

async function runCli(argv) {
  const args = parseCliArgs(argv);
  const apiKey = process.env.OPENAI_API_REVIEW_VERIFY_KEY || '';
  delete process.env.OPENAI_API_REVIEW_VERIFY_KEY;
  let prContext;
  if (typeof args.context === 'string' && args.context) {
    prContext = JSON.parse(fs.readFileSync(args.context, 'utf8'));
  } else if (
    typeof args['github-repo'] === 'string' &&
    typeof args.pr === 'string'
  ) {
    prContext = collectClosedThreadContext(
      args['github-repo'],
      Number(args.pr),
    );
  } else {
    process.stderr.write(
      'Usage: node development/scripts/review-thread-triage.js (--context FILE | --github-repo OWNER/REPO --pr NUMBER) [--repo PATH] [--include-resolved] [--noise-count N] [--out-json FILE] [--out-md FILE] [--cache-file FILE] [--verify-model NAME] [--verify-reasoning-effort LEVEL] [--max-verify-findings N] [--max-tool-turns N] [--verify-finding-timeout-ms N] [--verify-total-timeout-ms N]\n',
    );
    process.exit(1);
  }

  const repoRoot = typeof args.repo === 'string' ? args.repo : process.cwd();
  const triage = evaluatePrReviewThreads(prContext, {
    repoRoot,
    includeResolved: args['include-resolved'] === true,
  });
  let cache = null;
  if (typeof args['cache-file'] === 'string') {
    try {
      cache = parseVerificationCache(
        fs.readFileSync(args['cache-file'], 'utf8'),
      );
    } catch {
      // A cache miss must not block a fresh triage report.
    }
  }
  let unavailableReason;
  if (apiKey.trim()) {
    try {
      const checkoutSha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (checkoutSha !== triage.headSha)
        unavailableReason = 'checkout_head_mismatch';
    } catch {
      unavailableReason = 'checkout_head_unavailable';
    }
  }
  await applyL2Verification(triage, prContext, {
    repoRoot,
    cache,
    unavailableReason,
    apiKey,
    model: args['verify-model'],
    reasoningEffort: args['verify-reasoning-effort'],
    maxFindings: args['max-verify-findings'],
    maxToolTurns: args['max-tool-turns'],
    findingTimeoutMs: args['verify-finding-timeout-ms'],
    totalTimeoutMs: args['verify-total-timeout-ms'],
  });
  const noiseCommentCount = Number(args['noise-count'] || 0) || 0;
  const markdown = renderTriageComment(triage, { noiseCommentCount });

  if (typeof args['out-json'] === 'string') {
    fs.writeFileSync(args['out-json'], `${JSON.stringify(triage, null, 2)}\n`);
  }
  if (typeof args['out-md'] === 'string') {
    fs.writeFileSync(args['out-md'], `${markdown}\n`);
  }
  if (!args['out-json'] && !args['out-md']) {
    process.stdout.write(`${markdown}\n`);
  }
}

if (require.main === module) {
  runCli(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  COMMENT_MARKER,
  detectPipeline,
  extractSeverity,
  extractCleanTitle,
  inferCategory,
  parseThreadToFinding,
  buildTriageDraft,
  evaluatePrReviewThreads,
  applyL2Verification,
  renderTriageComment,
};
