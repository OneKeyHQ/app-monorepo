#!/usr/bin/env node
'use strict';

/**
 * OneKey Dual-Track Code Review Weekly Audit CLI.
 *
 * Separates PR Engineering Health (Rail A: scope purity, architecture, privacy/security,
 * logging, delivery hygiene + 7-day post-merge escape backtrack) from Bot & Finding
 * Quality (Rail B: commit-verified effective precision, anti-nitpick / wave-spiral score,
 * post-merge recall, and Bot Nash Equilibrium scoring).
 */

const fs = require('node:fs');
const path = require('node:path');

const { extractPrPuritySignals } = require('./arch-brief-evidence');

const GENERATED_FILE_RE =
  /(?:^|\/)(?:yarn\.lock|Podfile\.lock|package-lock\.json|pnpm-lock\.yaml|translations\.ts|module-id-registry\.json)$|(?:^|\/)locales\/[^/]+\.json$|\.(?:snap|svg|png|jpg|jpeg|webp|woff2?)$/i;

const EXPLICIT_DECISION_PREFIX_RE =
  /^\s*(?:Final decision:|Scope decision:|最终结论[:：])/im;

const ARCH_BRIEF_RULE_RE = /\[([A-Z]+-\d{2})\]/;
const REVIEWER_META_RE = /<!--\s*reviewer-meta:\s*([^>]+?)\s*-->/i;
const COMMIT_SHA_RE = /\b(?:commit\s+`?|in\s+`?)([0-9a-f]{7,12})\b/i;

const REBUTTAL_KW_RE =
  /(?:^|\n|\*\*|`|：|:)\s*排除|核实为\*\*误报\*\*|核实为误报|\b(?:false positive|not an issue|intentional|by design|by-design|out of scope|scope decision|final decision|waive|wontfix|won't fix|defer|follow[- ]up|already handled|already guarded|no change needed|acknowledged:)\b|误报|最终结论|后续处理|暂不修改|不修改|非问题|预期行为|设计如此|无需修改|不需要修改|决策确认|架构范围记录|维护与契约记录|产品设计|非阻塞|保持现状/i;

const FIX_KW_RE =
  /(?:^|\n|\*\*|`|：|:)\s*证实|\b(?:fixed|addressed|updated in|resolved in|fixed in|good catch|reverted|extracted)\b|已修复|已修改|已处理|已补|已删|已移除|已调整|已更新|已加|已按建议|已重构|已改|已同步|已收敛|已迁移/i;

const SECURITY_RE =
  /\b(?:security|xss|csrf|ssrf|injection|csp|origin|authz|authn|oauth|secret|secrets|mnemonic|seed|private\s*key|signature|signing|signer|lavamoat|supply[- ]chain|permission|permissions|postmessage|codeql|opengrep|cve|vulnerability|vulnerable|tarball|lockdown|tamper|bypass|sandbox|escape|escaping|sanitize|sanitization|zip\s*bomb|path\s*traversal|prototype\s*pollution|eval|unsafe)\b|安全|签名|私钥|助记词|权限|防篡改|漏洞|注入|供应链|越权|绕过/i;

const PRIVACY_RE =
  /\b(?:privacy|pii|redact|redaction|telemetry|analytics|sensitive\s+data|query\s*string|token\s*leak|credential\s*leak|obs-03)\b|脱敏|隐私|敏感日志|埋点|日志泄露|明文/i;

const LOGGING_RE =
  /\b(?:obs-01|obs-02|defaultlogger|console\.(?:log|warn|error)|silent\s+catch)\b|静默\s*`?catch`?|排障日志|诊断日志|日志规范|裸\s*`?console/i;

const ARCH_RE =
  /\b(?:cross[- ]platform|reuse|reimplement|duplicate|duplication|architecture|mmkv|sqlite|simpledb|indexeddb|realm|storage|split[- ]heap|runtime|bundle|metro|module[- ]id|import\s*cycle|circular|dead\s*code|legacy|migration|cache|invalidation|state\s*machine|scope-0[1-6]|xplat-0[1-4]|stor-0[1-5]|build-0[1-3]|root-0[1-3])\b|三端|同构|跨端|复用|重复造轮子|架构|存储|死代码|迁移|循环依赖|分包|状态机|缓存/i;

const NITPICK_RE =
  /\b(?:a11y|accessibility|voiceover|talkback|aria-|focus\s*ring|screen\s*reader|reduce\s*motion|typo|cspell|formatting|whitespace|style|naming|scope-04|edge\s*case|defensive)\b|无障碍|样式细节|文案拼写|过度防御|边角/i;

const MERGE_COMMIT_RE = /^Merge (?:branch|pull request|remote-tracking)/i;
const FIX_COMMIT_RE = /^(?:fix|refactor|perf|security|chore\(review\)|revert)/i;
const JIRA_KEY_RE = /\bOK-\d+\b/gi;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function percentile(values, q) {
  if (!values || values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const idx = Math.round((sorted.length - 1) * q);
  return sorted[clamp(idx, 0, sorted.length - 1)];
}

function parseTs(iso) {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function parseReviewerMeta(body) {
  const match = String(body || '').match(REVIEWER_META_RE);
  if (!match) return null;
  const meta = {};
  for (const part of match[1].split(/\s+/)) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      meta[part.slice(0, eq).toLowerCase()] = part.slice(eq + 1);
    }
  }
  return Object.keys(meta).length > 0 ? meta : null;
}

function classifyReviewSource(authorObj, body) {
  const meta = parseReviewerMeta(body);
  if (meta?.engine) {
    return meta.engine;
  }
  const login = String(authorObj?.login || 'ghost');
  const text = String(body || '');
  if (login === 'github-actions' || login === 'github-actions[bot]') {
    return text.includes('onekey-pr-arch-brief')
      ? 'PR Arch Brief'
      : 'GitHub Actions';
  }
  if (
    login === 'chatgpt-codex-connector' ||
    login === 'chatgpt-codex-connector[bot]'
  ) {
    return 'Codex GitHub App';
  }
  if (
    login === 'github-advanced-security' ||
    login === 'github-advanced-security[bot]'
  ) {
    return 'CodeQL / Opengrep';
  }
  if (
    login === 'devin-ai-integration' ||
    login === 'devin-ai-integration[bot]'
  ) {
    return 'Devin GitHub App';
  }
  if (login === 'cursor' || login === 'cursor[bot]') {
    return 'Cursor Bugbot';
  }
  if (login === 'originalix') {
    return 'Originalix AI Review';
  }
  if (login === 'sidmorizon') {
    if (
      text.includes('Devin') ||
      /^\s*(?:🔴|🟠|🟡|🔵|⚪)\s*P[0-4]:/.test(text)
    ) {
      return 'Devin';
    }
    if (
      /^\s*#\s*(?:🔴|🟠|🟡|🔵|⚪)\s*P[0-4]/.test(text) ||
      text.includes('## Problem')
    ) {
      return 'Codex CLI CN';
    }
    if (/^\s*###\s*\[P[0-4]\]/.test(text)) {
      return 'Codex CLI EN';
    }
    if (/\*\*\[P[0-4]\]/.test(text)) {
      return '1k Review';
    }
    return 'Human Review';
  }
  if (
    /\*\*\[P[0-4]\]/.test(text) ||
    text.includes('🔵 High') ||
    text.includes('🟠 Medium')
  ) {
    return '1k Review';
  }
  return 'Human Review';
}

function extractPriority(body) {
  const text = String(body || '');
  if (/\bP0\b|🔴/.test(text)) return 'P0';
  if (/\bP1\b|🟠/.test(text)) return 'P1';
  if (/\bP2\b|🟡/.test(text)) return 'P2';
  return 'Unlabeled';
}

function extractArchRuleId(body) {
  const match = String(body || '').match(ARCH_BRIEF_RULE_RE);
  return match ? match[1] : null;
}

function classifyFindingDomain(body) {
  const text = String(body || '');
  const ruleId = extractArchRuleId(text);
  if (ruleId) {
    if (ruleId === 'OBS-03') return 'privacy';
    if (ruleId === 'OBS-04') return 'security';
    if (ruleId === 'OBS-01' || ruleId === 'OBS-02') return 'logging';
    if (ruleId === 'SCOPE-01' || ruleId === 'SCOPE-06') return 'scope';
    if (
      ruleId.startsWith('STOR-') ||
      ruleId.startsWith('XPLAT-') ||
      ruleId === 'ROOT-01' ||
      ruleId === 'SCOPE-02' ||
      ruleId === 'SCOPE-03'
    ) {
      return 'architecture';
    }
  }
  if (PRIVACY_RE.test(text)) return 'privacy';
  if (SECURITY_RE.test(text)) return 'security';
  if (LOGGING_RE.test(text)) return 'logging';
  if (ARCH_RE.test(text)) return 'architecture';
  return 'business_logic';
}

function normalizeCommits(pr) {
  let raw = [];
  if (Array.isArray(pr?.commits?.nodes)) {
    raw = pr.commits.nodes.map((node) => node.commit || node);
  } else if (Array.isArray(pr?.commits)) {
    raw = pr.commits;
  }
  return raw
    .map((commit) => ({
      oid: String(commit?.oid || commit?.sha || '').slice(0, 12),
      ts: parseTs(
        commit?.committedDate || commit?.date || commit?.authoredDate,
      ),
      headline: String(
        commit?.messageHeadline || commit?.message || commit?.msg || '',
      ).split('\n')[0],
    }))
    .filter((commit) => commit.ts > 0)
    .toSorted((a, b) => a.ts - b.ts);
}

function hasPostCommentFixCommit(commits, commentTs, threadPath, rootBody) {
  if (!commits || commits.length === 0 || !commentTs) return false;
  const baseName = path
    .basename(String(threadPath || ''), path.extname(String(threadPath || '')))
    .toLowerCase();
  const titleTokens = (
    String(rootBody || '')
      .split('\n')[0]
      .toLowerCase()
      .match(/[a-z][a-z0-9]{3,}/g) || []
  ).filter(
    (token) =>
      ![
        'when',
        'this',
        'that',
        'with',
        'from',
        'into',
        'before',
        'after',
        'should',
        'check',
        'verify',
        'confirm',
        'problem',
        'severity',
      ].includes(token),
  );

  for (const commit of commits) {
    if (
      commit.ts > commentTs &&
      !MERGE_COMMIT_RE.test(commit.headline) &&
      FIX_COMMIT_RE.test(commit.headline)
    ) {
      const headlineLower = commit.headline.toLowerCase();
      if (baseName.length >= 4 && headlineLower.includes(baseName)) {
        return true;
      }
      const overlap = titleTokens.filter((token) =>
        headlineLower.includes(token),
      ).length;
      if (overlap >= 2) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 4-state (+ duplicate_spam & unresolved) commit-verified thread closure classifier.
 */
function classifyThreadClosure(
  thread,
  { commits = [], isDuplicateSpam = false } = {},
) {
  const comments = thread?.comments?.nodes || [];
  if (comments.length === 0) {
    return {
      state: 'unresolved',
      hasStandardDecisionPrefix: false,
      replyCount: 0,
    };
  }
  const root = comments[0];
  const replies = comments.slice(1);
  const rootBody = String(root?.body || '');
  const replyText = replies.map((c) => String(c?.body || '')).join('\n');
  const isOutdated = Boolean(thread?.isOutdated);
  const isResolved = Boolean(thread?.isResolved);
  const hasStandardDecisionPrefix = EXPLICIT_DECISION_PREFIX_RE.test(replyText);

  if (isDuplicateSpam) {
    return {
      state: 'duplicate_spam',
      hasStandardDecisionPrefix,
      replyCount: replies.length,
    };
  }

  const hasExplicitExclude =
    /(?:^|\n|\*\*|`|：|:)\s*排除|核实为\*\*误报\*\*|核实为误报/.test(replyText);
  const hasFixReply =
    !hasExplicitExclude &&
    (FIX_KW_RE.test(replyText) || COMMIT_SHA_RE.test(replyText));
  const hasRebuttalReply = hasExplicitExclude || REBUTTAL_KW_RE.test(replyText);

  if (hasFixReply) {
    return {
      state: 'explicit_fix',
      hasStandardDecisionPrefix,
      replyCount: replies.length,
    };
  }
  if (hasRebuttalReply && !isOutdated) {
    return {
      state: 'evidenced_rebuttal',
      hasStandardDecisionPrefix,
      replyCount: replies.length,
    };
  }
  if (isOutdated) {
    return {
      state: 'outdated_fix',
      hasStandardDecisionPrefix,
      replyCount: replies.length,
    };
  }
  if (hasRebuttalReply) {
    return {
      state: 'evidenced_rebuttal',
      hasStandardDecisionPrefix,
      replyCount: replies.length,
    };
  }
  if (!isResolved) {
    return {
      state: 'unresolved',
      hasStandardDecisionPrefix,
      replyCount: replies.length,
    };
  }
  if (replies.length === 0) {
    const commentTs = parseTs(root?.createdAt);
    if (hasPostCommentFixCommit(commits, commentTs, thread?.path, rootBody)) {
      return {
        state: 'commit_verified_no_reply',
        hasStandardDecisionPrefix: false,
        replyCount: 0,
      };
    }
    return {
      state: 'true_silent_close',
      hasStandardDecisionPrefix: false,
      replyCount: 0,
    };
  }
  return {
    state: 'evidenced_rebuttal',
    hasStandardDecisionPrefix,
    replyCount: replies.length,
  };
}

function assignThreadWaves(threads, waveGapMs = 30 * 60 * 1000) {
  const dated = threads
    .map((thread, idx) => ({
      idx,
      ts: parseTs(thread?.comments?.nodes?.[0]?.createdAt),
    }))
    .toSorted((a, b) => a.ts - b.ts);

  const waveByIdx = new Map();
  let wave = 0;
  let lastTs = 0;
  for (const entry of dated) {
    if (entry.ts === 0) {
      waveByIdx.set(entry.idx, Math.max(1, wave));
    } else {
      if (wave === 0 || entry.ts - lastTs > waveGapMs) {
        wave += 1;
      }
      lastTs = entry.ts;
      waveByIdx.set(entry.idx, wave);
    }
  }
  return { waveByIdx, totalWaves: wave };
}

/**
 * Link post-merge reverts and follow-up regression fixes within 7 days of PR merge.
 */
function linkPostMergeEscapes(windowPrs, postMergePrs = []) {
  const escapesByPr = new Map();
  const windowMap = new Map(windowPrs.map((pr) => [pr.number, pr]));
  const jiraToPrs = new Map();

  for (const pr of windowPrs) {
    const keys = (String(pr.title || '').match(JIRA_KEY_RE) || []).map((k) =>
      k.toUpperCase(),
    );
    for (const key of keys) {
      if (!jiraToPrs.has(key)) jiraToPrs.set(key, []);
      jiraToPrs.get(key).push(pr);
    }
  }

  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  for (const followUp of postMergePrs || []) {
    const fTitle = String(followUp.title || '');
    const fBody = String(followUp.body || '');
    const fTs = parseTs(followUp.createdAt || followUp.mergedAt);
    const isRevert = /^\s*revert(?:\([^)]+\))?:/i.test(fTitle);
    const isFix = /^\s*fix(?:\([^)]+\))?:/i.test(fTitle);
    if (isRevert || isFix) {
      const matchedTargets = new Set();
      const prRefMatches = `${fTitle}\n${fBody}`.matchAll(/#(\d{4,6})\b/g);
      for (const m of prRefMatches) {
        const targetNum = Number(m[1]);
        if (targetNum !== followUp.number && windowMap.has(targetNum)) {
          const target = windowMap.get(targetNum);
          const mergedTs = parseTs(target.mergedAt);
          if (fTs > mergedTs && fTs - mergedTs <= SEVEN_DAYS_MS) {
            matchedTargets.add(targetNum);
          }
        }
      }

      if (isFix) {
        const followUpJiraKeys = (fTitle.match(JIRA_KEY_RE) || []).map((k) =>
          k.toUpperCase(),
        );
        for (const key of followUpJiraKeys) {
          for (const target of jiraToPrs.get(key) || []) {
            if (target.number !== followUp.number) {
              const mergedTs = parseTs(target.mergedAt);
              if (fTs > mergedTs && fTs - mergedTs <= SEVEN_DAYS_MS) {
                matchedTargets.add(target.number);
              }
            }
          }
        }
      }

      for (const targetNum of matchedTargets) {
        if (!escapesByPr.has(targetNum)) escapesByPr.set(targetNum, []);
        escapesByPr.get(targetNum).push({
          number: followUp.number,
          kind: isRevert ? 'revert' : 'regression_fix',
          title: fTitle,
        });
      }
    }
  }
  return escapesByPr;
}

function getPrFileNodes(pr) {
  if (Array.isArray(pr?.files?.nodes)) return pr.files.nodes;
  if (Array.isArray(pr?.files)) return pr.files;
  return null;
}

function scoreToGrade(total) {
  if (total >= 90) return 'S';
  if (total >= 80) return 'A';
  if (total >= 70) return 'B';
  if (total >= 60) return 'C';
  return 'D';
}

function computeEffectiveLoc(pr) {
  const fileNodes = getPrFileNodes(pr);
  if (!fileNodes) {
    return (Number(pr.additions) || 0) + (Number(pr.deletions) || 0);
  }
  let total = 0;
  for (const file of fileNodes) {
    const filePath = typeof file === 'string' ? file : file?.path || '';
    if (!GENERATED_FILE_RE.test(filePath)) {
      total += (Number(file?.additions) || 0) + (Number(file?.deletions) || 0);
    }
  }
  return total;
}

function extractChangedPaths(pr) {
  const fileNodes = getPrFileNodes(pr) || [];
  if (fileNodes.length > 0) {
    return fileNodes
      .map((f) => (typeof f === 'string' ? f : f?.path || ''))
      .filter(Boolean);
  }
  // Fall back to thread paths when PR file list was not hydrated.
  const paths = new Set();
  for (const th of pr?.reviewThreads?.nodes || []) {
    if (th?.path) paths.add(th.path);
  }
  return [...paths];
}

function isConfirmedFixState(state) {
  return (
    state === 'explicit_fix' ||
    state === 'outdated_fix' ||
    state === 'commit_verified_no_reply'
  );
}

/**
 * Rail A: PR Engineering Health Score (100 pts)
 * Explicitly scores Scope Purity / Anti-Bundling, Architecture, Privacy/Security,
 * Logging/Observability, and Delivery Hygiene + 7-day post-merge escape check.
 */
function scorePrEngineeringHealth(pr, analyzedThreads, escapes = []) {
  const changedPaths = extractChangedPaths(pr);
  const purity = extractPrPuritySignals({
    title: pr.title,
    changedFiles: changedPaths,
  });
  const issueBodies = (pr?.comments?.nodes || [])
    .map((c) => String(c?.body || ''))
    .join('\n');
  const hasScopeCreepWarn = issueBodies.includes('SCOPE_CREEP_WARN');
  const hasBloatBypass =
    issueBodies.includes('onekey-pr-review-bloat-gate') &&
    issueBodies.includes('Bypassed');

  // 1. Scope Purity & Anti-Bundling (25 pts)
  let scopePurity = 25;
  const scopeFlags = [];
  if (!purity.isSyncOrReleasePr) {
    if (purity.jiraKeys.length >= 3) {
      scopePurity -= 10;
      scopeFlags.push(`bundled_${purity.jiraKeys.length}_jira_tickets`);
    } else if (
      purity.jiraKeys.length >= 2 &&
      purity.featureDomains.length >= 2
    ) {
      scopePurity -= 6;
      scopeFlags.push('multi_ticket_multi_domain');
    }
    if (purity.featureDomains.length >= 4) {
      scopePurity -= 8;
      scopeFlags.push(`multi_domain_spread_${purity.featureDomains.length}`);
    } else if (purity.featureDomains.length === 3) {
      scopePurity -= 4;
      scopeFlags.push('three_feature_domains');
    }
  }
  const confirmedScopeIssues = analyzedThreads.filter(
    (t) => t.domain === 'scope' && isConfirmedFixState(t.closure.state),
  ).length;
  if (confirmedScopeIssues > 0) {
    scopePurity -= Math.min(8, confirmedScopeIssues * 4);
    scopeFlags.push(`confirmed_scope_drift_${confirmedScopeIssues}`);
  }
  if (hasScopeCreepWarn) {
    scopePurity -= 4;
    scopeFlags.push('scope_creep_warn');
  }
  scopePurity = clamp(scopePurity, 0, 25);

  // 2. Architecture & Cross-Platform (25 pts) — clean PRs score 25/25!
  let architecture = 25;
  const confirmedArch = analyzedThreads.filter(
    (t) => t.domain === 'architecture' && isConfirmedFixState(t.closure.state),
  );
  for (const t of confirmedArch) {
    architecture -= t.priority === 'P0' ? 6 : 3;
  }
  architecture = clamp(architecture, 0, 25);

  // 3. Privacy & Security Hygiene (25 pts)
  let privacySecurity = 25;
  let hasConfirmedP0SecPriv = false;
  const confirmedSecPriv = analyzedThreads.filter(
    (t) =>
      (t.domain === 'security' || t.domain === 'privacy') &&
      (isConfirmedFixState(t.closure.state) ||
        t.closure.state === 'unresolved'),
  );
  for (const t of confirmedSecPriv) {
    if (t.priority === 'P0') {
      privacySecurity -= 15;
      hasConfirmedP0SecPriv = true;
    } else if (t.priority === 'P1') {
      privacySecurity -= 5;
    } else {
      privacySecurity -= 2;
    }
  }
  privacySecurity = clamp(privacySecurity, 0, 25);

  // 4. Logging & Observability (10 pts)
  let loggingObservability = 10;
  const confirmedLog = analyzedThreads.filter(
    (t) => t.domain === 'logging' && isConfirmedFixState(t.closure.state),
  );
  loggingObservability = clamp(
    loggingObservability - confirmedLog.length * 3,
    0,
    10,
  );

  // 5. Auditability & Delivery Hygiene (15 pts)
  const effectiveLoc = computeEffectiveLoc(pr);
  let deliveryHygiene = 15;
  if (!purity.isSyncOrReleasePr) {
    if (effectiveLoc >= 1500) deliveryHygiene -= 5;
    else if (effectiveLoc >= 600) deliveryHygiene -= 2;
  }
  if (hasBloatBypass) deliveryHygiene -= 3;
  for (const esc of escapes) {
    deliveryHygiene -= esc.kind === 'revert' ? 8 : 5;
  }
  deliveryHygiene = clamp(deliveryHygiene, 0, 15);

  let total =
    scopePurity +
    architecture +
    privacySecurity +
    loggingObservability +
    deliveryHygiene;
  if (hasConfirmedP0SecPriv) {
    total = Math.min(total, 59);
  }
  const grade = scoreToGrade(total);

  return {
    total,
    grade,
    dimensions: {
      scopePurity,
      architecture,
      privacySecurity,
      loggingObservability,
      deliveryHygiene,
    },
    effectiveLoc,
    purity,
    scopeFlags,
    escapes,
  };
}

/**
 * Full dual-track audit over a window of merged PRs (+ optional post-merge escape PRs).
 */
function runWeeklyAudit(windowPrs, { postMergePrs = [] } = {}) {
  const escapesByPr = linkPostMergeEscapes(windowPrs, postMergePrs);
  const botStats = new Map();

  function ensureBot(name) {
    if (!botStats.has(name)) {
      botStats.set(name, {
        source: name,
        totalThreads: 0,
        explicitFix: 0,
        outdatedFix: 0,
        commitVerifiedNoReply: 0,
        evidencedRebuttal: 0,
        standardDecisionPrefixes: 0,
        duplicateSpam: 0,
        trueSilentClose: 0,
        unresolved: 0,
        p0Confirmed: 0,
        p1Confirmed: 0,
        p0p1Rebutted: 0,
        wave3PlusNitpicks: 0,
        overDefensiveCount: 0,
        sameFileOverlapCount: 0,
        prsTouched: new Set(),
        prWaveSum: 0,
        missedEscapes: 0,
      });
    }
    return botStats.get(name);
  }

  const prAudits = [];
  let totalThreads = 0;
  let totalDupSpam = 0;
  let totalTrueSilent = 0;
  let totalCommitNoReply = 0;
  let totalExplicitFix = 0;
  let totalOutdatedFix = 0;
  let totalRebuttal = 0;
  let totalUnresolved = 0;
  let totalCrossSourceOverlap = 0;
  let totalIssueNoise = 0;
  let totalDismissedApprovals = 0;
  const mergeHours = [];
  const highSpinPrs = [];
  const mergers = new Map();

  for (const pr of windowPrs) {
    const commits = normalizeCommits(pr);
    const prAuthor = pr?.author?.login || 'unknown';
    const merger = pr?.mergedBy?.login || 'unknown';
    mergers.set(merger, (mergers.get(merger) || 0) + 1);

    const createdMs = parseTs(pr.createdAt);
    const mergedMs = parseTs(pr.mergedAt);
    if (createdMs && mergedMs && mergedMs >= createdMs) {
      mergeHours.push((mergedMs - createdMs) / 3_600_000);
    }

    let dismissed = 0;
    const latestStateByUser = new Map();
    for (const review of pr?.reviews?.nodes || []) {
      const login = review?.author?.login || 'ghost';
      if (login !== prAuthor) {
        if (review.state === 'DISMISSED') dismissed += 1;
        if (
          review.state === 'APPROVED' ||
          review.state === 'CHANGES_REQUESTED' ||
          review.state === 'DISMISSED'
        ) {
          latestStateByUser.set(login, review.state);
        }
      }
    }
    totalDismissedApprovals += dismissed;
    const validApprovals = [...latestStateByUser.values()].filter(
      (s) => s === 'APPROVED',
    ).length;

    // Issue comment noise
    for (const ic of pr?.comments?.nodes || []) {
      const login = ic?.author?.login || '';
      const body = String(ic?.body || '');
      if (
        [
          'chatgpt-codex-connector',
          'cursor',
          'github-actions',
          'socket-security',
        ].includes(login) ||
        /@(?:codex|devin|cursor)\b|\/review\b/i.test(body)
      ) {
        totalIssueNoise += 1;
      }
    }

    const rawThreads = pr?.reviewThreads?.nodes || [];
    const { waveByIdx, totalWaves } = assignThreadWaves(rawThreads);
    const seenDedupKeys = new Set();
    const fileSources = new Map();
    const analyzedThreads = [];
    const sourcesOnPr = new Set();
    const wavesPerSourceOnPr = new Map();

    const indexedThreads = rawThreads
      .map((thread, idx) => ({
        thread,
        idx,
        ts: parseTs(thread?.comments?.nodes?.[0]?.createdAt),
      }))
      .toSorted((a, b) => a.ts - b.ts);

    for (const { thread, idx } of indexedThreads) {
      const comments = thread?.comments?.nodes || [];
      if (comments.length > 0) {
        const root = comments[0];
        const rootBody = String(root?.body || '');
        const source = classifyReviewSource(root?.author, rootBody);
        const priority = extractPriority(rootBody);
        const ruleId = extractArchRuleId(rootBody);
        const domain = classifyFindingDomain(rootBody);
        const wave = waveByIdx.get(idx) || 1;

        const dedupKey = ruleId
          ? `${source}::${ruleId}::${thread?.path || ''}`
          : null;
        const isDuplicateSpam = Boolean(
          dedupKey && seenDedupKeys.has(dedupKey),
        );
        if (dedupKey) seenDedupKeys.add(dedupKey);

        const closure = classifyThreadClosure(thread, {
          commits,
          isDuplicateSpam,
        });

        const isNitpick =
          priority === 'P2' ||
          ruleId === 'SCOPE-04' ||
          NITPICK_RE.test(rootBody);
        const isWave3PlusNitpick =
          wave >= 3 && priority !== 'P0' && isNitpick && !isDuplicateSpam;

        analyzedThreads.push({
          source,
          priority,
          ruleId,
          domain,
          wave,
          path: thread?.path || null,
          closure,
          isWave3PlusNitpick,
        });

        sourcesOnPr.add(source);
        if (!wavesPerSourceOnPr.has(source)) {
          wavesPerSourceOnPr.set(source, new Set());
        }
        wavesPerSourceOnPr.get(source).add(wave);
        if (thread?.path) {
          if (!fileSources.has(thread.path)) {
            fileSources.set(thread.path, new Set());
          }
          fileSources.get(thread.path).add(source);
        }

        const b = ensureBot(source);
        b.totalThreads += 1;
        b.prsTouched.add(pr.number);
        if (closure.hasStandardDecisionPrefix) b.standardDecisionPrefixes += 1;
        if (closure.state === 'explicit_fix') {
          b.explicitFix += 1;
          totalExplicitFix += 1;
        } else if (closure.state === 'outdated_fix') {
          b.outdatedFix += 1;
          totalOutdatedFix += 1;
        } else if (closure.state === 'commit_verified_no_reply') {
          b.commitVerifiedNoReply += 1;
          totalCommitNoReply += 1;
        } else if (closure.state === 'evidenced_rebuttal') {
          b.evidencedRebuttal += 1;
          totalRebuttal += 1;
        } else if (closure.state === 'duplicate_spam') {
          b.duplicateSpam += 1;
          totalDupSpam += 1;
        } else if (closure.state === 'true_silent_close') {
          b.trueSilentClose += 1;
          totalTrueSilent += 1;
        } else if (closure.state === 'unresolved') {
          b.unresolved += 1;
          totalUnresolved += 1;
        }

        if (isConfirmedFixState(closure.state)) {
          if (priority === 'P0') b.p0Confirmed += 1;
          if (priority === 'P1') b.p1Confirmed += 1;
        } else if (
          closure.state === 'evidenced_rebuttal' &&
          (priority === 'P0' || priority === 'P1')
        ) {
          b.p0p1Rebutted += 1;
        }

        if (isWave3PlusNitpick) b.wave3PlusNitpicks += 1;
        if (ruleId === 'SCOPE-04') b.overDefensiveCount += 1;
        totalThreads += 1;
      }
    }

    for (const sources of fileSources.values()) {
      if (sources.size >= 2) {
        totalCrossSourceOverlap += 1;
        for (const s of sources) {
          ensureBot(s).sameFileOverlapCount += 1;
        }
      }
    }

    const escapes = escapesByPr.get(pr.number) || [];
    if (escapes.length > 0) {
      for (const s of sourcesOnPr) {
        ensureBot(s).missedEscapes += escapes.length;
      }
    }
    for (const s of sourcesOnPr) {
      ensureBot(s).prWaveSum += wavesPerSourceOnPr.get(s)?.size || 1;
    }

    const health = scorePrEngineeringHealth(pr, analyzedThreads, escapes);
    const commitCount = Number(pr?.commits?.totalCount) || commits.length || 0;
    if (
      totalWaves >= 4 ||
      (commitCount >= 20 && analyzedThreads.length >= 15)
    ) {
      highSpinPrs.push({
        number: pr.number,
        title: pr.title,
        waves: totalWaves,
        commits: commitCount,
        threads: analyzedThreads.length,
        dismissed,
      });
    }

    prAudits.push({
      number: pr.number,
      title: pr.title,
      base: pr.baseRefName || 'x',
      author: prAuthor,
      merger,
      validApprovals,
      dismissed,
      totalWaves,
      threadsTotal: analyzedThreads.length,
      sourcesCount: sourcesOnPr.size,
      health,
    });
  }

  // Rail B: Score each Bot (100 pts)
  const botScorecard = [...botStats.values()]
    .map((b) => {
      const verifiedFixes =
        b.explicitFix + b.outdatedFix + b.commitVerifiedNoReply;
      const denom = verifiedFixes + b.evidencedRebuttal + b.duplicateSpam;
      const effectivePrecision = denom > 0 ? verifiedFixes / denom : 1;
      const dupRate = b.totalThreads > 0 ? b.duplicateSpam / b.totalThreads : 0;
      const wave3NitpickRate =
        b.totalThreads > 0 ? b.wave3PlusNitpicks / b.totalThreads : 0;
      const p0p1Total = b.p0Confirmed + b.p1Confirmed + b.p0p1Rebutted;
      const severityInflationRate =
        p0p1Total > 0 ? b.p0p1Rebutted / p0p1Total : 0;
      const frictionRatio =
        verifiedFixes > 0 ? b.prWaveSum / verifiedFixes : b.prWaveSum;

      const precisionScore = round1(clamp(effectivePrecision * 30, 0, 30));
      const captureBonus = Math.min(
        10,
        b.p0Confirmed * 3 + Math.min(7, b.p1Confirmed * 0.5),
      );
      const escapePenalty = b.missedEscapes * 5;
      const highRiskScore = round1(
        clamp(15 + captureBonus - escapePenalty, 0, 25),
      );
      const nitpickPenalty =
        wave3NitpickRate * 25 +
        severityInflationRate * 12 +
        Math.max(0, frictionRatio - 1.5) * 4;
      const antiNitpickScore = round1(clamp(25 - nitpickPenalty, 0, 25));
      const overlapRate =
        b.totalThreads > 0
          ? Math.min(1, b.sameFileOverlapCount / b.totalThreads)
          : 0;
      const noiseScore = round1(
        clamp(20 - dupRate * 15 - overlapRate * 6, 0, 20),
      );
      const total = round1(
        precisionScore + highRiskScore + antiNitpickScore + noiseScore,
      );

      return {
        source: b.source,
        totalThreads: b.totalThreads,
        prsTouched: b.prsTouched.size,
        verifiedFixes,
        explicitFix: b.explicitFix,
        outdatedFix: b.outdatedFix,
        commitVerifiedNoReply: b.commitVerifiedNoReply,
        evidencedRebuttal: b.evidencedRebuttal,
        duplicateSpam: b.duplicateSpam,
        trueSilentClose: b.trueSilentClose,
        unresolved: b.unresolved,
        wave3PlusNitpicks: b.wave3PlusNitpicks,
        missedEscapes: b.missedEscapes,
        effectivePrecision: round1(effectivePrecision * 100),
        severityInflationRate: round1(severityInflationRate * 100),
        wave3NitpickRate: round1(wave3NitpickRate * 100),
        score: total,
        breakdown: {
          precisionScore,
          highRiskScore,
          antiNitpickScore,
          noiseScore,
        },
      };
    })
    .toSorted((a, b) => b.totalThreads - a.totalThreads);

  // Bot Nash Equilibrium (100 pts across 5 dimensions)
  const totalVerifiedFixes =
    totalExplicitFix + totalOutdatedFix + totalCommitNoReply;
  const globalDenom = totalVerifiedFixes + totalRebuttal + totalDupSpam;
  const globalPrecision =
    globalDenom > 0 ? totalVerifiedFixes / globalDenom : 1;
  const globalSilentRate =
    totalThreads > 0 ? totalTrueSilent / totalThreads : 0;
  const threadedPrs = prAudits.filter((p) => p.threadsTotal > 0);
  const convergedIn2Waves =
    threadedPrs.length > 0
      ? threadedPrs.filter((p) => p.totalWaves <= 2).length / threadedPrs.length
      : 1;
  const multiSourceRate =
    prAudits.length > 0
      ? prAudits.filter((p) => p.sourcesCount >= 2).length / prAudits.length
      : 0;
  const top2MergerShare =
    prAudits.length > 0
      ? [...mergers.values()]
          .toSorted((a, b) => b - a)
          .slice(0, 2)
          .reduce((a, b) => a + b, 0) / prAudits.length
      : 0;

  const nashFinderPrecision = round1(clamp(globalPrecision * 25, 0, 25));
  const nashFixerResponse = round1(
    clamp(
      20 -
        globalSilentRate * 40 -
        (totalCommitNoReply / Math.max(1, totalThreads)) * 10,
      0,
      20,
    ),
  );
  const nashConvergence = round1(
    clamp(
      convergedIn2Waves * 20 -
        Math.max(
          0,
          (highSpinPrs.length / Math.max(1, threadedPrs.length) - 0.15) * 15,
        ),
      0,
      20,
    ),
  );
  const nashOrthogonality = round1(
    clamp(
      14 +
        multiSourceRate * 6 -
        (totalDupSpam / Math.max(1, totalThreads)) * 12 -
        Math.min(4, totalIssueNoise / Math.max(1, prAudits.length) / 3),
      0,
      20,
    ),
  );
  const nashReferee = round1(
    clamp(
      15 -
        Math.max(0, top2MergerShare - 0.5) * 10 -
        Math.min(3, totalUnresolved * 1.5),
      0,
      15,
    ),
  );
  const nashTotal = round1(
    nashFinderPrecision +
      nashFixerResponse +
      nashConvergence +
      nashOrthogonality +
      nashReferee,
  );

  let regime = 'Pareto-Optimal';
  if (globalSilentRate > 0.12) {
    regime = 'Rubber-Stamp';
  } else if (nashTotal < 80 && convergedIn2Waves < 0.75) {
    regime = 'High-Friction Multi-Wave';
  } else if (nashTotal < 80) {
    regime = 'Sub-Optimal Transition';
  }

  const healthScores = prAudits.map((p) => p.health.total);
  const healthMean =
    healthScores.length > 0
      ? round1(healthScores.reduce((a, b) => a + b, 0) / healthScores.length)
      : 0;
  const healthMedian = round1(percentile(healthScores, 0.5));
  const effectiveLocs = prAudits.map((p) => p.health.effectiveLoc);

  return {
    summary: {
      prCount: prAudits.length,
      totalThreads,
      closures: {
        explicitFix: totalExplicitFix,
        outdatedFix: totalOutdatedFix,
        commitVerifiedNoReply: totalCommitNoReply,
        evidencedRebuttal: totalRebuttal,
        duplicateSpam: totalDupSpam,
        trueSilentClose: totalTrueSilent,
        unresolved: totalUnresolved,
      },
      healthMean,
      healthMedian,
      effectiveLocP50: Math.round(percentile(effectiveLocs, 0.5)),
      effectiveLocP90: Math.round(percentile(effectiveLocs, 0.9)),
      mergeHoursP50: round1(percentile(mergeHours, 0.5)),
      mergeHoursP90: round1(percentile(mergeHours, 0.9)),
      dismissedApprovals: totalDismissedApprovals,
      issueNoise: totalIssueNoise,
      crossSourceOverlap: totalCrossSourceOverlap,
      highSpinCount: highSpinPrs.length,
      totalEscapes: [...escapesByPr.values()].reduce(
        (sum, list) => sum + list.length,
        0,
      ),
      bundledPrCount: prAudits.filter((p) => p.health.scopeFlags.length > 0)
        .length,
    },
    nashEquilibrium: {
      total: nashTotal,
      regime,
      dimensions: {
        finderPrecision: nashFinderPrecision,
        fixerResponse: nashFixerResponse,
        convergence: nashConvergence,
        orthogonality: nashOrthogonality,
        referee: nashReferee,
      },
    },
    botScorecard,
    prAudits,
    highSpinPrs: highSpinPrs.toSorted((a, b) => b.waves - a.waves).slice(0, 15),
  };
}

function renderMarkdownReport(report) {
  const s = report.summary;
  const n = report.nashEquilibrium;
  const lines = [
    '# Dual-Track Code Review Weekly Audit',
    '',
    `- **PR 总数**: ${s.prCount} | **全量行内线程**: ${s.totalThreads} | **合并后 7 天逃逸**: ${s.totalEscapes}`,
    `- **轨 A · PR 工程健康分**: 均分 **${s.healthMean}** / 中位数 **${s.healthMedian}** | 有效规模 P50=${s.effectiveLocP50} / P90=${s.effectiveLocP90} LOC | 疑似混杂/偏移 PR: ${s.bundledPrCount}`,
    `- **轨 B · Bot 纳什均衡**: **${n.total} / 100**（${n.regime}）| 合并中位 ${s.mergeHoursP50}h / P90 ${s.mergeHoursP90}h | 审批失效 ${s.dismissedApprovals} | 高自旋 PR ${s.highSpinCount}`,
    `- **四态闭环**: 显式修复 ${s.closures.explicitFix} · 行锚失效 ${s.closures.outdatedFix} · 提交佐证未留痕 ${s.closures.commitVerifiedNoReply} · 有据反驳 ${s.closures.evidencedRebuttal} · 重复刷屏 ${s.closures.duplicateSpam} · 真静默关闭 ${s.closures.trueSilentClose} · 未解决 ${s.closures.unresolved}`,
    '',
    '## 轨 B · 各 Bot 准确度与反追细节评分（100 分制）',
    '',
    '| 审查源 | 线程 | 有效精准率 | 严重度虚标 | Wave≥3 追细节 | 重复刷屏 | 真静默 | 逃逸漏报 | 综合分 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ];

  for (const b of report.botScorecard) {
    lines.push(
      `| ${b.source} | ${b.totalThreads} | ${b.effectivePrecision}% | ${b.severityInflationRate}% | ${b.wave3PlusNitpicks} (${b.wave3NitpickRate}%) | ${b.duplicateSpam} | ${b.trueSilentClose} | ${b.missedEscapes} | **${b.score}** |`,
    );
  }

  lines.push(
    '',
    '## 轨 A · PR 工程健康分异常榜（最低 15 个）',
    '',
    '| PR | 总分 | 主线纯度(25) | 架构(25) | 隐私安全(25) | 日志(10) | 卫生(15) | 有效LOC | 标记 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---|',
  );

  const lowest = report.prAudits
    .toSorted((a, b) => a.health.total - b.health.total)
    .slice(0, 15);
  for (const p of lowest) {
    const d = p.health.dimensions;
    const flags = [
      ...p.health.scopeFlags,
      ...p.health.escapes.map((e) => `${e.kind}:#${e.number}`),
    ].join(', ');
    lines.push(
      `| #${p.number} ${String(p.title || '')
        .replace(/\|/g, '\\|')
        .slice(
          0,
          48,
        )} | **${p.health.total}·${p.health.grade}** | ${d.scopePurity} | ${d.architecture} | ${d.privacySecurity} | ${d.loggingObservability} | ${d.deliveryHygiene} | ${p.health.effectiveLoc} | ${flags || '–'} |`,
    );
  }

  return `${lines.join('\n')}\n`;
}

function parseCliArgs(argv) {
  const args = { format: 'md', input: null, postMerge: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--input') {
      i += 1;
      args.input = argv[i];
    } else if (flag === '--post-merge') {
      i += 1;
      args.postMerge = argv[i];
    } else if (flag === '--format') {
      i += 1;
      args.format = argv[i] || 'md';
    } else if (flag === '--out') {
      i += 1;
      args.out = argv[i];
    }
  }
  return args;
}

function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (!args.input) {
    throw new Error(
      'Usage: node development/scripts/code-review-weekly-audit.js --input <prs.json> [--post-merge <prs.json>] [--format md|json] [--out <file>]',
    );
  }
  const windowPrs = JSON.parse(fs.readFileSync(args.input, 'utf8'));
  const postMergePrs = args.postMerge
    ? JSON.parse(fs.readFileSync(args.postMerge, 'utf8'))
    : [];
  const report = runWeeklyAudit(windowPrs, { postMergePrs });
  const output =
    args.format === 'json'
      ? `${JSON.stringify(report, null, 2)}\n`
      : renderMarkdownReport(report);
  if (args.out) {
    fs.writeFileSync(args.out, output, 'utf8');
  } else {
    process.stdout.write(output);
  }
  return report;
}

if (require.main === module) {
  runCli();
}

module.exports = {
  classifyReviewSource,
  classifyFindingDomain,
  classifyThreadClosure,
  linkPostMergeEscapes,
  scorePrEngineeringHealth,
  runWeeklyAudit,
  renderMarkdownReport,
  runCli,
};
