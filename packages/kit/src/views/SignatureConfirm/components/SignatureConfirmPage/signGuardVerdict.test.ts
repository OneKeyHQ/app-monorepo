import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  EHostSecurityLevel,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import {
  EParseTxComponentRole,
  EParseTxComponentType,
} from '@onekeyhq/shared/types/signatureConfirm';
import type { IDisplayComponentAddress } from '@onekeyhq/shared/types/signatureConfirm';
import type {
  ETransactionSecurityResultCode,
  ITransactionSecurityCheckResult,
} from '@onekeyhq/shared/types/transactionSecurity';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import { buildSecurityCheckModel } from '../SecurityCheckCard/securityCheckModel';

import { getSignGuardVerdict } from './signGuardVerdict';

import type { IntlShape } from 'react-intl';

// The real check model under it, so a change in what it reports shows here.
const intl = {
  formatMessage: ({ id }: { id?: string }, values?: { host?: string }) =>
    values?.host ? `${values.host} ${id}` : (id ?? ''),
} as Pick<IntlShape, 'formatMessage'>;

const ORIGIN = 'https://app.example.com';
const HOST = 'app.example.com';
const SITE_DETAIL = 'Do your own research before approving any requests.';
// The server's own sentence for every Permit and order, as it words it in English.
const GENERAL_ALERT =
  'Malicious signatures can lead to asset loss. Make sure the dApp is trustworthy to prevent losing your assets.';
const SCAM = '0x0000a1b2c3d4e5f60718293a4b5c6d7e8f90b395';

type IMessageParams = {
  primaryType?: string;
  type?: EMessageTypesEth;
  level?: EHostSecurityLevel;
  origin?: string;
  alerts?: string[];
  components?: IDisplayComponentAddress[];
  isConfirmationRequired?: boolean;
  isMessageParseFallback?: boolean;
  isPlainText?: boolean;
  isSiteCheckFailed?: boolean;
  isRevoke?: boolean;
  alertTitle?: string;
  prime?: ITransactionSecurityCheckResult;
};

function address(fields: Partial<IDisplayComponentAddress> = {}) {
  return {
    type: EParseTxComponentType.Address,
    label: 'To',
    address: SCAM,
    tags: [],
    ...fields,
  } as IDisplayComponentAddress;
}

const RED_TAG = { value: 'Scam address', displayType: 'critical' as const };
const AMBER_TAG = {
  value: 'Suspicious contract',
  displayType: 'warning' as const,
  isRiskReason: true,
};

function readMessage({
  primaryType,
  type = EMessageTypesEth.TYPED_DATA_V4,
  level,
  origin = ORIGIN,
  alerts = [],
  components = [],
  isConfirmationRequired,
  isMessageParseFallback,
  isPlainText,
  isSiteCheckFailed,
  isRevoke,
  alertTitle,
  prime,
}: IMessageParams) {
  const unsignedMessage = {
    type,
    message: stableStringify({
      primaryType: primaryType ?? 'Login',
      // A revoke sets the allowance to zero in what is signed, a field its EIP-2612 schema declares.
      ...(isRevoke
        ? {
            types: {
              Permit: [
                { name: 'owner', type: 'address' },
                { name: 'spender', type: 'address' },
                { name: 'value', type: 'uint256' },
                { name: 'nonce', type: 'uint256' },
                { name: 'deadline', type: 'uint256' },
              ],
            },
            message: { value: '0' },
          }
        : {}),
    }),
  } as IUnsignedMessage;
  const isAuthorization = primaryType === 'Permit' || primaryType === 'Order';
  const model = buildSecurityCheckModel({
    kind: 'message',
    requestKey: 'request',
    origin,
    urlSecurityInfo: level ? ({ level } as IHostSecurity) : undefined,
    messageDisplay: { title: '', components, alerts },
    unsignedMessage,
    // As useRiskDetection has it.
    isRiskSignMethod:
      type === EMessageTypesEth.ETH_SIGN ||
      (isAuthorization &&
        Boolean(level) &&
        level !== EHostSecurityLevel.Security),
    isConfirmationRequired,
    isMessageParseFallback,
    isRevoke,
    transactionSecurityInfo: prime,
    isPrimeUser: Boolean(prime),
    intl,
  });
  return getSignGuardVerdict({
    model,
    host: origin ? HOST : '',
    siteDetail: SITE_DETAIL,
    isSiteCheckFailed,
    components,
    alerts,
    unsignedMessage,
    isPlainText,
    accountAddress: '0xme',
    alertTitle,
    intl,
  });
}

function readTransaction({
  level = EHostSecurityLevel.Security,
  tx = {},
  components = [],
  alerts = [],
}: {
  level?: EHostSecurityLevel;
  tx?: Partial<IDecodedTx>;
  components?: IDisplayComponentAddress[];
  alerts?: string[];
}) {
  const decodedTx = {
    isLocalParsed: false,
    isConfirmationRequired: false,
    txDisplay: { title: 'Send', components, alerts },
    ...tx,
  } as unknown as IDecodedTx;
  const model = buildSecurityCheckModel({
    kind: 'transaction',
    requestKey: 'request',
    origin: ORIGIN,
    urlSecurityInfo: { level } as IHostSecurity,
    decodedTxs: [decodedTx],
    isPrimeUser: false,
    checksRequestRisks: true,
    intl,
  });
  return getSignGuardVerdict({
    model,
    host: HOST,
    siteDetail: SITE_DETAIL,
    components,
    alerts,
    intl,
  });
}

const UNVERIFIED = `${HOST} ${ETranslations.sign_guard_site_not_verified__title}`;

describe('getSignGuardVerdict · the site', () => {
  it.each(['Permit', 'Order', 'Login'])(
    'says nothing of a %s from a verified site, whatever the server says of all of them',
    (primaryType) => {
      expect(
        readMessage({
          primaryType,
          level: EHostSecurityLevel.Security,
          alerts: primaryType === 'Login' ? [] : [GENERAL_ALERT],
        }),
      ).toMatchObject({ lines: [], isTickNeeded: false });
    },
  );

  it.each(['Permit', 'Order'])(
    'names the site alone, with the server’s reason and a tick, for a %s from one that isn’t verified',
    (primaryType) => {
      expect(
        readMessage({
          primaryType,
          level: EHostSecurityLevel.Unknown,
          alerts: [GENERAL_ALERT],
          isConfirmationRequired: true,
        }),
      ).toMatchObject({
        lines: [
          {
            id: 'site-unknown',
            tone: 'neutral',
            title: UNVERIFIED,
            reason: SITE_DETAIL,
          },
        ],
        isTickNeeded: true,
      });
    },
  );

  it('says the check failed, and what to do, where it did', () => {
    expect(
      readMessage({
        primaryType: 'Permit',
        level: EHostSecurityLevel.Unknown,
        isSiteCheckFailed: true,
      }).lines,
    ).toEqual([
      {
        id: 'site-unknown',
        tone: 'neutral',
        title: UNVERIFIED,
        reason: ETranslations.sign_guard_site_check_failed__desc,
      },
    ]);
  });

  it('gives a login or a transaction from a site that isn’t verified one line, no reason and no tick', () => {
    const expected = {
      lines: [
        {
          id: 'site-unknown',
          tone: 'neutral',
          title: UNVERIFIED,
          reason: undefined,
        },
      ],
      isTickNeeded: false,
    };
    expect(readMessage({ level: EHostSecurityLevel.Unknown })).toMatchObject(
      expected,
    );
    expect(
      readMessage({
        level: EHostSecurityLevel.Unknown,
        isSiteCheckFailed: true,
      }),
    ).toMatchObject(expected);
    expect(
      readTransaction({ level: EHostSecurityLevel.Unknown }),
    ).toMatchObject(expected);
  });

  it('asks for no tick on a revoke from a site that isn’t verified', () => {
    expect(
      readMessage({
        primaryType: 'Permit',
        level: EHostSecurityLevel.Unknown,
        isRevoke: true,
      }),
    ).toMatchObject({
      lines: [{ id: 'site-unknown', reason: undefined }],
      isTickNeeded: false,
    });
  });

  it.each([
    [
      EHostSecurityLevel.Medium,
      'caution',
      ETranslations.dapp_connect_suspected_malicious_behavior,
    ],
    [
      EHostSecurityLevel.High,
      'critical',
      ETranslations.dapp_connect_malicious_site_warning,
    ],
  ])(
    'titles a %s site in the app’s own words over the server’s reason',
    (level, tone, title) => {
      for (const primaryType of ['Permit', 'Order', 'Login']) {
        expect(
          readMessage({
            primaryType,
            level,
            alerts: primaryType === 'Login' ? [] : [GENERAL_ALERT],
          }),
        ).toMatchObject({
          lines: [{ tone, title, reason: SITE_DETAIL }],
          isTickNeeded: true,
        });
      }
    },
  );

  it.each(['Permit', 'Order'])(
    'still says what else the server says of a %s from a site that isn’t verified',
    (primaryType) => {
      const specific = 'This signature lets the spender move all of your USDC';
      expect(
        readMessage({
          primaryType,
          level: EHostSecurityLevel.Unknown,
          alerts: [GENERAL_ALERT, specific],
          isConfirmationRequired: true,
        }).lines.map(({ tone, title }) => `${tone}: ${title}`),
      ).toEqual([`caution: ${specific}`, `neutral: ${UNVERIFIED}`]);
    },
  );

  it('knows the server’s sentence in the app’s own words, as it comes in every language but English', () => {
    expect(
      readMessage({
        primaryType: 'Order',
        level: EHostSecurityLevel.Unknown,
        alerts: [ETranslations.dapp_connect_permit_sign_alert],
        isConfirmationRequired: true,
      }).lines.map(({ id }) => id),
    ).toEqual(['site-unknown']);
  });

  it('keeps what the server says of an order that pays out to another address', () => {
    const receiver = (to: string) =>
      address({
        address: to,
        role: EParseTxComponentRole.SwapReceiver,
      });
    const order = {
      primaryType: 'Order',
      level: EHostSecurityLevel.Unknown,
      isConfirmationRequired: true,
    };
    expect(
      readMessage({ ...order, components: [receiver('0xsomeone')] }).lines.map(
        ({ id }) => id,
      ),
    ).toEqual(['message-confirmation-required', 'site-unknown']);
    expect(
      readMessage({ ...order, components: [receiver('0xME')] }).lines.map(
        ({ id }) => id,
      ),
    ).toEqual(['site-unknown']);
  });

  it('names what the request is when there is no site to name', () => {
    expect(
      readMessage({ primaryType: 'Permit', origin: '' }).lines.map(
        ({ id }) => id,
      ),
    ).toEqual(['message-permit']);
  });
});

describe('getSignGuardVerdict · a flagged address', () => {
  it.each([EHostSecurityLevel.Security, EHostSecurityLevel.Unknown])(
    'treats a red tag as malicious on any request, the site %s',
    (level) => {
      const red = [address({ tags: [RED_TAG] })];
      for (const verdict of [
        readMessage({ primaryType: 'Permit', level, components: red }),
        readMessage({ level, components: red }),
        readTransaction({ level, components: red }),
      ]) {
        expect(verdict.isTickNeeded).toBe(true);
        expect(verdict.hasFlaggedRow).toBe(true);
        expect(verdict.lines[0]).toMatchObject({
          tone: 'critical',
          title: 'Scam address · 0x0000...b395',
        });
      }
    },
  );

  it('names it in the server’s own sentence, once', () => {
    const alert = '0x0000...b395 is identified as a scam address.';
    const verdict = readMessage({
      level: EHostSecurityLevel.Unknown,
      components: [address({ tags: [RED_TAG] })],
      alerts: [alert, 'Unusual request'],
      isConfirmationRequired: true,
    });
    expect(verdict.lines.map(({ title }) => title)).toEqual([
      '0x0000...b395 is identified as a scam address',
      'Unusual request',
      UNVERIFIED,
    ]);
  });

  const EOA_TAG = { value: 'EOA', displayType: 'critical' as const };
  const EOA_ALERT = 'The spender is an EOA and may be a scam address';
  const readLines = (
    components: IDisplayComponentAddress[],
    alerts: string[],
  ) =>
    readTransaction({
      level: EHostSecurityLevel.Unknown,
      components,
      alerts,
    }).lines.map(({ tone, title }) => `${tone}: ${title}`);

  it('names it in the server’s sentence that uses its tag’s words, once, in red', () => {
    expect(readLines([address({ tags: [EOA_TAG] })], [EOA_ALERT])).toEqual([
      `critical: ${EOA_ALERT}`,
      `neutral: ${UNVERIFIED}`,
    ]);
  });

  it('keeps its own line where the sentence could be about another address, or has its tag only inside a word', () => {
    const other = '0x1111a1b2c3d4e5f60718293a4b5c6d7e8f902222';
    expect(
      readLines(
        [
          address({ tags: [EOA_TAG] }),
          address({ address: other, tags: [EOA_TAG] }),
        ],
        [EOA_ALERT],
      ),
    ).toEqual([
      'critical: EOA · 0x0000...b395',
      'critical: EOA · 0x1111...2222',
      `caution: ${EOA_ALERT}`,
      `neutral: ${UNVERIFIED}`,
    ]);
    const drainTag = { value: 'Drain', displayType: 'critical' as const };
    expect(
      readLines(
        [address({ tags: [drainTag] })],
        ['Draining a pool is unusual'],
      ),
    ).toEqual([
      'critical: Drain · 0x0000...b395',
      'caution: Draining a pool is unusual',
      `neutral: ${UNVERIFIED}`,
    ]);
  });

  it('asks for the tick again when another address is flagged', () => {
    const keyOf = (value: string) =>
      readTransaction({
        components: [address({ address: value, tags: [RED_TAG] })],
      }).key;
    expect(keyOf(SCAM)).toBe(keyOf(SCAM));
    expect(keyOf(SCAM)).not.toBe(keyOf('0xother'));
  });

  it('leaves an amber tag to its row, and has it name the server’s call for a review', () => {
    const amber = [address({ tags: [AMBER_TAG] })];
    expect(readTransaction({ components: amber })).toMatchObject({
      lines: [],
      isTickNeeded: false,
      hasFlaggedRow: false,
    });
    expect(
      readTransaction({
        components: amber,
        tx: { isConfirmationRequired: true },
      }),
    ).toMatchObject({
      lines: [
        {
          tone: 'caution',
          title: 'Suspicious contract · 0x0000...b395',
        },
      ],
      isTickNeeded: true,
    });
  });
});

describe('getSignGuardVerdict · the request', () => {
  it('names the review where a tick is asked for and nothing else is said', () => {
    expect(
      getSignGuardVerdict({
        model: {
          findings: [],
          confirmation: 'risk',
          acknowledgementKey: 'request',
        },
        host: HOST,
        intl,
      }),
    ).toMatchObject({
      lines: [
        {
          id: 'review',
          tone: 'caution',
          title:
            ETranslations.dapp_connect_security_checks_risk_review_required__title,
        },
      ],
      isTickNeeded: true,
    });
  });

  it('says the server wants a review only where nothing else is said', () => {
    expect(
      readMessage({
        level: EHostSecurityLevel.Security,
        isConfirmationRequired: true,
      }),
    ).toMatchObject({
      lines: [
        {
          tone: 'caution',
          title:
            ETranslations.dapp_connect_security_checks_risk_review_required__title,
          reason:
            ETranslations.dapp_connect_security_checks_signature_review_required__desc,
        },
      ],
      isTickNeeded: true,
    });
    expect(
      readMessage({
        level: EHostSecurityLevel.Security,
        isConfirmationRequired: true,
        alerts: ['Unusual request'],
      }).lines.map(({ title }) => title),
    ).toEqual(['Unusual request']);
  });

  it('treats a blind signature as malicious', () => {
    expect(
      readMessage({
        type: EMessageTypesEth.ETH_SIGN,
        level: EHostSecurityLevel.Security,
      }),
    ).toMatchObject({
      lines: [
        {
          tone: 'critical',
          title:
            ETranslations.dapp_connect_security_checks_risky_signature_method__title,
          reason: ETranslations.dapp_connect_risk_sign,
        },
      ],
      isTickNeeded: true,
    });
  });

  it('asks to read what couldn’t be read, without a tick', () => {
    expect(
      readMessage({
        level: EHostSecurityLevel.Security,
        isMessageParseFallback: true,
      }),
    ).toMatchObject({
      lines: [
        {
          tone: 'neutral',
          title:
            ETranslations.dapp_connect_security_checks_review_raw_message_data__title,
          reason:
            ETranslations.dapp_connect_security_checks_review_raw_message_data__desc,
        },
      ],
      isTickNeeded: false,
    });
    expect(
      readTransaction({ tx: { isLocalParsed: true } as Partial<IDecodedTx> }),
    ).toMatchObject({
      lines: [
        {
          tone: 'neutral',
          title: ETranslations.dapp_connect_transaction_analysis_limited__title,
        },
      ],
      isTickNeeded: false,
    });
  });

  it('says nothing of words the page shows as they are, or of a blind signature twice', () => {
    expect(
      readMessage({
        level: EHostSecurityLevel.Security,
        isMessageParseFallback: true,
        isPlainText: true,
      }),
    ).toMatchObject({ lines: [], isTickNeeded: false });
    expect(
      readMessage({
        type: EMessageTypesEth.ETH_SIGN,
        level: EHostSecurityLevel.Security,
        isMessageParseFallback: true,
      }).lines.map(({ id }) => id),
    ).toEqual(['message-risk-sign-method']);
  });

  it('names a long alert by what the request is, where the request says', () => {
    const alert =
      'High-risk operation: This transaction contains delegatecall, which could allow external code to control your wallet';
    const request = {
      level: EHostSecurityLevel.Security,
      isConfirmationRequired: true,
      alertTitle: 'Risky operation',
    };
    expect(readMessage({ ...request, alerts: [alert] }).lines[0]).toMatchObject(
      { title: 'Risky operation', reason: alert },
    );
    expect(
      readMessage({ ...request, alerts: ['Unusual call'] }).lines[0],
    ).toMatchObject({ title: 'Unusual call' });
  });

  it('warns of a multisig submission that runs another contract’s code, as its signature is warned of', () => {
    const submit = (operation: 0 | 1) =>
      readTransaction({
        tx: {
          networkId: 'evm--42161',
          encodedTx: {
            to: '0x3e5c63644e683549055b9be8653de26e0b4cd36e',
            data: `0x6a761202${'0'.repeat(24)}f501eecfc96aa9f9393bbedf4f324bf33d4abafa${'0'.repeat(191)}${operation}`,
          },
        } as Partial<IDecodedTx>,
      });
    expect(submit(1)).toMatchObject({
      lines: [
        {
          id: 'safe-delegate-call',
          tone: 'caution',
          title: ETranslations.sign_guard_risky_operation__title,
          reason: expect.any(String),
        },
      ],
      isTickNeeded: true,
    });
    expect(submit(0)).toMatchObject({ lines: [], isTickNeeded: false });
  });

  it('lists several findings worst first, the worst alone with its reason, under one tick', () => {
    const verdict = readMessage({
      level: EHostSecurityLevel.Medium,
      components: [address({ tags: [RED_TAG] })],
      isMessageParseFallback: true,
    });
    expect(verdict.lines.map(({ tone }) => tone)).toEqual([
      'critical',
      'caution',
      'neutral',
    ]);
    expect(verdict.lines.map(({ reason }) => Boolean(reason))).toEqual([
      false,
      false,
      false,
    ]);
    expect(
      readMessage({
        type: EMessageTypesEth.ETH_SIGN,
        level: EHostSecurityLevel.Medium,
      }).lines.map(({ reason }) => Boolean(reason)),
    ).toEqual([true, false]);
  });

  it('says beside what Prime found that another transaction went unscanned, as today’s card does', () => {
    const scan = (level: EHostSecurityLevel) =>
      readMessage({
        level: EHostSecurityLevel.Security,
        prime: {
          level,
          detail: {
            code: 'result' as ETransactionSecurityResultCode,
            title: 'What it found',
            content: 'Why it matters',
            features: [],
          },
          coverage: { hasUncoveredRequests: true, hasFailedRequests: false },
        },
      }).lines.map(({ id, tone }) => ({ id, tone }));
    expect(scan(EHostSecurityLevel.Medium)).toEqual([
      expect.objectContaining({ tone: 'caution' }),
      { id: 'tx-security-partial-coverage', tone: 'neutral' },
    ]);
    // Nothing found in what was scanned: the scan as a whole is unknown, and the line would add nothing.
    expect(
      scan(EHostSecurityLevel.Unknown).some(
        ({ id }) => id === 'tx-security-partial-coverage',
      ),
    ).toBe(false);
  });

  it.each([
    [EHostSecurityLevel.High, 'critical', true],
    [EHostSecurityLevel.Medium, 'caution', true],
    [EHostSecurityLevel.Unknown, 'neutral', false],
  ])(
    'takes a %s result of Prime’s scan as any other finding',
    (level, tone, isTickNeeded) => {
      expect(
        readMessage({
          level: EHostSecurityLevel.Security,
          prime: {
            level,
            detail: {
              code: 'result' as ETransactionSecurityResultCode,
              title: 'What it found',
              content: 'Why it matters',
              features: [],
            },
          },
        }),
      ).toMatchObject({
        lines: [{ tone, title: 'What it found', reason: 'Why it matters' }],
        isTickNeeded,
      });
    },
  );
});
