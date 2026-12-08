import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  isPrimaryTypeOrderSign,
  isPrimaryTypePermitSign,
} from '@onekeyhq/shared/src/signMessage';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  EParseTxComponentRole,
  EParseTxComponentType,
} from '@onekeyhq/shared/types/signatureConfirm';
import type { IDisplayComponent } from '@onekeyhq/shared/types/signatureConfirm';

import {
  normalizeAlertText,
  normalizeSecurityFindingTitle,
} from '../SecurityCheckCard/utils';

import type {
  ISecurityCheckFinding,
  ISecurityCheckViewModel,
} from '../SecurityCheckCard/securityCheckModel';
import type { IntlShape } from 'react-intl';

export type ISignGuardTone = 'neutral' | 'caution' | 'critical';

export type ISignGuardLine = {
  id: string;
  tone: ISignGuardTone;
  title: string;
  reason?: string;
};

export type ISignGuardVerdict = {
  // What SignGuard has to say, worst first; nothing when it found nothing.
  lines: ISignGuardLine[];
  // Going ahead takes the tick.
  isTickNeeded: boolean;
  // One of the page's own rows is flagged red, and the lines say so.
  hasFlaggedRow: boolean;
  // What the tick accepts: anything else found asks for it again.
  key: string;
};

type ISignGuardVerdictParams = {
  model: Pick<
    ISecurityCheckViewModel,
    'findings' | 'confirmation' | 'acknowledgementKey' | 'status'
  >;
  // The site as the header names it.
  host: string;
  // The server's sentence about the site.
  siteDetail?: string;
  isSiteCheckFailed?: boolean;
  // What the server read: the addresses and their tags, and its own sentences.
  components?: IDisplayComponent[];
  alerts?: string[];
  unsignedMessage?: IUnsignedMessage;
  // The message is words the page shows as they are: the server has nothing to say of those, and nothing was missed.
  isPlainText?: boolean;
  // The account signing, to tell an order that pays out to it from one that pays someone else.
  accountAddress?: string;
  // What to call a long alert, when the request itself says what it is (T5.12).
  alertTitle?: string;
  intl: Pick<IntlShape, 'formatMessage'>;
};

const TONE_WEIGHT: Record<ISignGuardTone, number> = {
  neutral: 0,
  caution: 1,
  critical: 2,
};

const STATUS_TONE: Record<
  Exclude<ISecurityCheckFinding['status'], 'info'>,
  ISignGuardTone
> = {
  critical: 'critical',
  warning: 'caution',
  unknown: 'neutral',
};

// What the request is rather than what was found in it. A site with a line of its own already says what they warn of.
const REQUEST_KIND_IDS = new Set([
  'message-permit',
  'message-order',
  'message-typed-data',
]);
// The server's call for a review follows from a finding, so it only speaks where nothing else does.
const REVIEW_IDS = new Set([
  'tx-confirmation-required',
  'message-confirmation-required',
]);
// Part of a batch left unscanned: "Unverified" on its own would say nothing.
const PARTIAL_SCAN_ID = 'tx-security-partial-coverage';
const UNREADABLE_MESSAGE_ID = 'message-parse-fallback';
const BLIND_SIGN_ID = 'message-risk-sign-method';
const ALERT_ID_PREFIX = 'parser-alert-';
// A longer alert takes the request's own name for a title, where there is one.
const ALERT_TITLE_MAX = 32;
// What the server says of every Permit and order. In every other language its sentence is the app's own
// (dapp_connect_permit_sign_alert); in English it words it its own way.
const GENERAL_ALERT_EN =
  'Malicious signatures can lead to asset loss. Make sure the dApp is trustworthy to prevent losing your assets.';
// An alert as its finding words it, its last stop dropped, to tell it by its words.
const toAlertKey = (text: string) =>
  normalizeAlertText(normalizeSecurityFindingTitle(text));

// The server shortens an address in its sentences: "0x0000...b395 is identified as a scam address."
const SHORTENED_ADDRESS = /([0-9a-z]{4,})(?:\.{2,}|…)([0-9a-z]{3,})/g;

function namesAddress(sentence: string, address: string) {
  const text = sentence.toLowerCase();
  const whole = address.toLowerCase();
  return (
    text.includes(whole) ||
    Array.from(text.matchAll(SHORTENED_ADDRESS)).some(
      ([, head, tail]) => whole.startsWith(head) && whole.endsWith(tail),
    )
  );
}

const isWordPart = (char: string | undefined) =>
  char !== undefined && /[a-z0-9]/.test(char);

// As whole words where they are spelled in letters, so a tag is never found inside another word.
function usesWords(sentence: string, words: string) {
  const text = sentence.toLowerCase();
  const word = words.toLowerCase();
  for (
    let at = text.indexOf(word);
    at !== -1;
    at = text.indexOf(word, at + 1)
  ) {
    if (!isWordPart(text[at - 1]) && !isWordPart(text[at + word.length])) {
      return true;
    }
  }
  return false;
}

// An address the server flags: red, or the one it names as why the request needs a look.
type IFlagged = { address: string; words: string; isRed: boolean };

function getFlagged(components: IDisplayComponent[]) {
  const flagged: IFlagged[] = [];
  for (const component of components) {
    if (component.type === EParseTxComponentType.Address) {
      const { address } = component;
      const tags = (component.tags ?? []).filter((tag) => tag.value);
      const redTag = tags.find((tag) => tag.displayType === 'critical');
      const tag = redTag ?? tags.find(({ isRiskReason }) => isRiskReason);
      if (tag && !flagged.some((item) => item.address === address)) {
        flagged.push({ address, words: tag.value, isRed: Boolean(redTag) });
      }
    }
  }
  return flagged;
}

// The flagged address a sentence of the server's is about: one it names, or else the only one whose tag's words it uses,
// as "The spender is an EOA and may be a scam address" is about the address tagged EOA.
function getAddressAbout(sentence: string, flagged: IFlagged[]) {
  const named = flagged.find(({ address }) => namesAddress(sentence, address));
  if (named) {
    return named.address;
  }
  const tagged = flagged.filter(({ words }) => usesWords(sentence, words));
  return tagged.length === 1 ? tagged[0].address : undefined;
}

type IFlag = { address: string; title: string };

// Each flagged address is named in the server's own sentence about it, or in its tag's words.
function getFlags(flagged: IFlagged[], alerts: string[]) {
  const toFlag = ({ address, words }: IFlagged): IFlag => {
    const alert = alerts.find(
      (item) => getAddressAbout(item, flagged) === address,
    );
    return {
      address,
      title: alert
        ? normalizeSecurityFindingTitle(alert)
        : `${words} · ${accountUtils.shortenAddress({
            address,
            leadingLength: 6,
            trailingLength: 4,
          })}`,
    };
  };
  return {
    red: flagged.filter(({ isRed }) => isRed).map(toFlag),
    amber: flagged.filter(({ isRed }) => !isRed).map(toFlag),
  };
}

function getSiteLine({
  finding,
  host,
  siteDetail,
  isSiteCheckFailed,
  isTickNeeded,
  intl,
}: Pick<
  ISignGuardVerdictParams,
  'host' | 'siteDetail' | 'isSiteCheckFailed' | 'intl'
> & {
  finding: ISecurityCheckFinding;
  isTickNeeded: boolean;
}): ISignGuardLine {
  const { id } = finding;
  if (finding.status === 'critical' || finding.status === 'warning') {
    // Titled by the app, by the level, so it reads as every other title does; the reason is the server's.
    return {
      id,
      tone: STATUS_TONE[finding.status],
      title: intl.formatMessage({
        id:
          finding.status === 'critical'
            ? ETranslations.dapp_connect_malicious_site_warning
            : ETranslations.dapp_connect_suspected_malicious_behavior,
      }),
      reason: siteDetail,
    };
  }
  let reason: string | undefined;
  if (isTickNeeded) {
    reason = isSiteCheckFailed
      ? intl.formatMessage({
          id: ETranslations.sign_guard_site_check_failed__desc,
        })
      : siteDetail;
  }
  return {
    id,
    tone: 'neutral',
    title: host
      ? intl.formatMessage(
          { id: ETranslations.sign_guard_site_not_verified__title },
          { host },
        )
      : intl.formatMessage({
          id: ETranslations.sign_guard_unverified_site__title,
        }),
    reason,
  };
}

// What the page says about a request once its check has ended: a line for each thing found and whether going ahead takes
// the tick. The tick is asked for as today, and also by an address the server flags red.
export function getSignGuardVerdict({
  model,
  host,
  siteDetail,
  isSiteCheckFailed,
  components = [],
  alerts = [],
  unsignedMessage,
  isPlainText,
  accountAddress,
  alertTitle,
  intl,
}: ISignGuardVerdictParams): ISignGuardVerdict {
  const flagged = getFlagged(components);
  const { red, amber } = getFlags(flagged, alerts);
  const isTickNeeded = model.confirmation === 'risk' || red.length > 0;
  const siteFinding = model.findings.find(
    ({ category }) => category === 'site',
  );
  // What the server says of a Permit or an order from a site that isn't verified, it says of all of them, and the site's
  // own line already does. One that pays out to another address keeps it: that is the shape of an order phishing.
  const isAuthorization = Boolean(
    unsignedMessage &&
    (isPrimaryTypePermitSign({ unsignedMessage }) ||
      isPrimaryTypeOrderSign({ unsignedMessage })),
  );
  const isPaidToOther = components.some(
    (component) =>
      component.type === EParseTxComponentType.Address &&
      component.role === EParseTxComponentRole.SwapReceiver &&
      Boolean(accountAddress) &&
      component.address.toLowerCase() !== accountAddress?.toLowerCase(),
  );
  const isGeneral = Boolean(siteFinding) && isAuthorization && !isPaidToOther;
  // Only that sentence goes, known by its words: anything else the server says of the request is still said.
  const generalAlerts = isGeneral
    ? [
        intl.formatMessage({
          id: ETranslations.dapp_connect_permit_sign_alert,
        }),
        GENERAL_ALERT_EN,
      ].map(toAlertKey)
    : [];
  // A blind signature's own line already says nobody can read it.
  const isReadable =
    isPlainText || model.findings.some(({ id }) => id === BLIND_SIGN_ID);

  const lines: ISignGuardLine[] = [];
  if (siteFinding) {
    lines.push(
      getSiteLine({
        finding: siteFinding,
        host,
        siteDetail,
        isSiteCheckFailed,
        isTickNeeded,
        intl,
      }),
    );
  }
  for (const { address, title } of red) {
    lines.push({ id: `address-${address}`, tone: 'critical', title });
  }
  let review: ISecurityCheckFinding | undefined;
  for (const finding of model.findings) {
    const { id, status, title, description, category } = finding;
    const isAlert = id.startsWith(ALERT_ID_PREFIX);
    const sentence = [title, description].filter(Boolean).join(' ');
    if (
      category === 'site' ||
      status === 'info' ||
      // A transaction left out of Prime's scan is said beside what the scan found in the others, as today's card says it;
      // with nothing found anywhere, the scan as a whole is unknown and the line adds nothing.
      (id === PARTIAL_SCAN_ID && model.status === 'unknown') ||
      (id === UNREADABLE_MESSAGE_ID && isReadable)
    ) {
      // The site has its line, and the others say nothing on their own.
    } else if (REVIEW_IDS.has(id)) {
      review = isGeneral ? undefined : finding;
    } else if (
      (REQUEST_KIND_IDS.has(id) && siteFinding) ||
      (isAlert &&
        (generalAlerts.includes(toAlertKey(sentence)) ||
          red.some(
            ({ address }) => getAddressAbout(sentence, flagged) === address,
          )))
    ) {
      // Said already, by the site's line or by the address's.
    } else if (isAlert && alertTitle && title.length > ALERT_TITLE_MAX) {
      lines.push({
        id,
        tone: STATUS_TONE[status],
        title: alertTitle,
        reason: sentence,
      });
    } else {
      lines.push({
        id,
        tone: STATUS_TONE[status],
        title,
        reason: description,
      });
    }
  }
  const isSaid = lines.some(
    ({ id, tone }) => tone !== 'neutral' && id !== siteFinding?.id,
  );
  if (review && !isSaid) {
    lines.push(
      amber.length
        ? { id: review.id, tone: 'caution', title: amber[0].title }
        : {
            id: review.id,
            tone: 'caution',
            title: review.title,
            reason: review.description,
          },
    );
  }
  // A tick never stands without what it accepts.
  if (isTickNeeded && !lines.length) {
    lines.push({
      id: 'review',
      tone: 'caution',
      title: intl.formatMessage({
        id: ETranslations.dapp_connect_security_checks_risk_review_required__title,
      }),
    });
  }
  return {
    // Worst first. The worst alone gives its reason, so nothing lighter outweighs it.
    lines: lines
      .toSorted((a, b) => TONE_WEIGHT[b.tone] - TONE_WEIGHT[a.tone])
      .map((line, index) =>
        index === 0
          ? line
          : { id: line.id, tone: line.tone, title: line.title },
      ),
    isTickNeeded,
    hasFlaggedRow: red.length > 0,
    key: stableStringify([model.acknowledgementKey, red]),
  };
}
