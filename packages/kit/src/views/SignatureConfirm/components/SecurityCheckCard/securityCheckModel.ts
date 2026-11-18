import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  isPrimaryTypeOrderSign,
  isPrimaryTypePermitSign,
} from '@onekeyhq/shared/src/signMessage';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  hasTransactionSecurityFeatures,
  isTransactionSecurityCheckFailed,
  isTransactionSecurityCheckUnavailable,
  isTransactionSecurityNetworkNotSupported,
} from '@onekeyhq/shared/src/utils/transactionSecurityUtils';
import {
  EHostSecurityLevel,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { ISignatureConfirmDisplay } from '@onekeyhq/shared/types/signatureConfirm';
import {
  ETransactionSecurityResultCode,
  type ITransactionSecurityCheckResult,
} from '@onekeyhq/shared/types/transactionSecurity';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import { getCustomHexDataAlertTitleIds } from '../CustomHexDataAlert/utils';

import {
  getAddressRiskItems,
  getParserAlertDisplay,
  normalizeAlertText,
  normalizeSecurityFindingTitle,
  shouldShowNoIssueSection,
} from './utils';

import type { IntlShape } from 'react-intl';

export type ISecurityCheckKind = 'transaction' | 'message';

export type ISecurityCheckCategory = 'site' | 'operation';

type ISecurityCheckFindingStatus = 'critical' | 'warning' | 'unknown' | 'info';

export type ISecurityCheckStatus =
  | ISecurityCheckFindingStatus
  | 'success'
  | 'loading'
  | 'check_failed'
  | 'limited';

const CHECK_FAILED_FINDING_ID = 'tx-security-check-failed';
export const SITE_UNKNOWN_FINDING_ID = 'site-unknown';
export const PERMIT_FINDING_ID = 'message-permit';
const PARSE_FALLBACK_FINDING_IDS = new Set([
  'tx-parse-fallback',
  'message-parse-fallback',
]);

const SECURITY_CHECK_STATUS_WEIGHT: Record<
  Exclude<ISecurityCheckStatus, 'limited'>,
  number
> = {
  critical: 5,
  warning: 4,
  unknown: 3,
  check_failed: 3,
  info: 2,
  success: 1,
  loading: 0,
};

const CATEGORY_ORDER: ISecurityCheckCategory[] = ['site', 'operation'];

export type ISecurityCheckConfirmation = 'none' | 'pending' | 'risk';

type ISecurityCheckFindingAction =
  | {
      type: 'site';
      origin: string;
      urlSecurityInfo: IHostSecurity;
    }
  | {
      type: 'transactionSecurity';
      result: ITransactionSecurityCheckResult;
    };

export type ISecurityCheckFinding = {
  id: string;
  category: ISecurityCheckCategory;
  status: ISecurityCheckFindingStatus;
  title: string;
  description?: string;
  action?: ISecurityCheckFindingAction;
};

export type ISecurityCheckCoverageSource = 'site' | 'parser' | 'requestScan';

export type ISecurityCheckCoverageState =
  | 'pending'
  | 'completed'
  | 'failed'
  | 'unavailable'
  | 'networkUnsupported'
  | 'unknown'
  | 'notApplicable'
  | 'locked';

export type ISecurityCheckCoverageItem = {
  source: ISecurityCheckCoverageSource;
  state: ISecurityCheckCoverageState;
};

export type ISecurityCheckViewModel = {
  kind: ISecurityCheckKind;
  status?: ISecurityCheckStatus;
  confirmation: ISecurityCheckConfirmation;
  acknowledgementKey: string;
  // A risk to accept that has already landed, while other checks may still run, and the key of what it is: SignGuard's
  // button names a finding as soon as it is known, and a new one (never the end of a check) asks for a fresh look.
  hasRisk: boolean;
  riskKey: string;
  findings: ISecurityCheckFinding[];
  coverage: ISecurityCheckCoverageItem[];
  isPending: boolean;
  // SignGuard looked and found nothing: its button says "Checked" as the check ends.
  isNothingFound: boolean;
  showPrimeInvite: boolean;
  // S2.17: a Permit or an order from a site that isn't verified, where nothing else turned up. What remains is what a
  // verified site would drop, so the page names the site instead of a warning.
  isSiteUnverifiedOnly?: boolean;
  // S2.15: a request that hands over the power to spend whose site check didn't answer. It stays unfinished, as while the
  // check runs: only what lands whatever the site is counts as a risk.
  isSiteUnanswered?: boolean;
};

type IIntl = Pick<IntlShape, 'formatMessage'>;

type IBuildSecurityCheckModelParams = {
  kind: ISecurityCheckKind;
  requestKey?: string;
  origin?: string;
  urlSecurityInfo?: IHostSecurity;
  decodedTxs?: IDecodedTx[];
  messageDisplay?: ISignatureConfirmDisplay;
  unsignedMessage?: IUnsignedMessage;
  isRiskSignMethod?: boolean;
  isConfirmationRequired?: boolean;
  isMessageParseFallback?: boolean;
  isParserPending?: boolean;
  transactionSecurityInfo?: ITransactionSecurityCheckResult;
  isTransactionSecurityPending?: boolean;
  isTransactionSecurityApplicable?: boolean;
  isPrimeUser?: boolean;
  // The site check didn't answer (a timeout or an error): its 'unknown' level then says nothing about the site.
  isSiteCheckFailed?: boolean;
  // The request hands over the power to spend (SignGuard's allowance).
  hasAllowance?: boolean;
  // The server reads the Permit as a revoke and raises nothing about it: it takes the power to spend away, so a site that
  // isn't verified asks for nothing on its own (6.10d).
  isRevoke?: boolean;
  // The account signing, to tell an order that pays out to it from one that pays someone else.
  accountAddress?: string;
  intl: IIntl;
};

function isTransactionParseFallback(decodedTx: IDecodedTx) {
  return decodedTx.isLocalParsed && !decodedTx.hasServerSecurityAnalysis;
}

function getSiteCoverage({
  origin,
  urlSecurityInfo,
}: Pick<
  IBuildSecurityCheckModelParams,
  'origin' | 'urlSecurityInfo'
>): ISecurityCheckCoverageState {
  if (!origin) {
    return 'notApplicable';
  }
  if (!urlSecurityInfo?.level) {
    return 'pending';
  }
  return urlSecurityInfo.level === EHostSecurityLevel.Unknown
    ? 'unknown'
    : 'completed';
}

function getParserCoverage({
  kind,
  decodedTxs,
  messageDisplay,
  isMessageParseFallback,
  isParserPending,
}: Pick<
  IBuildSecurityCheckModelParams,
  | 'kind'
  | 'decodedTxs'
  | 'messageDisplay'
  | 'isMessageParseFallback'
  | 'isParserPending'
>): ISecurityCheckCoverageState {
  if (isParserPending) {
    return 'pending';
  }
  if (kind === 'transaction') {
    if (!decodedTxs?.length) {
      return 'notApplicable';
    }
    return decodedTxs.some(isTransactionParseFallback)
      ? 'unknown'
      : 'completed';
  }
  if (!messageDisplay) {
    return 'notApplicable';
  }
  return isMessageParseFallback ? 'unknown' : 'completed';
}

function getRequestScanCoverage({
  isPrimeUser,
  isTransactionSecurityPending,
  isTransactionSecurityApplicable,
  transactionSecurityInfo,
}: Pick<
  IBuildSecurityCheckModelParams,
  | 'isPrimeUser'
  | 'isTransactionSecurityPending'
  | 'isTransactionSecurityApplicable'
  | 'transactionSecurityInfo'
>): ISecurityCheckCoverageState {
  if (isTransactionSecurityPending) {
    return 'pending';
  }
  if (transactionSecurityInfo) {
    if (isTransactionSecurityCheckUnavailable(transactionSecurityInfo)) {
      return 'unavailable';
    }
    if (isTransactionSecurityNetworkNotSupported(transactionSecurityInfo)) {
      return 'networkUnsupported';
    }
    if (isTransactionSecurityCheckFailed(transactionSecurityInfo)) {
      return 'failed';
    }
    if (transactionSecurityInfo.coverage?.hasFailedRequests) {
      return 'failed';
    }
    if (transactionSecurityInfo.coverage?.hasUncoveredRequests) {
      return 'unknown';
    }
    return transactionSecurityInfo.level === EHostSecurityLevel.Unknown
      ? 'unknown'
      : 'completed';
  }
  if (isTransactionSecurityApplicable !== true) {
    return 'notApplicable';
  }
  return isPrimeUser === false ? 'locked' : 'notApplicable';
}

export function getSecurityCheckCoverage(
  params: Pick<
    IBuildSecurityCheckModelParams,
    | 'kind'
    | 'origin'
    | 'urlSecurityInfo'
    | 'decodedTxs'
    | 'messageDisplay'
    | 'isMessageParseFallback'
    | 'isParserPending'
    | 'transactionSecurityInfo'
    | 'isTransactionSecurityPending'
    | 'isTransactionSecurityApplicable'
    | 'isPrimeUser'
  >,
): ISecurityCheckCoverageItem[] {
  return [
    { source: 'site', state: getSiteCoverage(params) },
    { source: 'parser', state: getParserCoverage(params) },
    { source: 'requestScan', state: getRequestScanCoverage(params) },
  ];
}

function isCheckFailedFinding(finding: ISecurityCheckFinding) {
  return finding.id === CHECK_FAILED_FINDING_ID;
}

export function canRetryTransactionSecurityCheck(
  findings: ISecurityCheckFinding[],
) {
  return findings.some(isCheckFailedFinding);
}

function shouldUseCheckFailedStatus(findings: ISecurityCheckFinding[]) {
  if (!findings.some(isCheckFailedFinding)) {
    return false;
  }
  return !findings.some(
    (finding) =>
      !isCheckFailedFinding(finding) &&
      (finding.status === 'critical' ||
        finding.status === 'warning' ||
        finding.status === 'unknown'),
  );
}

function isDecisionSecurityFinding(finding: ISecurityCheckFinding) {
  return finding.status === 'critical' || finding.status === 'warning';
}

function isParseFallbackFinding(finding: ISecurityCheckFinding) {
  return PARSE_FALLBACK_FINDING_IDS.has(finding.id);
}

function shouldUseLimitedStatus({
  status,
  confirmation,
  findings,
}: {
  status?: ISecurityCheckStatus;
  confirmation: ISecurityCheckConfirmation;
  findings: ISecurityCheckFinding[];
}) {
  if (status !== 'unknown' || confirmation !== 'none') {
    return false;
  }
  const unknownFindings = findings.filter(
    (finding) => finding.status === 'unknown',
  );
  return (
    unknownFindings.length > 0 && unknownFindings.every(isParseFallbackFinding)
  );
}

export function sortSecurityFindings(findings: ISecurityCheckFinding[]) {
  return findings.toSorted((a, b) => {
    const weightDiff =
      SECURITY_CHECK_STATUS_WEIGHT[b.status] -
      SECURITY_CHECK_STATUS_WEIGHT[a.status];
    if (weightDiff !== 0) {
      return weightDiff;
    }
    return (
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
    );
  });
}

const CARD_DECISION_FINDING_LIMIT = 3;

function isGenericConfirmationFinding(finding: ISecurityCheckFinding) {
  return (
    finding.id === 'tx-confirmation-required' ||
    finding.id === 'message-confirmation-required'
  );
}

function hasNonGenericOperationDecision(findings: ISecurityCheckFinding[]) {
  return findings.some(
    (finding) =>
      finding.category === 'operation' &&
      isDecisionSecurityFinding(finding) &&
      !isGenericConfirmationFinding(finding),
  );
}

function isRedundantUnknownFinding(
  finding: ISecurityCheckFinding,
  status?: ISecurityCheckStatus,
) {
  // Retry is bound to tx-security-check-failed by row id, so that finding is
  // never part of this whitelist. Unknown detail text and actions stay visible.
  return (
    status === 'unknown' &&
    finding.status === 'unknown' &&
    !finding.description?.trim() &&
    !finding.action &&
    (finding.id === SITE_UNKNOWN_FINDING_ID ||
      finding.id === 'tx-parse-fallback' ||
      finding.id === 'tx-security-partial-coverage')
  );
}

function selectDisplaySecurityFindings(
  findings: ISecurityCheckFinding[],
  status?: ISecurityCheckStatus,
) {
  const hideGenericConfirmation = hasNonGenericOperationDecision(findings);
  return findings.filter((finding) => {
    if (finding.id === 'message-typed-data' && finding.status === 'info') {
      return false;
    }
    // Site-only risk must not hide the generic operation explanation.
    if (hideGenericConfirmation && isGenericConfirmationFinding(finding)) {
      return false;
    }
    return !isRedundantUnknownFinding(finding, status);
  });
}

export function getCardSecurityFindings(
  findings: ISecurityCheckFinding[],
  status?: ISecurityCheckStatus,
) {
  const sortedFindings = sortSecurityFindings(
    selectDisplaySecurityFindings(findings, status),
  );
  const decisionFindings = sortedFindings.filter(isDecisionSecurityFinding);
  const visibleFindings = [
    ...decisionFindings.slice(0, CARD_DECISION_FINDING_LIMIT),
    ...sortedFindings.filter((finding) => !isDecisionSecurityFinding(finding)),
  ];
  return {
    allDecisionFindings: decisionFindings,
    visibleFindings,
    hasHiddenDecisionFindings:
      decisionFindings.length > CARD_DECISION_FINDING_LIMIT,
  };
}

function getCeremonialFindingDescriptions(intl: IIntl) {
  return [
    intl.formatMessage({ id: ETranslations.global_an_error_occurred_desc }),
    intl.formatMessage({
      id: ETranslations.dapp_connect_security_checks_tx_review_required__desc,
    }),
    intl.formatMessage({
      id: ETranslations.dapp_connect_security_checks_signature_review_required__desc,
    }),
  ];
}

function omitCeremonialDescription(
  content: string | undefined,
  ceremonial: string[],
) {
  const text = content?.trim();
  if (!text || ceremonial.includes(text)) {
    return undefined;
  }
  return text;
}

function getCheckFailedFinding(
  intl: IIntl,
  description?: string,
): ISecurityCheckFinding {
  return {
    id: CHECK_FAILED_FINDING_ID,
    category: 'operation',
    status: 'unknown',
    title: intl.formatMessage({
      id: ETranslations.transaction_security_check_incomplete__title,
    }),
    ...(description ? { description } : {}),
  };
}

const SITE_RISK_FINDING_CONFIG: Partial<
  Record<
    EHostSecurityLevel,
    {
      id: string;
      status: ISecurityCheckFindingStatus;
      titleId: ETranslations;
    }
  >
> = {
  [EHostSecurityLevel.High]: {
    id: 'site-high',
    status: 'critical',
    titleId: ETranslations.dapp_connect_malicious_site_warning,
  },
  [EHostSecurityLevel.Medium]: {
    id: 'site-medium',
    status: 'warning',
    titleId: ETranslations.dapp_connect_suspected_malicious_behavior,
  },
};

function getSiteFinding({
  origin,
  urlSecurityInfo,
  intl,
}: Pick<
  IBuildSecurityCheckModelParams,
  'origin' | 'urlSecurityInfo' | 'intl'
>): ISecurityCheckFinding | undefined {
  if (!origin || !urlSecurityInfo?.level) {
    return undefined;
  }

  const riskFindingConfig = SITE_RISK_FINDING_CONFIG[urlSecurityInfo.level];
  if (riskFindingConfig) {
    return {
      id: riskFindingConfig.id,
      category: 'site',
      status: riskFindingConfig.status,
      title:
        urlSecurityInfo.alert ||
        intl.formatMessage({ id: riskFindingConfig.titleId }),
      action: urlSecurityInfo.detail
        ? { type: 'site', origin, urlSecurityInfo }
        : undefined,
    };
  }

  if (urlSecurityInfo.level === EHostSecurityLevel.Security) {
    return undefined;
  }

  return {
    id: SITE_UNKNOWN_FINDING_ID,
    category: 'site',
    status: 'unknown',
    title: intl.formatMessage({ id: ETranslations.global_unverified }),
  };
}

function getTransactionSecurityFinding({
  transactionSecurityInfo,
  intl,
}: Pick<IBuildSecurityCheckModelParams, 'transactionSecurityInfo' | 'intl'>):
  | ISecurityCheckFinding
  | undefined {
  if (
    !transactionSecurityInfo ||
    transactionSecurityInfo.level === EHostSecurityLevel.Security ||
    isTransactionSecurityCheckUnavailable(transactionSecurityInfo) ||
    isTransactionSecurityNetworkNotSupported(transactionSecurityInfo)
  ) {
    return undefined;
  }

  const ceremonial = getCeremonialFindingDescriptions(intl);

  if (isTransactionSecurityCheckFailed(transactionSecurityInfo)) {
    return getCheckFailedFinding(
      intl,
      omitCeremonialDescription(
        transactionSecurityInfo.detail.content,
        ceremonial,
      ),
    );
  }

  let fallbackTitleId =
    ETranslations.dapp_connect_security_checks_risk_review_required__title;
  if (
    transactionSecurityInfo.detail.code ===
    ETransactionSecurityResultCode.UnableToAssess
  ) {
    fallbackTitleId =
      ETranslations.transaction_security_unable_to_assess__title;
  } else if (transactionSecurityInfo.level === EHostSecurityLevel.Unknown) {
    fallbackTitleId = ETranslations.global_unverified;
  }
  const title =
    transactionSecurityInfo.detail.title?.trim() ||
    intl.formatMessage({ id: fallbackTitleId });
  const description = omitCeremonialDescription(
    transactionSecurityInfo.detail.content,
    ceremonial,
  );
  let status: ISecurityCheckFindingStatus = 'unknown';
  if (transactionSecurityInfo.level === EHostSecurityLevel.High) {
    status = 'critical';
  } else if (transactionSecurityInfo.level === EHostSecurityLevel.Medium) {
    status = 'warning';
  }

  return {
    id: `tx-security-${transactionSecurityInfo.detail.code}`,
    category: 'operation',
    status,
    title,
    description,
    action: hasTransactionSecurityFeatures(transactionSecurityInfo)
      ? {
          type: 'transactionSecurity',
          result: transactionSecurityInfo,
        }
      : undefined,
  };
}

function getTransactionSecurityCoverageFinding({
  transactionSecurityInfo,
  requestScanCoverage,
  intl,
}: Pick<IBuildSecurityCheckModelParams, 'transactionSecurityInfo' | 'intl'> & {
  requestScanCoverage: ISecurityCheckCoverageState;
}): ISecurityCheckFinding | undefined {
  if (
    !transactionSecurityInfo ||
    transactionSecurityInfo.level === EHostSecurityLevel.Unknown ||
    isTransactionSecurityCheckFailed(transactionSecurityInfo)
  ) {
    return undefined;
  }
  if (requestScanCoverage === 'failed') {
    return getCheckFailedFinding(intl);
  }
  if (requestScanCoverage === 'unknown') {
    return {
      id: 'tx-security-partial-coverage',
      category: 'operation',
      status: 'unknown',
      title: intl.formatMessage({ id: ETranslations.global_unverified }),
    };
  }
  return undefined;
}

function getCustomHexFindings({
  decodedTxs,
  intl,
}: Pick<
  IBuildSecurityCheckModelParams,
  'decodedTxs' | 'intl'
>): ISecurityCheckFinding[] {
  const findings: ISecurityCheckFinding[] = [];
  const seenTitleIds = new Set<ETranslations>();
  decodedTxs
    ?.filter((decodedTx) => decodedTx.isCustomHexData)
    .forEach((decodedTx) => {
      getCustomHexDataAlertTitleIds(decodedTx).forEach((titleId) => {
        if (seenTitleIds.has(titleId)) {
          return;
        }
        seenTitleIds.add(titleId);
        findings.push({
          id: `custom-hex-${titleId}`,
          category: 'operation',
          status: 'warning',
          title: intl.formatMessage({ id: titleId }),
        });
      });
    });
  return findings;
}

function isEquivalentParserAlert(
  alert: string,
  finding: ISecurityCheckFinding,
) {
  const normalizedAlert = normalizeAlertText(alert);
  if (!normalizedAlert) {
    return false;
  }

  return [finding.title, finding.description].some((text) => {
    const normalizedText = normalizeAlertText(text);
    return normalizedText && normalizedAlert === normalizedText;
  });
}

function dedupeAlertTexts(alerts: string[]) {
  const seen = new Set<string>();
  return alerts.filter((alert) => {
    const key = normalizeAlertText(alert);
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function isHostRiskLevel(level?: EHostSecurityLevel) {
  return (
    level === EHostSecurityLevel.High || level === EHostSecurityLevel.Medium
  );
}

function getPermitContext({
  kind,
  unsignedMessage,
  urlSecurityInfo,
  isRevoke,
}: Pick<
  IBuildSecurityCheckModelParams,
  'kind' | 'unsignedMessage' | 'urlSecurityInfo' | 'isRevoke'
>) {
  const isPermitSignMethod = Boolean(
    kind === 'message' &&
    unsignedMessage &&
    isPrimaryTypePermitSign({ unsignedMessage }),
  );
  const isOrderSignMethod = Boolean(
    kind === 'message' &&
    unsignedMessage &&
    isPrimaryTypeOrderSign({ unsignedMessage }),
  );
  const isSiteVerified = urlSecurityInfo?.level === EHostSecurityLevel.Security;
  return {
    isPermitSignMethod,
    isOrderSignMethod,
    isSiteVerified,
    isTrustedAuthorization:
      (isPermitSignMethod || isOrderSignMethod) && isSiteVerified,
    isPermitRevoke: isPermitSignMethod && Boolean(isRevoke),
  };
}

function getValidParserAlerts(
  params: IBuildSecurityCheckModelParams,
  {
    isTrustedAuthorization,
  }: Pick<ReturnType<typeof getPermitContext>, 'isTrustedAuthorization'>,
) {
  // Trusted Permit/Order on a Security site drops every parser string[] alert.
  // Matching is typed-data primaryType + site level, not translated prose.
  if (isTrustedAuthorization) {
    return [];
  }
  const parserAlerts =
    params.kind === 'transaction'
      ? (params.decodedTxs?.flatMap(
          (decodedTx) => decodedTx.txDisplay?.alerts ?? [],
        ) ?? [])
      : (params.messageDisplay?.alerts ?? []);
  return dedupeAlertTexts(parserAlerts.filter(Boolean));
}

function getConfirmationCauses({
  params,
  isTrustedAuthorization,
  isPermitRevoke,
  validParserAlerts,
  addressRisk,
}: {
  params: IBuildSecurityCheckModelParams;
  isTrustedAuthorization: boolean;
  isPermitRevoke: boolean;
  validParserAlerts: string[];
  addressRisk: ReturnType<typeof getAddressRiskItems>;
}) {
  const {
    kind,
    origin,
    urlSecurityInfo,
    decodedTxs,
    isConfirmationRequired,
    isRiskSignMethod,
    transactionSecurityInfo,
  } = params;
  const causes: {
    site?: {
      origin: string;
      level: EHostSecurityLevel;
      alert: string;
      detail?: IHostSecurity['detail'];
      attackTypes: IHostSecurity['attackTypes'];
    };
    prime?: {
      level: EHostSecurityLevel;
      detail: ITransactionSecurityCheckResult['detail'];
    };
    txConfirmationRequired?: true;
    messageConfirmationRequired?: true;
    isRiskSignMethod?: true;
    parserAlerts?: string[];
    addressRisk?: {
      address: string;
      tags: {
        displayType: string;
        value: string;
        key?: string;
      }[];
    }[];
  } = {};

  if (origin && urlSecurityInfo && isHostRiskLevel(urlSecurityInfo.level)) {
    causes.site = {
      origin,
      level: urlSecurityInfo.level,
      alert: urlSecurityInfo.alert,
      detail: urlSecurityInfo.detail,
      attackTypes: urlSecurityInfo.attackTypes,
    };
  }

  if (
    transactionSecurityInfo &&
    !isTransactionSecurityCheckUnavailable(transactionSecurityInfo) &&
    !isTransactionSecurityNetworkNotSupported(transactionSecurityInfo) &&
    isHostRiskLevel(transactionSecurityInfo.level)
  ) {
    causes.prime = {
      level: transactionSecurityInfo.level,
      detail: transactionSecurityInfo.detail,
    };
  }

  if (
    kind === 'transaction' &&
    decodedTxs?.some((decodedTx) => decodedTx.isConfirmationRequired)
  ) {
    causes.txConfirmationRequired = true;
  }

  if (kind === 'message') {
    if (isTrustedAuthorization) {
      if (addressRisk.length) {
        causes.addressRisk = addressRisk;
      }
    } else {
      if (isConfirmationRequired) {
        causes.messageConfirmationRequired = true;
      }
      // Security-site eth_sign still gates through isRiskSignMethod; that is an
      // intentional strengthening versus the historical Security short-circuit.
      // A revoke's risky sign method is only the unverified site, and a revoke hands it nothing.
      if (isRiskSignMethod && !isPermitRevoke) {
        causes.isRiskSignMethod = true;
      }
      if (
        urlSecurityInfo?.level !== EHostSecurityLevel.Security &&
        validParserAlerts.length > 0
      ) {
        causes.parserAlerts = validParserAlerts;
      }
    }
  }

  return causes;
}

function getOperationFindings(
  params: IBuildSecurityCheckModelParams,
  {
    isPermitSignMethod,
    isOrderSignMethod,
    isSiteVerified,
    isTrustedAuthorization,
    isPermitRevoke,
  }: ReturnType<typeof getPermitContext>,
  validParserAlerts: string[],
): ISecurityCheckFinding[] {
  const {
    kind,
    origin,
    decodedTxs,
    unsignedMessage,
    isRiskSignMethod,
    isConfirmationRequired,
    isMessageParseFallback,
    intl,
  } = params;
  const findings: ISecurityCheckFinding[] = [];
  const localMessageFindings: ISecurityCheckFinding[] = [];

  if (kind === 'message' && unsignedMessage) {
    const isTypedData =
      unsignedMessage.type === EMessageTypesEth.TYPED_DATA_V3 ||
      unsignedMessage.type === EMessageTypesEth.TYPED_DATA_V4;

    // A revoke warns of nothing, as on a verified site.
    if (isTypedData && !isSiteVerified && !isPermitRevoke) {
      if (isPermitSignMethod) {
        localMessageFindings.push({
          id: PERMIT_FINDING_ID,
          category: 'operation',
          status: 'warning',
          title: intl.formatMessage({
            id: ETranslations.dapp_connect_security_checks_permit_signature_request__title,
          }),
          description: intl.formatMessage({
            id: ETranslations.dapp_connect_permit_sign_alert,
          }),
        });
      } else if (isOrderSignMethod) {
        localMessageFindings.push({
          id: 'message-order',
          category: 'operation',
          status: 'warning',
          title: intl.formatMessage({
            id: ETranslations.dapp_connect_security_checks_order_signature_request__title,
          }),
          description: intl.formatMessage({
            id: ETranslations.dapp_connect_security_checks_order_signature_request__desc,
          }),
        });
      } else {
        localMessageFindings.push({
          id: 'message-typed-data',
          category: 'operation',
          status: isRiskSignMethod ? 'warning' : 'info',
          title: intl.formatMessage({
            id: ETranslations.dapp_connect_security_checks_typed_data_signature_request__title,
          }),
          description: intl.formatMessage({
            id: ETranslations.dapp_connect_security_checks_typed_data_signature_request__desc,
          }),
        });
      }
    }

    if (isRiskSignMethod && !isTypedData) {
      localMessageFindings.push({
        id: 'message-risk-sign-method',
        category: 'operation',
        status: 'critical',
        title: intl.formatMessage({
          id: ETranslations.dapp_connect_security_checks_risky_signature_method__title,
        }),
        description: intl.formatMessage({
          id: ETranslations.dapp_connect_risk_sign,
        }),
      });
    }
  }

  const customHexFindings = getCustomHexFindings({ decodedTxs, intl });
  const localOperationFindings = [
    ...localMessageFindings,
    ...customHexFindings,
  ];

  validParserAlerts
    .filter(
      (alert) =>
        !localOperationFindings.some((finding) =>
          isEquivalentParserAlert(alert, finding),
        ),
    )
    .forEach((alert, index) => {
      const { title, description } = getParserAlertDisplay(alert);
      findings.push({
        id: `parser-alert-${index}-${alert}`,
        category: 'operation',
        status: 'warning',
        title,
        description,
      });
    });

  if (
    kind === 'transaction' &&
    decodedTxs?.some((decodedTx) => decodedTx.isConfirmationRequired)
  ) {
    findings.push({
      id: 'tx-confirmation-required',
      category: 'operation',
      status: 'warning',
      title: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_risk_review_required__title,
      }),
      description: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_tx_review_required__desc,
      }),
    });
  }

  if (kind === 'message' && isConfirmationRequired && !isTrustedAuthorization) {
    findings.push({
      id: 'message-confirmation-required',
      category: 'operation',
      status: 'warning',
      title: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_risk_review_required__title,
      }),
      description: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_signature_review_required__desc,
      }),
    });
  }

  findings.push(...localMessageFindings);

  if (kind === 'message' && isMessageParseFallback) {
    findings.push({
      id: 'message-parse-fallback',
      category: 'operation',
      status: 'unknown',
      title: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_review_raw_message_data__title,
      }),
      description: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_review_raw_message_data__desc,
      }),
    });
  }

  if (
    kind === 'transaction' &&
    origin &&
    decodedTxs?.some(isTransactionParseFallback)
  ) {
    findings.push({
      id: 'tx-parse-fallback',
      category: 'operation',
      status: 'unknown',
      title: intl.formatMessage({
        id: ETranslations.dapp_connect_transaction_analysis_limited__title,
      }),
      description: intl.formatMessage({
        id: ETranslations.dapp_connect_transaction_analysis_limited__desc,
      }),
    });
  }

  findings.push(...customHexFindings);
  return findings;
}

function dedupeFindings(findings: ISecurityCheckFinding[]) {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    if (seen.has(finding.id)) {
      return false;
    }
    seen.add(finding.id);
    return true;
  });
}

function getHighestFindingStatus(findings: ISecurityCheckFinding[]) {
  return findings.reduce<ISecurityCheckFindingStatus | undefined>(
    (status, finding) =>
      !status ||
      SECURITY_CHECK_STATUS_WEIGHT[finding.status] >
        SECURITY_CHECK_STATUS_WEIGHT[status]
        ? finding.status
        : status,
    undefined,
  );
}

function getDisplayComponents({
  decodedTxs,
  messageDisplay,
}: IBuildSecurityCheckModelParams) {
  return (
    decodedTxs?.flatMap((decodedTx) => decodedTx.txDisplay?.components ?? []) ??
    []
  ).concat(messageDisplay?.components ?? []);
}

export function buildSecurityCheckModel(
  params: IBuildSecurityCheckModelParams,
): ISecurityCheckViewModel {
  const { kind, transactionSecurityInfo } = params;
  const coverage = getSecurityCheckCoverage(params);
  const requestScanCoverage =
    coverage.find(({ source }) => source === 'requestScan')?.state ??
    'notApplicable';
  const siteCoverage = coverage.find(({ source }) => source === 'site')?.state;
  const parserCoverage = coverage.find(
    ({ source }) => source === 'parser',
  )?.state;
  const addressRisk = getAddressRiskItems(getDisplayComponents(params));
  const hasAddressRisk = addressRisk.length > 0;
  // A revoke that names a flagged address keeps today's warning.
  const permitContext = getPermitContext({
    ...params,
    isRevoke: params.isRevoke && !hasAddressRisk,
  });
  const validParserAlerts = getValidParserAlerts(params, permitContext);
  const causes = getConfirmationCauses({
    params,
    isTrustedAuthorization: permitContext.isTrustedAuthorization,
    isPermitRevoke: permitContext.isPermitRevoke,
    validParserAlerts,
    addressRisk,
  });
  const findings = dedupeFindings(
    [
      getSiteFinding(params),
      getTransactionSecurityFinding(params),
      getTransactionSecurityCoverageFinding({
        transactionSecurityInfo,
        requestScanCoverage,
        intl: params.intl,
      }),
      ...getOperationFindings(params, permitContext, validParserAlerts),
    ].filter((finding): finding is ISecurityCheckFinding => Boolean(finding)),
  ).map((finding) => ({
    ...finding,
    title: normalizeSecurityFindingTitle(finding.title),
  }));
  const highestFindingStatus = getHighestFindingStatus(findings);
  const isSecurityCheckPending = coverage.some(
    ({ state }) => state === 'pending',
  );
  const shouldShowNoIssue = shouldShowNoIssueSection({
    hasCardFindings: findings.some((finding) => finding.status !== 'info'),
    hasAddressRisk,
    hasResolvedRequiredChecks:
      (siteCoverage === 'completed' || siteCoverage === 'unknown') &&
      parserCoverage === 'completed',
    isSecurityCheckPending,
  });
  // Confirmation follows explicit reasons, not card warning severity. Common
  // High/Medium site or Prime risk is evaluated before the trusted Permit or
  // Order exemption. Tx parser/Hex findings, parse fallbacks, and warning
  // address tags are display-only. Critical address tags still suppress success.
  const hasRiskConfirmation = Boolean(
    causes.site ||
    causes.prime ||
    causes.txConfirmationRequired ||
    causes.messageConfirmationRequired ||
    causes.isRiskSignMethod ||
    causes.parserAlerts?.length ||
    causes.addressRisk?.length,
  );
  let confirmation: ISecurityCheckConfirmation = 'none';
  if (isSecurityCheckPending) {
    confirmation = 'pending';
  } else if (hasRiskConfirmation) {
    confirmation = 'risk';
  }
  let status: ISecurityCheckStatus | undefined = highestFindingStatus;
  if (
    isSecurityCheckPending &&
    (!status || shouldUseCheckFailedStatus(findings))
  ) {
    status = 'loading';
  } else if ((!status || status === 'info') && shouldShowNoIssue) {
    status = 'success';
  } else if (
    shouldUseCheckFailedStatus(findings) &&
    (!status || status === 'unknown')
  ) {
    status = 'check_failed';
  }
  if (shouldUseLimitedStatus({ status, confirmation, findings })) {
    status = 'limited';
  }
  const showPrimeInvite = Boolean(
    requestScanCoverage === 'locked' &&
    (status === 'success' || status === 'info'),
  );
  // The wallet's own request has no site to check: once its request is read and nothing turned up, SignGuard has looked as
  // far as it can. A site the check couldn't place stays unsaid.
  const isNothingFound =
    status === 'success' ||
    (siteCoverage === 'notApplicable' &&
      (!status || status === 'info') &&
      shouldShowNoIssueSection({
        hasCardFindings: findings.some((finding) => finding.status !== 'info'),
        hasAddressRisk,
        hasResolvedRequiredChecks: parserCoverage === 'completed',
        isSecurityCheckPending,
      }));
  const acknowledgementKey = stableStringify({
    requestKey: params.requestKey ?? '',
    kind,
    confirmation,
    ...causes,
  });
  // A cause a verified site would drop (a signature's parser alerts, its confirmation flag, and a Permit's or an order's
  // risky sign method, which is the unverified site itself) hasn't landed while the site check runs: it could still
  // un-happen, so it neither names itself on SignGuard's button nor counts as a new risk. A request that hands over the
  // power to spend stays so when the site check doesn't answer (S2.15).
  const isSiteUnanswered = Boolean(
    params.isSiteCheckFailed && params.hasAllowance,
  );
  const {
    parserAlerts: _parserAlerts,
    messageConfirmationRequired: _messageConfirmationRequired,
    isRiskSignMethod,
    ...siteIndependentCauses
  } = causes;
  const isSiteSignMethod =
    permitContext.isPermitSignMethod || permitContext.isOrderSignMethod;
  const landedCauses: typeof causes =
    siteCoverage === 'pending' || isSiteUnanswered
      ? {
          ...siteIndependentCauses,
          ...(isRiskSignMethod && !isSiteSignMethod
            ? { isRiskSignMethod }
            : {}),
        }
      : causes;
  const hasLandedRisk = Boolean(
    landedCauses.site ||
    landedCauses.prime ||
    landedCauses.txConfirmationRequired ||
    landedCauses.messageConfirmationRequired ||
    landedCauses.isRiskSignMethod ||
    landedCauses.parserAlerts?.length ||
    landedCauses.addressRisk?.length,
  );
  const riskKey = stableStringify({
    requestKey: params.requestKey ?? '',
    kind,
    ...landedCauses,
  });
  // An order that pays out to another address keeps its warning: that is the shape of an order phishing.
  const isPaidToOther = getDisplayComponents(params).some(
    (component) =>
      (component as { role?: string }).role === 'swapReceiver' &&
      'address' in component &&
      typeof component.address === 'string' &&
      Boolean(params.accountAddress) &&
      component.address.toLowerCase() !== params.accountAddress?.toLowerCase(),
  );
  const isSiteUnverifiedOnly = Boolean(
    (permitContext.isPermitSignMethod || permitContext.isOrderSignMethod) &&
    !permitContext.isPermitRevoke &&
    params.origin &&
    siteCoverage === 'unknown' &&
    !params.isSiteCheckFailed &&
    parserCoverage === 'completed' &&
    requestScanCoverage !== 'failed' &&
    !causes.site &&
    !causes.prime &&
    addressRisk.length === 0 &&
    !isPaidToOther,
  );

  return {
    kind,
    status,
    confirmation,
    acknowledgementKey,
    hasRisk: hasLandedRisk,
    riskKey,
    findings,
    coverage,
    isPending: isSecurityCheckPending,
    isNothingFound,
    showPrimeInvite,
    isSiteUnverifiedOnly,
    isSiteUnanswered,
  };
}
