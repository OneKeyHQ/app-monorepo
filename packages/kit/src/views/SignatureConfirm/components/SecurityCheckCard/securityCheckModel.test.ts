import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  PRIMARY_TYPES_ORDER,
  PRIMARY_TYPES_PERMIT,
} from '@onekeyhq/shared/src/signMessage/constants';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import { createNetworkNotSupportedTransactionSecurityResult } from '@onekeyhq/shared/src/utils/transactionSecurityUtils';
import {
  EHostSecurityLevel,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import { EParseTxComponentType } from '@onekeyhq/shared/types/signatureConfirm';
import type { ISignatureConfirmDisplay } from '@onekeyhq/shared/types/signatureConfirm';
import {
  ETransactionSecurityResultCode,
  type ITransactionSecurityCheckResult,
} from '@onekeyhq/shared/types/transactionSecurity';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import {
  buildSecurityCheckModel,
  canRetryTransactionSecurityCheck,
  getCardSecurityFindings,
  getSecurityCheckCoverage,
  sortSecurityFindings,
} from './securityCheckModel';

import type {
  ISecurityCheckFinding,
  ISecurityCheckStatus,
} from './securityCheckModel';
import type { IntlShape } from 'react-intl';

const intl = {
  formatMessage: ({ id }: { id?: string }) => id ?? '',
} as Pick<IntlShape, 'formatMessage'>;

const verifiedSite = {
  level: EHostSecurityLevel.Security,
} as IHostSecurity;

const parsedMessage: ISignatureConfirmDisplay = {
  title: 'Signature request',
  components: [],
  alerts: [],
};

function buildTypedDataMessage(primaryType: string): IUnsignedMessage {
  return {
    type: EMessageTypesEth.TYPED_DATA_V4,
    message: stableStringify({ primaryType }),
  };
}

const permitMessage = buildTypedDataMessage('Permit');
const trustedAuthorizationPrimaryTypes = [
  ...PRIMARY_TYPES_PERMIT,
  ...PRIMARY_TYPES_ORDER,
];
const trustedGenericEnglishAlert =
  'Malicious signatures can lead to asset loss. Make sure the dApp is trustworthy to prevent losing your assets.';
const trustedGenericChineseAlert =
  '恶意签名可能导致资产损失。请确保当前 dApp 可信，否则可能导致资产损失。';
const trustedArbitraryParserAlert = 'The spender is known to be malicious.';
const trustedParserAlertSamples = [
  trustedGenericEnglishAlert,
  trustedGenericChineseAlert,
  trustedArbitraryParserAlert,
];

function buildTransactionSecurityResult(
  level: EHostSecurityLevel,
): ITransactionSecurityCheckResult {
  return {
    level,
    detail: {
      code: `result-${level}`,
      title: `Result ${level}`,
      features: [],
    },
  };
}

function buildDecodedTx(overrides: Partial<IDecodedTx> = {}): IDecodedTx {
  return {
    isLocalParsed: false,
    isConfirmationRequired: false,
    txDisplay: { title: 'Send', components: [], alerts: [] },
    ...overrides,
  } as unknown as IDecodedTx;
}

function buildAddressComponent({
  displayType = 'warning',
  address = '0xrisk',
  value = 'Risky address',
  tags,
}: {
  displayType?: 'warning' | 'critical';
  address?: string;
  value?: string;
  tags?: { value: string; displayType: 'warning' | 'critical' }[];
}) {
  return {
    type: EParseTxComponentType.Address as const,
    label: 'To',
    address,
    tags: tags ?? [{ value, displayType }],
  };
}

describe('securityCheckModel', () => {
  it.each([
    [
      'message',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: parsedMessage,
          isConfirmationRequired: true,
          transactionSecurityInfo: buildTransactionSecurityResult(
            EHostSecurityLevel.Security,
          ),
          intl,
        }),
      'message-confirmation-required',
    ],
    [
      'transaction',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [buildDecodedTx({ isConfirmationRequired: true })],
          transactionSecurityInfo: buildTransactionSecurityResult(
            EHostSecurityLevel.Security,
          ),
          intl,
        }),
      'tx-confirmation-required',
    ],
  ] as const)(
    'treats an explicit %s confirmation flag as risk even when Prime is Safe',
    (_kind, buildModel, findingId) => {
      const model = buildModel();
      expect(model.confirmation).toBe('risk');
      expect(model.status).toBe('warning');
      expect(model.findings).toContainEqual(
        expect.objectContaining({ id: findingId, status: 'warning' }),
      );
    },
  );

  it('uses a Prime risk result for both the card and confirmation gate', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: buildTransactionSecurityResult(
        EHostSecurityLevel.High,
      ),
      intl,
    });

    expect(model.status).toBe('critical');
    expect(model.confirmation).toBe('risk');
    expect(model.findings.map((finding) => finding.id)).toEqual([
      'tx-security-result-high',
    ]);
  });

  it('changes acknowledgement identity with the request or decision', () => {
    const buildModel = (requestKey: string, level: EHostSecurityLevel) =>
      buildSecurityCheckModel({
        kind: 'message',
        requestKey,
        origin: 'https://app.example.com',
        urlSecurityInfo: { ...verifiedSite, level },
        messageDisplay: parsedMessage,
        intl,
      });
    const warning = buildModel('request-1', EHostSecurityLevel.Medium);

    expect(
      buildModel('request-2', EHostSecurityLevel.Medium).acknowledgementKey,
    ).not.toBe(warning.acknowledgementKey);
    expect(
      buildModel('request-1', EHostSecurityLevel.High).acknowledgementKey,
    ).not.toBe(warning.acknowledgementKey);
  });

  it('keeps trusted-auth warning tag changes out of acknowledgement and invalidates on critical changes', () => {
    const buildModel = ({
      address = '0xrisk',
      tags,
      alerts = [],
    }: {
      address?: string;
      tags: { value: string; displayType: 'warning' | 'critical' }[];
      alerts?: string[];
    }) =>
      buildSecurityCheckModel({
        kind: 'message',
        requestKey: 'same-request',
        origin: 'https://app.example.com',
        urlSecurityInfo: verifiedSite,
        messageDisplay: {
          ...parsedMessage,
          alerts,
          components: [buildAddressComponent({ address, tags })],
        },
        unsignedMessage: permitMessage,
        isPrimeUser: false,
        transactionSecurityInfo: buildTransactionSecurityResult(
          EHostSecurityLevel.Security,
        ),
        intl,
      });

    const warning = buildModel({
      tags: [{ value: 'First transfer', displayType: 'warning' }],
      alerts: [trustedGenericEnglishAlert],
    });
    const warningMoved = buildModel({
      address: '0xother',
      tags: [{ value: 'Contract recipient', displayType: 'warning' }],
      alerts: [trustedGenericChineseAlert],
    });
    const critical = buildModel({
      tags: [{ value: 'Malicious address', displayType: 'critical' }],
    });
    const criticalMoved = buildModel({
      address: '0xother',
      tags: [{ value: 'Malicious address', displayType: 'critical' }],
    });
    const mixed = buildModel({
      tags: [
        { value: 'First transfer', displayType: 'warning' },
        { value: 'Malicious address', displayType: 'critical' },
      ],
      alerts: [trustedGenericEnglishAlert],
    });
    const mixedWarningChanged = buildModel({
      tags: [
        { value: 'Contract recipient', displayType: 'warning' },
        { value: 'Malicious address', displayType: 'critical' },
      ],
      alerts: [trustedArbitraryParserAlert],
    });

    expect(warning).toMatchObject({
      confirmation: 'none',
      status: 'success',
      findings: [],
    });
    expect(warningMoved.acknowledgementKey).toBe(warning.acknowledgementKey);
    expect(critical).toMatchObject({
      confirmation: 'risk',
      status: undefined,
      findings: [],
    });
    expect(critical.acknowledgementKey).not.toBe(warning.acknowledgementKey);
    expect(criticalMoved.acknowledgementKey).not.toBe(
      critical.acknowledgementKey,
    );
    expect(mixed.acknowledgementKey).toBe(critical.acknowledgementKey);
    expect(mixedWarningChanged.acknowledgementKey).toBe(
      critical.acknowledgementKey,
    );
  });

  it('keeps Prime features off the card and behind the finding action', () => {
    const transactionSecurityInfo: ITransactionSecurityCheckResult = {
      level: EHostSecurityLevel.High,
      detail: {
        code: 'approval_drain',
        title: 'The spender can move your full USDC balance.',
        content: 'This approval stays valid until you revoke it.',
        features: [
          {
            level: EHostSecurityLevel.High,
            code: 'unlimited_approval',
            title: 'Unlimited USDC allowance',
            content: 'The spender can transfer the full balance.',
            address: '0x000000000022d473030f116ddee9f6b43ac78ba3',
          },
          {
            level: EHostSecurityLevel.Medium,
            code: 'new_spender',
            title: 'Spender not seen before',
          },
        ],
      },
    };
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        {
          isLocalParsed: false,
          txDisplay: { title: 'Approval', components: [], alerts: [] },
        } as unknown as IDecodedTx,
      ],
      transactionSecurityInfo,
      intl,
    });
    const card = getCardSecurityFindings(model.findings);

    expect(model.findings).toHaveLength(1);
    expect(model.findings[0]?.title).toBe(
      'The spender can move your full USDC balance',
    );
    expect(model.findings[0]?.description).toBe(
      'This approval stays valid until you revoke it.',
    );
    expect(model.findings[0]?.action).toEqual({
      type: 'transactionSecurity',
      result: transactionSecurityInfo,
    });
    expect(card.visibleFindings).toEqual(model.findings);
  });

  it('does not synthesize generic typed-data findings for a trusted site', () => {
    const models = ['Permit', 'Order', 'Login'].map((primaryType) =>
      buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: verifiedSite,
        messageDisplay:
          primaryType === 'Login'
            ? parsedMessage
            : {
                ...parsedMessage,
                alerts: [trustedGenericEnglishAlert],
              },
        unsignedMessage: buildTypedDataMessage(primaryType),
        isConfirmationRequired:
          primaryType === 'Permit' || primaryType === 'Order',
        transactionSecurityInfo: buildTransactionSecurityResult(
          EHostSecurityLevel.Security,
        ),
        intl,
      }),
    );

    models.forEach((model) => {
      expect(model.status).toBe('success');
      expect(model.confirmation).toBe('none');
      expect(model.findings).toEqual([]);
    });
  });

  it('treats resolved warning-only address tags as success and keeps critical tags from restoring success', () => {
    // Verified-site models use a free user so the rule is proven without Prime.
    const buildOrdinary = (
      kind: 'message' | 'transaction',
      displayType: 'warning' | 'critical',
      withOrigin: boolean,
    ) =>
      buildSecurityCheckModel({
        kind,
        ...(withOrigin
          ? {
              origin: 'https://app.example.com',
              urlSecurityInfo: verifiedSite,
              isPrimeUser: false,
              isTransactionSecurityApplicable: true,
            }
          : {}),
        ...(kind === 'message'
          ? {
              messageDisplay: {
                ...parsedMessage,
                components: [buildAddressComponent({ displayType })],
              },
            }
          : {
              decodedTxs: [
                buildDecodedTx({
                  txDisplay: {
                    title: 'Send',
                    components: [
                      buildAddressComponent({
                        displayType,
                        value: 'Initial transfer',
                      }),
                    ],
                    alerts: [],
                  },
                }),
              ],
            }),
        intl,
      });

    expect(buildOrdinary('transaction', 'warning', false)).toMatchObject({
      status: undefined,
      confirmation: 'none',
      findings: [],
    });
    for (const model of [
      buildOrdinary('message', 'warning', true),
      buildOrdinary('transaction', 'warning', true),
    ]) {
      expect(model).toMatchObject({
        status: 'success',
        confirmation: 'none',
        findings: [],
      });
    }
    for (const model of [
      buildOrdinary('transaction', 'critical', false),
      buildOrdinary('message', 'critical', true),
      buildOrdinary('transaction', 'critical', true),
    ]) {
      expect(model).toMatchObject({
        status: undefined,
        confirmation: 'none',
        findings: [],
      });
    }
  });

  it.each([
    [
      'completed Safe scan with warning tags',
      {
        tags: [
          { value: 'Contract recipient', displayType: 'warning' as const },
          { value: 'First transfer', displayType: 'warning' as const },
        ],
        transactionSecurityInfo: buildTransactionSecurityResult(
          EHostSecurityLevel.Security,
        ),
      },
      { status: 'success', confirmation: 'none' },
    ],
    [
      'completed Safe scan with a critical tag',
      {
        tags: [{ value: 'Risky address', displayType: 'critical' as const }],
        transactionSecurityInfo: buildTransactionSecurityResult(
          EHostSecurityLevel.Security,
        ),
      },
      { status: undefined, confirmation: 'none' },
    ],
    [
      'uncovered Security coverage with warning tags',
      {
        tags: [{ value: 'Risky address', displayType: 'warning' as const }],
        transactionSecurityInfo: {
          ...buildTransactionSecurityResult(EHostSecurityLevel.Security),
          coverage: { hasUncoveredRequests: true, hasFailedRequests: false },
        },
      },
      { status: 'unknown', confirmation: 'none' },
    ],
    [
      'failed Security coverage with warning tags',
      {
        tags: [{ value: 'Risky address', displayType: 'warning' as const }],
        transactionSecurityInfo: {
          ...buildTransactionSecurityResult(EHostSecurityLevel.Security),
          coverage: { hasUncoveredRequests: false, hasFailedRequests: true },
        },
      },
      { status: 'check_failed', confirmation: 'none' },
    ],
    [
      'pending scan with warning tags',
      {
        tags: [{ value: 'Risky address', displayType: 'warning' as const }],
        isTransactionSecurityPending: true,
      },
      { status: 'loading', confirmation: 'pending' },
    ],
  ])(
    '%s',
    (
      _title,
      input: {
        tags: { value: string; displayType: 'warning' | 'critical' }[];
        transactionSecurityInfo?: ITransactionSecurityCheckResult;
        isTransactionSecurityPending?: boolean;
      },
      expected,
    ) => {
      expect(
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [
            buildDecodedTx({
              txDisplay: {
                title: 'Approve',
                components: [
                  {
                    type: EParseTxComponentType.Address,
                    label: 'To',
                    address: '0xrisk',
                    tags: input.tags,
                  },
                ],
                alerts: [],
              },
            }),
          ],
          transactionSecurityInfo: input.transactionSecurityInfo,
          isTransactionSecurityPending: input.isTransactionSecurityPending,
          intl,
        }),
      ).toMatchObject(expected);
    },
  );

  it.each([
    ['Permit', 'message-permit'],
    ['Order', 'message-order'],
    ['OrderComponents', 'message-order'],
  ] as const)(
    'keeps the legacy message risk gate for an unknown-site %s with warning tags',
    (primaryType, findingId) => {
      const untrusted = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
        messageDisplay: {
          ...parsedMessage,
          components: [buildAddressComponent({ displayType: 'warning' })],
        },
        unsignedMessage: buildTypedDataMessage(primaryType),
        isRiskSignMethod: true,
        intl,
      });

      expect(untrusted.confirmation).toBe('risk');
      expect(untrusted.status).toBe('warning');
      expect(untrusted.findings).toContainEqual(
        expect.objectContaining({ id: findingId, status: 'warning' }),
      );
    },
  );

  it.each(['Permit', 'Order', 'OrderComponents'] as const)(
    'keeps trusted %s critical address tags as risk',
    (primaryType) => {
      expect(
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: {
            ...parsedMessage,
            components: [buildAddressComponent({ displayType: 'critical' })],
          },
          unsignedMessage: buildTypedDataMessage(primaryType),
          isPrimeUser: false,
          intl,
        }),
      ).toMatchObject({
        confirmation: 'risk',
        status: undefined,
        findings: [],
      });
    },
  );

  it('keeps an existing warning visible while Prime is still checking', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: {
        ...parsedMessage,
        alerts: ['Review this request'],
      },
      isTransactionSecurityPending: true,
      intl,
    });

    expect(model.status).toBe('warning');
    expect(model.confirmation).toBe('pending');
    expect(model.isPending).toBe(true);
    expect(model.findings).toHaveLength(1);
    expect(model.findings[0].id).toContain('parser-alert');
  });

  it('keeps a visible loading state before the first finding arrives', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isTransactionSecurityPending: true,
      intl,
    });

    expect(model.status).toBe('loading');
    expect(model.confirmation).toBe('pending');
    expect(model.isPending).toBe(true);
    expect(model.findings).toEqual([]);
  });

  it('blocks confirmation while the site or parser check is pending', () => {
    const sitePending = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      messageDisplay: parsedMessage,
      intl,
    });
    const parserPending = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      isParserPending: true,
      intl,
    });

    expect(sitePending).toMatchObject({
      status: 'loading',
      confirmation: 'pending',
      isPending: true,
    });
    expect(parserPending).toMatchObject({
      status: 'loading',
      confirmation: 'pending',
      isPending: true,
    });
    expect(
      parserPending.coverage.find((item) => item.source === 'parser')?.state,
    ).toBe('pending');
  });

  it('does not require acknowledgement when message or transaction parsing falls back', () => {
    const messageFallback = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isMessageParseFallback: true,
      intl,
    });
    const transactionFallback = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        {
          isLocalParsed: true,
          txDisplay: { title: 'Transaction', components: [], alerts: [] },
        } as unknown as IDecodedTx,
      ],
      intl,
    });
    const serverAnalyzedLocalTransaction = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        {
          isLocalParsed: true,
          hasServerSecurityAnalysis: true,
          txDisplay: { title: 'Transaction', components: [], alerts: [] },
        } as unknown as IDecodedTx,
      ],
      intl,
    });

    expect(messageFallback).toMatchObject({
      status: 'limited',
      confirmation: 'none',
    });
    expect(transactionFallback).toMatchObject({
      status: 'limited',
      confirmation: 'none',
    });
    expect(messageFallback.findings).toContainEqual(
      expect.objectContaining({
        id: 'message-parse-fallback',
        status: 'unknown',
      }),
    );
    expect(transactionFallback.findings).toContainEqual(
      expect.objectContaining({
        id: 'tx-parse-fallback',
        status: 'unknown',
      }),
    );
    expect(
      messageFallback.coverage.find((item) => item.source === 'parser')?.state,
    ).toBe('unknown');
    expect(
      transactionFallback.coverage.find((item) => item.source === 'parser')
        ?.state,
    ).toBe('unknown');
    expect(
      getCardSecurityFindings(messageFallback.findings).visibleFindings[0]?.id,
    ).toBe('message-parse-fallback');
    expect(serverAnalyzedLocalTransaction).toMatchObject({
      status: 'success',
      confirmation: 'none',
    });
    expect(
      serverAnalyzedLocalTransaction.coverage.find(
        (item) => item.source === 'parser',
      )?.state,
    ).toBe('completed');
    expect(
      serverAnalyzedLocalTransaction.findings.some(
        (finding) => finding.id === 'tx-parse-fallback',
      ),
    ).toBe(false);
  });

  it.each([
    [
      'transaction fallback plus site Medium',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: {
            ...verifiedSite,
            level: EHostSecurityLevel.Medium,
          },
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          intl,
        }),
    ],
    [
      'message fallback plus Prime High',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: parsedMessage,
          isMessageParseFallback: true,
          transactionSecurityInfo: buildTransactionSecurityResult(
            EHostSecurityLevel.High,
          ),
          intl,
        }),
    ],
    [
      'transaction fallback plus explicit confirmation',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [
            buildDecodedTx({
              isLocalParsed: true,
              isConfirmationRequired: true,
            }),
          ],
          intl,
        }),
    ],
    [
      'message fallback plus explicit confirmation',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: parsedMessage,
          isMessageParseFallback: true,
          isConfirmationRequired: true,
          intl,
        }),
    ],
    [
      'trusted-site eth_sign plus message fallback',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: parsedMessage,
          unsignedMessage: {
            type: EMessageTypesEth.ETH_SIGN,
            message: '0xdead',
          },
          isRiskSignMethod: true,
          isMessageParseFallback: true,
          intl,
        }),
    ],
    [
      'unknown-site Permit plus message fallback',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: {
            level: EHostSecurityLevel.Unknown,
          } as IHostSecurity,
          messageDisplay: parsedMessage,
          unsignedMessage: permitMessage,
          isRiskSignMethod: true,
          isMessageParseFallback: true,
          intl,
        }),
    ],
    [
      'unknown-site Order plus message fallback',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: {
            level: EHostSecurityLevel.Unknown,
          } as IHostSecurity,
          messageDisplay: parsedMessage,
          unsignedMessage: buildTypedDataMessage('Order'),
          isRiskSignMethod: true,
          isMessageParseFallback: true,
          intl,
        }),
    ],
    [
      'trusted Permit critical address risk plus message fallback',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: {
            ...parsedMessage,
            components: [buildAddressComponent({ displayType: 'critical' })],
          },
          unsignedMessage: permitMessage,
          isMessageParseFallback: true,
          intl,
        }),
    ],
  ] as const)('%s stays risk and not limited', (_title, buildModel) => {
    const model = buildModel();
    expect(model.confirmation).toBe('risk');
    expect(model.status).not.toBe('limited');
  });

  it.each([
    [
      'warning address tags',
      {
        components: [buildAddressComponent({ displayType: 'warning' })],
        alerts: [] as string[],
      },
    ],
    [
      'parser alerts',
      {
        components: [],
        alerts: [trustedGenericEnglishAlert],
      },
    ],
  ])(
    'treats trusted Permit %s plus message fallback as limited, not risk',
    (_title, messageDisplay) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: verifiedSite,
        messageDisplay: {
          ...parsedMessage,
          ...messageDisplay,
        },
        unsignedMessage: permitMessage,
        isMessageParseFallback: true,
        isPrimeUser: false,
        intl,
      });
      expect(model.confirmation).toBe('none');
      expect(model.status).toBe('limited');
    },
  );

  it('does not treat a failed request scan as SignGuard coverage', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: {
        level: EHostSecurityLevel.Unknown,
        detail: {
          code: ETransactionSecurityResultCode.CheckFailed,
          features: [],
        },
      },
      intl,
    });

    expect(model.status).toBe('check_failed');
    expect(model.confirmation).toBe('none');
    expect(model.findings[0]?.title).toBe(
      ETranslations.transaction_security_check_incomplete__title,
    );
    expect(model.findings[0]?.description).toBeUndefined();
    expect(model.findings[0]?.id).toBe('tx-security-check-failed');
    expect(canRetryTransactionSecurityCheck(model.findings)).toBe(true);
  });

  it('keeps retry available when a failed scan sits next to another finding', () => {
    const checkFailed = {
      level: EHostSecurityLevel.Unknown,
      detail: {
        code: ETransactionSecurityResultCode.CheckFailed,
        features: [],
      },
    };
    const unverified = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: checkFailed,
      intl,
    });
    const warning = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: { level: EHostSecurityLevel.Medium } as IHostSecurity,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: checkFailed,
      intl,
    });

    expect(unverified.status).toBe('unknown');
    expect(warning.status).toBe('warning');
    expect(canRetryTransactionSecurityCheck(unverified.findings)).toBe(true);
    expect(canRetryTransactionSecurityCheck(warning.findings)).toBe(true);
  });

  it('keeps a failed sibling visible next to a conclusive risk result', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: {
        ...buildTransactionSecurityResult(EHostSecurityLevel.High),
        coverage: {
          hasUncoveredRequests: false,
          hasFailedRequests: true,
        },
      },
      intl,
    });

    expect(model.status).toBe('critical');
    expect(model.confirmation).toBe('risk');
    expect(
      model.coverage.find((item) => item.source === 'requestScan')?.state,
    ).toBe('failed');
    expect(canRetryTransactionSecurityCheck(model.findings)).toBe(true);
  });

  it('returns to loading when a failed scan is retried', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: {
        level: EHostSecurityLevel.Unknown,
        detail: {
          code: ETransactionSecurityResultCode.CheckFailed,
          features: [],
        },
      },
      isTransactionSecurityPending: true,
      intl,
    });

    expect(model.status).toBe('loading');
    expect(model.confirmation).toBe('pending');
  });

  it('does not force confirmation when the scan cannot assess the request', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: buildTransactionSecurityResult(
        EHostSecurityLevel.Unknown,
      ),
      intl,
    });

    expect(model.status).toBe('unknown');
    expect(model.confirmation).toBe('none');
  });

  it('sorts findings by severity instead of Prime source', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: {
        ...parsedMessage,
        alerts: ['Review this request'],
      },
      transactionSecurityInfo: {
        level: EHostSecurityLevel.Unknown,
        detail: {
          code: ETransactionSecurityResultCode.UnableToAssess,
          features: [],
        },
      },
      intl,
    });

    const operationFindings = sortSecurityFindings(
      model.findings.filter((finding) => finding.category === 'operation'),
    );
    expect(operationFindings.map((finding) => finding.status)).toEqual([
      'warning',
      'unknown',
    ]);
    expect(operationFindings.map((finding) => finding.id)).toEqual([
      'parser-alert-0-Review this request',
      'tx-security-unable_to_assess',
    ]);
    expect(operationFindings[1]?.title).toBe(
      ETranslations.transaction_security_unable_to_assess__title,
    );
  });

  it.each([
    [ETransactionSecurityResultCode.CheckUnavailable, 'unavailable'],
    [ETransactionSecurityResultCode.NetworkNotSupported, 'networkUnsupported'],
  ] as const)(
    'keeps %s in coverage without degrading completed base checks',
    (code, coverageState) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: verifiedSite,
        messageDisplay: parsedMessage,
        transactionSecurityInfo: {
          level: EHostSecurityLevel.Unknown,
          detail: { code, features: [] },
        },
        isPrimeUser: true,
        intl,
      });

      expect(model.status).toBe('success');
      expect(model.confirmation).toBe('none');
      expect(
        model.coverage.find((item) => item.source === 'requestScan')?.state,
      ).toBe(coverageState);
      expect(model.findings).toEqual([]);
      expect(canRetryTransactionSecurityCheck(model.findings)).toBe(false);
    },
  );

  it('drops a Prime warning description that only restates the badge', () => {
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [],
      transactionSecurityInfo: {
        level: EHostSecurityLevel.Medium,
        detail: {
          code: 'medium',
          features: [],
        },
      },
      intl,
    });

    expect(model.findings[0]?.title).toBe(
      ETranslations.dapp_connect_security_checks_risk_review_required__title,
    );
    expect(model.findings[0]?.description).toBeUndefined();
    expect(model.findings[0]?.action).toBeUndefined();
  });

  it.each([
    [
      'parser alerts',
      {
        txDisplay: {
          title: 'Send',
          components: [],
          alerts: ['The spender is an EOA'],
        },
      },
    ],
    ['custom hex', { isCustomHexData: true }],
  ])('does not gate a transaction for %s', (_title, overrides) => {
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx(overrides)],
      intl,
    });
    expect(model.confirmation).toBe('none');
    expect(model.status).toBe('warning');
    expect(model.findings.length).toBeGreaterThan(0);
  });

  it.each([
    [EHostSecurityLevel.Unknown, 'risk'],
    [EHostSecurityLevel.Security, 'none'],
  ] as const)(
    'gates ordinary message parser alerts for site %s',
    (level, confirmation) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: { ...verifiedSite, level } as IHostSecurity,
        messageDisplay: {
          ...parsedMessage,
          alerts: ['Review this request'],
        },
        intl,
      });
      expect(model.confirmation).toBe(confirmation);
      expect(
        model.findings.some((finding) => finding.id.includes('parser-alert')),
      ).toBe(true);
    },
  );

  it.each(trustedAuthorizationPrimaryTypes)(
    'drops all parser alerts for a trusted non-Prime %s',
    (primaryType) => {
      const models = trustedParserAlertSamples.map((alert) =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: { ...parsedMessage, alerts: [alert] },
          unsignedMessage: buildTypedDataMessage(primaryType),
          isPrimeUser: false,
          isTransactionSecurityApplicable: true,
          intl,
        }),
      );

      models.forEach((model) => {
        expect(model).toMatchObject({
          confirmation: 'none',
          status: 'success',
          findings: [],
        });
      });
      expect(models[1]?.acknowledgementKey).toBe(models[0]?.acknowledgementKey);
      expect(models[2]?.acknowledgementKey).toBe(models[0]?.acknowledgementKey);
    },
  );

  it.each(trustedAuthorizationPrimaryTypes)(
    'keeps unknown-site %s parser alerts as card warning and risk',
    (primaryType) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
        messageDisplay: {
          ...parsedMessage,
          alerts: [trustedGenericEnglishAlert],
        },
        unsignedMessage: buildTypedDataMessage(primaryType),
        isPrimeUser: false,
        intl,
      });
      expect(model.confirmation).toBe('risk');
      expect(model.status).toBe('warning');
      expect(
        model.findings.some((finding) => finding.id.includes('parser-alert')),
      ).toBe(true);
    },
  );

  it.each(['Permit', 'Order', 'OrderComponents'] as const)(
    'keeps a trusted %s at Prime High/Medium as risk',
    (primaryType) => {
      const unsignedMessage = buildTypedDataMessage(primaryType);
      for (const level of [
        EHostSecurityLevel.High,
        EHostSecurityLevel.Medium,
      ] as const) {
        const model = buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: {
            ...parsedMessage,
            alerts: [trustedGenericEnglishAlert],
          },
          unsignedMessage,
          transactionSecurityInfo: buildTransactionSecurityResult(level),
          intl,
        });
        expect(model.confirmation).toBe('risk');
        expect(
          model.findings.some((finding) => finding.id.includes('parser-alert')),
        ).toBe(false);
      }
    },
  );

  it.each([
    [
      'pending',
      { isTransactionSecurityPending: true },
      { confirmation: 'pending' as const, status: 'loading' },
    ],
    [
      'failed',
      {
        transactionSecurityInfo: {
          level: EHostSecurityLevel.Unknown,
          detail: {
            code: ETransactionSecurityResultCode.CheckFailed,
            features: [],
          },
        },
      },
      { confirmation: 'none' as const, status: 'check_failed' },
    ],
    [
      'partial',
      {
        transactionSecurityInfo: {
          ...buildTransactionSecurityResult(EHostSecurityLevel.Security),
          coverage: { hasUncoveredRequests: true, hasFailedRequests: false },
        },
      },
      { confirmation: 'none' as const, status: 'unknown' },
    ],
  ])(
    'does not surface trusted parser alerts during %s request-scan coverage',
    (_title, extra, expected) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: verifiedSite,
        messageDisplay: {
          ...parsedMessage,
          alerts: [trustedGenericEnglishAlert],
        },
        unsignedMessage: permitMessage,
        isPrimeUser: false,
        intl,
        ...extra,
      });
      expect(model).toMatchObject(expected);
      expect(
        model.findings.some((finding) => finding.id.includes('parser-alert')),
      ).toBe(false);
    },
  );

  it.each(['Permit', 'Order'] as const)(
    'gates an unknown-site %s with no parser alert through isRiskSignMethod',
    (primaryType) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        origin: 'https://app.example.com',
        urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
        messageDisplay: parsedMessage,
        unsignedMessage: buildTypedDataMessage(primaryType),
        isRiskSignMethod: true,
        intl,
      });
      expect(model.confirmation).toBe('risk');
    },
  );

  it('keeps Security-site eth_sign gated by isRiskSignMethod', () => {
    // Intentional strengthening versus the historical Security short-circuit.
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      unsignedMessage: {
        type: EMessageTypesEth.ETH_SIGN,
        message: '0xdead',
      },
      isRiskSignMethod: true,
      intl,
    });
    expect(model.confirmation).toBe('risk');
    expect(model.findings).toContainEqual(
      expect.objectContaining({
        id: 'message-risk-sign-method',
        status: 'critical',
      }),
    );
  });

  it.each([
    ['transaction', EHostSecurityLevel.High, 'critical'],
    ['transaction', EHostSecurityLevel.Medium, 'warning'],
    ['message', EHostSecurityLevel.High, 'critical'],
    ['message', EHostSecurityLevel.Medium, 'warning'],
  ] as const)('gates a %s on site %s', (kind, level, status) => {
    const model = buildSecurityCheckModel({
      kind,
      origin: 'https://app.example.com',
      urlSecurityInfo: { ...verifiedSite, level } as IHostSecurity,
      ...(kind === 'transaction'
        ? { decodedTxs: [buildDecodedTx()] }
        : { messageDisplay: parsedMessage }),
      intl,
    });
    expect(model.confirmation).toBe('risk');
    expect(model.status).toBe(status);
  });

  it('keeps acknowledgement stable for ordinary display-only changes', () => {
    const baseTx = buildSecurityCheckModel({
      kind: 'transaction',
      requestKey: 'same-tx',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx({ isConfirmationRequired: true })],
      intl,
    });
    const withAlert = buildSecurityCheckModel({
      kind: 'transaction',
      requestKey: 'same-tx',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        buildDecodedTx({
          isConfirmationRequired: true,
          txDisplay: {
            title: 'Send',
            components: [],
            alerts: ['The spender is an EOA'],
          },
        }),
      ],
      intl,
    });
    const withHex = buildSecurityCheckModel({
      kind: 'transaction',
      requestKey: 'same-tx',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        buildDecodedTx({ isConfirmationRequired: true, isCustomHexData: true }),
      ],
      intl,
    });
    const withTag = buildSecurityCheckModel({
      kind: 'transaction',
      requestKey: 'same-tx',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        buildDecodedTx({
          isConfirmationRequired: true,
          txDisplay: {
            title: 'Send',
            components: [buildAddressComponent({ displayType: 'warning' })],
            alerts: [],
          },
        }),
      ],
      intl,
    });
    const baseMessage = buildSecurityCheckModel({
      kind: 'message',
      requestKey: 'same-message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isConfirmationRequired: true,
      intl,
    });
    const taggedMessage = buildSecurityCheckModel({
      kind: 'message',
      requestKey: 'same-message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: {
        ...parsedMessage,
        components: [buildAddressComponent({ displayType: 'critical' })],
      },
      isConfirmationRequired: true,
      intl,
    });

    expect(baseTx.confirmation).toBe('risk');
    expect(baseMessage.confirmation).toBe('risk');
    expect(withAlert.acknowledgementKey).toBe(baseTx.acknowledgementKey);
    expect(withHex.acknowledgementKey).toBe(baseTx.acknowledgementKey);
    expect(withTag.acknowledgementKey).toBe(baseTx.acknowledgementKey);
    expect(taggedMessage.acknowledgementKey).toBe(
      baseMessage.acknowledgementKey,
    );
  });

  it('invalidates acknowledgement when pending or risk reasons change', () => {
    const messageWithAlert = (alert: string) =>
      buildSecurityCheckModel({
        kind: 'message',
        requestKey: 'same-request',
        origin: 'https://app.example.com',
        urlSecurityInfo: {
          ...verifiedSite,
          level: EHostSecurityLevel.Unknown,
        },
        messageDisplay: { ...parsedMessage, alerts: [alert] },
        intl,
      });
    const firstAlert = messageWithAlert('The spender is an EOA');
    const secondAlert = messageWithAlert(
      'The spender is known to be malicious',
    );
    expect(firstAlert.confirmation).toBe('risk');
    expect(secondAlert.confirmation).toBe('risk');
    expect(secondAlert.acknowledgementKey).not.toBe(
      firstAlert.acknowledgementKey,
    );
    const pending = buildSecurityCheckModel({
      kind: 'message',
      requestKey: 'same-request',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isTransactionSecurityPending: true,
      intl,
    });
    const resolved = buildSecurityCheckModel({
      kind: 'message',
      requestKey: 'same-request',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      intl,
    });
    const fallback = buildSecurityCheckModel({
      kind: 'message',
      requestKey: 'same-request',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isMessageParseFallback: true,
      intl,
    });
    const fallbackWithSiteRisk = buildSecurityCheckModel({
      kind: 'message',
      requestKey: 'same-request',
      origin: 'https://app.example.com',
      urlSecurityInfo: {
        ...verifiedSite,
        level: EHostSecurityLevel.Medium,
      },
      messageDisplay: parsedMessage,
      isMessageParseFallback: true,
      intl,
    });
    const primeMedium = buildSecurityCheckModel({
      kind: 'transaction',
      requestKey: 'same-request',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx()],
      transactionSecurityInfo: buildTransactionSecurityResult(
        EHostSecurityLevel.Medium,
      ),
      intl,
    });
    const primeHigh = buildSecurityCheckModel({
      kind: 'transaction',
      requestKey: 'same-request',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx()],
      transactionSecurityInfo: buildTransactionSecurityResult(
        EHostSecurityLevel.High,
      ),
      intl,
    });

    expect(pending.acknowledgementKey).not.toBe(resolved.acknowledgementKey);
    expect(fallback.acknowledgementKey).toBe(resolved.acknowledgementKey);
    expect(fallbackWithSiteRisk.acknowledgementKey).not.toBe(
      fallback.acknowledgementKey,
    );
    expect(primeHigh.acknowledgementKey).not.toBe(
      primeMedium.acknowledgementKey,
    );
  });
});

describe('a multisig request that runs another contract’s code as the account', () => {
  const SAFE = '0x3e5c63644e683549055b9be8653de26e0b4cd36e';
  const TO = 'f501eecfc96aa9f9393bbedf4f324bf33d4abafa';
  // execTransaction(to, value, data, operation, …), up to its operation.
  const execData = (operation: 0 | 1) =>
    `0x6a761202${'0'.repeat(24)}${TO}${'0'.repeat(128)}${'0'.repeat(63)}${operation}`;
  const submit = (
    operation: 0 | 1,
    overrides: Partial<IDecodedTx> = {},
    checksRequestRisks = true,
  ) =>
    buildSecurityCheckModel({
      kind: 'transaction',
      checksRequestRisks,
      origin: 'https://app.safe.global',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        buildDecodedTx({
          networkId: 'evm--42161',
          encodedTx: { from: '0xme', to: SAFE, data: execData(operation) },
          ...overrides,
        } as Partial<IDecodedTx>),
      ],
      intl,
    });
  const safeTx = (operation: '0' | '1'): IUnsignedMessage => ({
    type: EMessageTypesEth.TYPED_DATA_V4,
    message: stableStringify({
      primaryType: 'SafeTx',
      domain: { chainId: '42161', verifyingContract: SAFE },
      message: { to: `0x${TO}`, value: '0', data: '0x', operation },
    }),
  });
  const sign = (operation: '0' | '1', isConfirmationRequired?: boolean) =>
    buildSecurityCheckModel({
      kind: 'message',
      checksRequestRisks: true,
      origin: 'https://app.safe.global',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      unsignedMessage: safeTx(operation),
      isConfirmationRequired,
      intl,
    });
  const RISKY = expect.objectContaining({
    id: 'safe-delegate-call',
    status: 'warning',
    title: ETranslations.sign_guard_risky_operation__title,
    description: expect.any(String),
  });

  it('warns of a submission the server says nothing of, and asks for the tick', () => {
    const model = submit(1);
    expect(model.findings).toEqual([RISKY]);
    expect(model.confirmation).toBe('risk');
  });

  it('leaves today’s layout as it is', () => {
    expect(submit(1, {}, false)).toMatchObject({
      findings: [],
      confirmation: 'none',
    });
  });

  it('says nothing of an ordinary call, or of the same data off an EVM network', () => {
    expect(submit(0)).toMatchObject({ findings: [], confirmation: 'none' });
    expect(submit(1, { networkId: 'tron--0x2b6653dc' }).findings).toHaveLength(
      0,
    );
  });

  it('leaves a submission the server already asks to review to its own reason', () => {
    const model = submit(1, { isConfirmationRequired: true });
    expect(model.findings.map(({ id }) => id)).toEqual([
      'tx-confirmation-required',
    ]);
    expect(model.confirmation).toBe('risk');
  });

  it('leaves a signature the server warns of to the server, and warns where it has said nothing', () => {
    expect(sign('1', true).findings).not.toContainEqual(RISKY);
    const unanswered = sign('1');
    expect(unanswered.findings).toContainEqual(RISKY);
    expect(unanswered.confirmation).toBe('risk');
    expect(sign('0')).toMatchObject({ findings: [], confirmation: 'none' });
  });

  // EIP-712 hashes a number written in hex, padded or as a number the same as '1': each is the same signature.
  it.each(['0x1', '01', '0x01', 1])(
    'warns of a delegate call written as %p',
    (operation) => {
      const model = buildSecurityCheckModel({
        kind: 'message',
        checksRequestRisks: true,
        origin: 'https://app.safe.global',
        urlSecurityInfo: verifiedSite,
        messageDisplay: parsedMessage,
        unsignedMessage: {
          type: EMessageTypesEth.TYPED_DATA_V4,
          message: stableStringify({
            primaryType: 'SafeTx',
            domain: { chainId: '42161', verifyingContract: SAFE },
            message: { to: `0x${TO}`, value: '0', data: '0x', operation },
          }),
        },
        intl,
      });
      expect(model.findings).toEqual([RISKY]);
    },
  );

  it('reads a submission as the multisig does, whatever stands above its address and operation', () => {
    const dirty = `0x6a761202${'f'.repeat(24)}${TO}${'0'.repeat(128)}${'f'.repeat(62)}01`;
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      checksRequestRisks: true,
      origin: 'https://app.safe.global',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [
        buildDecodedTx({
          networkId: 'evm--42161',
          encodedTx: { from: '0xme', to: SAFE, data: dirty },
        } as Partial<IDecodedTx>),
      ],
      intl,
    });
    expect(model.findings).toEqual([RISKY]);
  });
});

describe('what a request hands over, read by the app itself', () => {
  const SAFE = '0x3e5c63644e683549055b9be8653de26e0b4cd36e';
  const OTHER = '0xf501eecfc96aa9f9393bbedf4f324bf33d4abafa';
  // enableModule(OTHER): a module acts for the multisig without its owners.
  const ENABLE_MODULE = `0x610b5925${OTHER.slice(2).padStart(64, '0')}`;
  const word = (hex: string) => hex.padStart(64, '0');
  // execTransaction(to, 0, data, operation, 0, 0, 0, 0, 0, signatures).
  const execData = (to: string, data: string, operation = 0) => {
    const body = data.slice(2);
    const padded = body.padEnd(Math.ceil(body.length / 64) * 64, '0');
    return `0x6a761202${[
      word(to.slice(2)),
      word('0'),
      word((320).toString(16)),
      word(String(operation)),
      ...Array.from({ length: 5 }, () => word('0')),
      word((352 + padded.length / 2).toString(16)),
      word((body.length / 2).toString(16)),
    ].join('')}${padded}${word('0')}`;
  };
  const submit = (tx: Partial<IDecodedTx>, checksRequestRisks = true) =>
    buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx(tx)],
      checksRequestRisks,
      intl,
    });
  const sign = (to: string, data: string) =>
    buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.safe.global',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      unsignedMessage: {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message: stableStringify({
          primaryType: 'SafeTx',
          domain: { chainId: '42161', verifyingContract: SAFE },
          message: { to, value: '0', data, operation: '0' },
        }),
      },
      checksRequestRisks: true,
      intl,
    });
  const finding = (id: string, status: string): unknown =>
    expect.objectContaining({
      id,
      status,
      title: ETranslations.sign_guard_risky_operation__title,
      description: expect.any(String),
    });

  it('warns of a multisig changing its own settings, signed or submitted, and asks for the tick', () => {
    const signed = sign(SAFE, ENABLE_MODULE);
    expect(signed.findings).toEqual([
      finding('safe-settings-change', 'warning'),
    ]);
    expect(signed.confirmation).toBe('risk');
    const submitted = submit({
      networkId: 'evm--42161',
      encodedTx: { to: SAFE, data: execData(SAFE, ENABLE_MODULE) },
    } as Partial<IDecodedTx>);
    expect(submitted.findings).toEqual([
      finding('safe-settings-change', 'warning'),
    ]);
    expect(submitted.confirmation).toBe('risk');
  });

  it('says nothing of a multisig calling another address, or sending to itself', () => {
    expect(sign(OTHER, ENABLE_MODULE).findings).toHaveLength(0);
    expect(sign(SAFE, '0x').findings).toHaveLength(0);
    expect(
      submit({
        networkId: 'evm--42161',
        encodedTx: { to: SAFE, data: execData(OTHER, ENABLE_MODULE) },
      } as Partial<IDecodedTx>).findings,
    ).toHaveLength(0);
  });

  it('knows the multisig however its own address is written in what it signs or submits', () => {
    // Zero-padded to 32 bytes, as EIP-712 still hashes it.
    expect(sign(`0x${word(SAFE.slice(2))}`, ENABLE_MODULE).findings).toEqual([
      finding('safe-settings-change', 'warning'),
    ]);
    const dirty = execData(SAFE, ENABLE_MODULE).replace(
      `0x6a761202${'0'.repeat(24)}`,
      `0x6a761202${'e'.repeat(24)}`,
    );
    expect(
      submit({
        networkId: 'evm--42161',
        encodedTx: { to: SAFE, data: dirty },
      } as Partial<IDecodedTx>).findings,
    ).toEqual([finding('safe-settings-change', 'warning')]);
  });

  it('treats an account handed to another address as malicious, whatever else the server says', () => {
    const model = submit({
      networkId: 'tron--0x2b6653dc',
      handsOverAccount: true,
      isConfirmationRequired: true,
    });
    expect(model.findings).toContainEqual(
      finding('account-handover', 'critical'),
    );
    expect(model.confirmation).toBe('risk');
    expect(model.status).toBe('critical');
  });

  it('leaves today’s layout as it is', () => {
    expect(
      submit({ networkId: 'sol--101', handsOverAccount: true }, false),
    ).toMatchObject({ findings: [], confirmation: 'none' });
    expect(
      submit(
        {
          networkId: 'evm--42161',
          encodedTx: { to: SAFE, data: execData(SAFE, ENABLE_MODULE) },
        } as Partial<IDecodedTx>,
        false,
      ).findings,
    ).toHaveLength(0);
  });
});

describe('security check coverage', () => {
  const parsedTx = {
    isLocalParsed: false,
    txDisplay: { title: 'Approval', components: [], alerts: [] },
  } as unknown as IDecodedTx;

  it('lists site, parser, and locked Prime coverage for a free user', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [parsedTx],
      isPrimeUser: false,
      isTransactionSecurityApplicable: true,
    });

    expect(coverage).toEqual([
      { source: 'site', state: 'completed' },
      { source: 'parser', state: 'completed' },
      { source: 'requestScan', state: 'locked' },
    ]);
  });

  it('marks Prime coverage completed after a targeted scan', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: buildTransactionSecurityResult(
        EHostSecurityLevel.Security,
      ),
      isPrimeUser: true,
    });

    expect(coverage).toEqual([
      { source: 'site', state: 'completed' },
      { source: 'parser', state: 'completed' },
      { source: 'requestScan', state: 'completed' },
    ]);
  });

  it('marks Prime coverage notApplicable when a Prime user has no scan', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [parsedTx],
      isPrimeUser: true,
      isTransactionSecurityApplicable: false,
    });

    expect(coverage.find((item) => item.source === 'requestScan')?.state).toBe(
      'notApplicable',
    );
  });

  it('keeps Prime coverage pending while checking', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isTransactionSecurityPending: true,
      isPrimeUser: true,
    });

    expect(coverage.find((item) => item.source === 'requestScan')?.state).toBe(
      'pending',
    );
  });

  it('marks parser unknown on local parse fallback', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [{ ...parsedTx, isLocalParsed: true }],
      isPrimeUser: false,
    });

    expect(coverage.find((item) => item.source === 'parser')?.state).toBe(
      'unknown',
    );
  });

  it('marks site and parser notApplicable when those checks cannot run', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'transaction',
      isPrimeUser: false,
      isTransactionSecurityApplicable: false,
    });

    expect(coverage).toEqual([
      { source: 'site', state: 'notApplicable' },
      { source: 'parser', state: 'notApplicable' },
      { source: 'requestScan', state: 'notApplicable' },
    ]);
  });

  it('does not label an unverified site as checked', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
      messageDisplay: parsedMessage,
      isPrimeUser: false,
    });

    expect(coverage.find((item) => item.source === 'site')?.state).toBe(
      'unknown',
    );
  });

  it('does not flash a Prime unlock before persist membership is known', () => {
    const coverage = getSecurityCheckCoverage({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
    });

    expect(coverage.find((item) => item.source === 'requestScan')?.state).toBe(
      'notApplicable',
    );
  });
});

describe('security check display helpers', () => {
  it('does not call a site-only batch result a successful transaction check', () => {
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      isPrimeUser: false,
      intl,
    });

    expect(model).toMatchObject({
      status: undefined,
      confirmation: 'none',
      findings: [],
    });
    expect(model.coverage).toEqual([
      { source: 'site', state: 'completed' },
      { source: 'parser', state: 'notApplicable' },
      { source: 'requestScan', state: 'notApplicable' },
    ]);
    expect(model.showPrimeInvite).toBe(false);

    const eligibleModel = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isPrimeUser: false,
      isTransactionSecurityApplicable: true,
      intl,
    });
    const unsupportedModel = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      messageDisplay: parsedMessage,
      isPrimeUser: false,
      isTransactionSecurityApplicable: false,
      intl,
    });

    expect(eligibleModel.showPrimeInvite).toBe(true);
    expect(unsupportedModel.showPrimeInvite).toBe(false);
  });

  it('limits decision findings and keeps non-decision context visible', () => {
    const siteWarning = {
      id: 'site-medium',
      category: 'site' as const,
      status: 'warning' as const,
      title: 'Unusual first-visit traffic',
    };
    const spenderWarning = {
      id: 'spender',
      category: 'operation' as const,
      status: 'warning' as const,
      title: 'Spender not seen before',
    };
    const allowanceWarning = {
      id: 'allowance',
      category: 'operation' as const,
      status: 'warning' as const,
      title: 'Unlimited USDC allowance',
    };
    const extraWarning = {
      id: 'extra',
      category: 'operation' as const,
      status: 'warning' as const,
      title: 'Extra warning',
    };
    const unknown = {
      id: 'unverified',
      category: 'operation' as const,
      status: 'unknown' as const,
      title: 'Contract could not be verified',
    };
    const card = getCardSecurityFindings([
      unknown,
      extraWarning,
      allowanceWarning,
      spenderWarning,
      siteWarning,
    ]);

    expect(card.visibleFindings.map((finding) => finding.id)).toEqual([
      'site-medium',
      'extra',
      'allowance',
      'unverified',
    ]);
    expect(card.allDecisionFindings.map((finding) => finding.id)).toEqual([
      'site-medium',
      'extra',
      'allowance',
      'spender',
    ]);
    expect(card.hasHiddenDecisionFindings).toBe(true);
  });
});

describe('getCardSecurityFindings presentation', () => {
  function cardFinding(
    id: string,
    status: ISecurityCheckFinding['status'],
    overrides: Partial<ISecurityCheckFinding> = {},
  ): ISecurityCheckFinding {
    return {
      id,
      category: 'operation',
      status,
      title: id,
      ...overrides,
    };
  }

  const siteUnknown = cardFinding('site-unknown', 'unknown', {
    category: 'site',
  });
  const parseFallback = cardFinding('tx-parse-fallback', 'unknown');
  const partialCoverage = cardFinding(
    'tx-security-partial-coverage',
    'unknown',
  );
  const siteAction = {
    type: 'site' as const,
    origin: 'https://app.example.com',
    urlSecurityInfo: verifiedSite,
  };

  it.each([
    ['site-unknown', undefined, undefined, true],
    ['tx-parse-fallback', undefined, undefined, true],
    ['tx-security-partial-coverage', undefined, undefined, true],
    ['site-unknown', '   ', undefined, true],
    ['site-unknown', 'Coverage is incomplete', undefined, false],
    ['tx-parse-fallback', undefined, siteAction, false],
    ['tx-security-check-failed', undefined, undefined, false],
    ['message-parse-fallback', undefined, undefined, false],
    ['tx-security-unable_to_assess', undefined, undefined, false],
  ] as const)(
    'unknown whitelist omits %s only without description or action',
    (id, description, action, hidden) => {
      const finding = cardFinding(id, 'unknown', {
        ...(id === 'site-unknown' ? { category: 'site' } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(action ? { action } : {}),
      });
      const omitted = getCardSecurityFindings([finding], 'unknown');
      const withoutStatus = getCardSecurityFindings([finding]);

      expect(omitted.visibleFindings).toHaveLength(hidden ? 0 : 1);
      expect(withoutStatus.visibleFindings).toEqual([finding]);
    },
  );

  it('keeps an unknown-only card from becoming success and leaves raw findings', () => {
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
      decodedTxs: [
        {
          isLocalParsed: true,
          txDisplay: { title: 'Transaction', components: [], alerts: [] },
        } as unknown as IDecodedTx,
      ],
      intl,
    });
    expect(model.status).toBe('unknown');
    expect(model.findings.map((finding) => finding.id)).toEqual([
      'site-unknown',
      'tx-parse-fallback',
    ]);
    const rawFindings = stableStringify(model.findings);
    const card = getCardSecurityFindings(model.findings, model.status);

    expect(stableStringify(model.findings)).toBe(rawFindings);
    expect(card.visibleFindings.map((finding) => finding.id)).toEqual([
      'tx-parse-fallback',
    ]);
    expect(
      card.visibleFindings.some((finding) => finding.id === 'site-unknown'),
    ).toBe(false);
    expect(card.allDecisionFindings).toEqual([]);
  });

  it('keeps a verified-site Arc local parse fallback visible when the network is unsupported', () => {
    const transactionSecurityInfo =
      createNetworkNotSupportedTransactionSecurityResult();
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
      transactionSecurityInfo,
      intl,
    });
    expect(model.status).toBe('limited');
    expect(model.confirmation).toBe('none');
    expect(model.showPrimeInvite).toBe(false);
    expect(
      model.coverage.find((item) => item.source === 'requestScan')?.state,
    ).toBe('networkUnsupported');
  });

  it('keeps verified-site parse fallback limited when Prime is locked', () => {
    const model = buildSecurityCheckModel({
      kind: 'transaction',
      origin: 'https://app.example.com',
      urlSecurityInfo: verifiedSite,
      decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
      isPrimeUser: false,
      isTransactionSecurityApplicable: true,
      intl,
    });

    expect(model.status).toBe('limited');
    expect(model.confirmation).toBe('none');
    expect(model.showPrimeInvite).toBe(false);
    expect(
      model.coverage.find((item) => item.source === 'requestScan')?.state,
    ).toBe('locked');
  });

  it.each([
    [
      'parser pending',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          isParserPending: true,
          intl,
        }),
      'unknown',
      'pending',
    ],
    [
      'Prime pending',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          isTransactionSecurityPending: true,
          intl,
        }),
      'unknown',
      'pending',
    ],
    [
      'site unknown',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: {
            level: EHostSecurityLevel.Unknown,
          } as IHostSecurity,
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          intl,
        }),
      'unknown',
      'none',
    ],
    [
      'check failure',
      () =>
        buildSecurityCheckModel({
          kind: 'message',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          messageDisplay: parsedMessage,
          isMessageParseFallback: true,
          transactionSecurityInfo: {
            level: EHostSecurityLevel.Unknown,
            detail: {
              code: ETransactionSecurityResultCode.CheckFailed,
              features: [],
            },
          },
          intl,
        }),
      'unknown',
      'none',
    ],
    [
      'Prime Unknown',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          transactionSecurityInfo: buildTransactionSecurityResult(
            EHostSecurityLevel.Unknown,
          ),
          intl,
        }),
      'unknown',
      'none',
    ],
    [
      'Prime UnableToAssess',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          transactionSecurityInfo: {
            level: EHostSecurityLevel.Unknown,
            detail: {
              code: ETransactionSecurityResultCode.UnableToAssess,
              features: [],
            },
          },
          intl,
        }),
      'unknown',
      'none',
    ],
    [
      'Prime partial coverage',
      () =>
        buildSecurityCheckModel({
          kind: 'transaction',
          origin: 'https://app.example.com',
          urlSecurityInfo: verifiedSite,
          decodedTxs: [buildDecodedTx({ isLocalParsed: true })],
          transactionSecurityInfo: {
            ...buildTransactionSecurityResult(EHostSecurityLevel.Security),
            coverage: {
              hasUncoveredRequests: true,
              hasFailedRequests: false,
            },
          },
          intl,
        }),
      'unknown',
      'none',
    ],
  ] as const)(
    'does not use limited for fallback plus %s',
    (_title, buildModel, status, confirmation) => {
      const model = buildModel();
      expect(model.status).toBe(status);
      expect(model.confirmation).toBe(confirmation);
    },
  );

  it('keeps Retry on the check-failed row when the header is unknown', () => {
    const model = buildSecurityCheckModel({
      kind: 'message',
      origin: 'https://app.example.com',
      urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
      messageDisplay: parsedMessage,
      transactionSecurityInfo: {
        level: EHostSecurityLevel.Unknown,
        detail: {
          code: ETransactionSecurityResultCode.CheckFailed,
          features: [],
        },
      },
      intl,
    });
    const card = getCardSecurityFindings(model.findings, model.status);

    expect(model.status).toBe('unknown');
    expect(model.findings.map((finding) => finding.id)).toEqual([
      'site-unknown',
      'tx-security-check-failed',
    ]);
    expect(card.visibleFindings.map((finding) => finding.id)).toEqual([
      'tx-security-check-failed',
    ]);
    expect(canRetryTransactionSecurityCheck(card.visibleFindings)).toBe(true);
  });

  it.each([
    'warning',
    'critical',
    'loading',
    'check_failed',
  ] as const satisfies readonly ISecurityCheckStatus[])(
    'keeps generic unknown rows when the header is %s',
    (status) => {
      const siteWarning = cardFinding('site-medium', 'warning', {
        category: 'site',
      });
      const extraWarning = cardFinding('extra', 'warning');
      const findings = [
        siteUnknown,
        parseFallback,
        partialCoverage,
        extraWarning,
        siteWarning,
      ];
      const card = getCardSecurityFindings(findings, status);

      expect(card.allDecisionFindings.map((finding) => finding.id)).toEqual([
        'site-medium',
        'extra',
      ]);
      expect(card.visibleFindings.map((finding) => finding.id)).toEqual([
        'site-medium',
        'extra',
        'site-unknown',
        'tx-parse-fallback',
        'tx-security-partial-coverage',
      ]);
    },
  );

  it.each([
    ['message-typed-data', 'info', true],
    ['message-typed-data', 'warning', false],
    ['message-permit', 'warning', false],
    ['message-order', 'warning', false],
    ['message-risk-sign-method', 'critical', false],
  ] as const)('hides typed-data info only for %s %s', (id, status, hidden) => {
    const finding = cardFinding(id, status, {
      description: `${id} description`,
    });
    const card = getCardSecurityFindings([finding], status);

    expect(card.visibleFindings).toHaveLength(hidden ? 0 : 1);
  });

  it.each([
    'tx-confirmation-required',
    'message-confirmation-required',
  ] as const)(
    'keeps %s alone or with site-only risk and hides it beside operation risk',
    (genericId) => {
      const generic = cardFinding(genericId, 'warning', {
        description: 'Review this request before continuing.',
      });
      const siteWarning = cardFinding('site-medium', 'warning', {
        category: 'site',
      });
      const operationWarning = cardFinding('parser-alert-0', 'warning');
      const extraWarnings = [
        cardFinding('spender', 'warning'),
        cardFinding('allowance', 'warning'),
        cardFinding('extra', 'warning'),
      ];

      const alone = getCardSecurityFindings([generic], 'warning');
      const siteOnly = getCardSecurityFindings(
        [generic, siteWarning],
        'warning',
      );
      const withOperation = getCardSecurityFindings(
        [generic, siteWarning, operationWarning, ...extraWarnings],
        'warning',
      );

      expect(alone.visibleFindings.map((finding) => finding.id)).toEqual([
        genericId,
      ]);
      expect(alone.allDecisionFindings.map((finding) => finding.id)).toEqual([
        genericId,
      ]);
      expect(siteOnly.visibleFindings.map((finding) => finding.id)).toEqual([
        'site-medium',
        genericId,
      ]);
      expect(siteOnly.allDecisionFindings.map((finding) => finding.id)).toEqual(
        ['site-medium', genericId],
      );
      expect(
        withOperation.visibleFindings.map((finding) => finding.id),
      ).toEqual(['site-medium', 'parser-alert-0', 'spender']);
      expect(
        withOperation.allDecisionFindings.map((finding) => finding.id),
      ).toEqual([
        'site-medium',
        'parser-alert-0',
        'spender',
        'allowance',
        'extra',
      ]);
      expect(withOperation.hasHiddenDecisionFindings).toBe(true);
      expect(
        withOperation.allDecisionFindings.some(
          (finding) => finding.id === genericId,
        ),
      ).toBe(false);
    },
  );
});

describe('securityCheckModel · a revoke from a site that is not verified (6.10d)', () => {
  const PERMIT2_DETAILS = [
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint160' },
    { name: 'expiration', type: 'uint48' },
    { name: 'nonce', type: 'uint48' },
  ];
  // Each primary type as its standard declares it, the fields the signature commits to.
  const SCHEMAS: Record<
    string,
    Record<string, { name: string; type: string }[]>
  > = {
    Permit: {
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    PermitSingle: {
      PermitSingle: [
        { name: 'details', type: 'PermitDetails' },
        { name: 'spender', type: 'address' },
        { name: 'sigDeadline', type: 'uint256' },
      ],
      PermitDetails: PERMIT2_DETAILS,
    },
    PermitBatch: {
      PermitBatch: [
        { name: 'details', type: 'PermitDetails[]' },
        { name: 'spender', type: 'address' },
        { name: 'sigDeadline', type: 'uint256' },
      ],
      PermitDetails: PERMIT2_DETAILS,
    },
  };
  const typedPermit = (
    primaryType: string,
    message: object,
    types: object | undefined = SCHEMAS[primaryType],
  ): IUnsignedMessage => ({
    type: EMessageTypesEth.TYPED_DATA_V4,
    message: stableStringify({ primaryType, types, message }),
  });
  const revoke = {
    kind: 'message' as const,
    origin: 'https://app.example.com',
    urlSecurityInfo: { level: EHostSecurityLevel.Unknown } as IHostSecurity,
    messageDisplay: parsedMessage,
    unsignedMessage: typedPermit('Permit', { value: '0', deadline: '1' }),
    isRiskSignMethod: true,
    isRevoke: true,
    intl,
  };
  const ids = (model: ReturnType<typeof buildSecurityCheckModel>) =>
    model.findings.map((finding) => finding.id);

  it('confirms as usual, the site still unverified', () => {
    const model = buildSecurityCheckModel(revoke);
    expect(model.confirmation).toBe('none');
    expect(ids(model)).toContain('site-unknown');
    expect(ids(model)).not.toContain('message-permit');
  });

  it('takes a Permit2 allowance of nothing as a revoke too', () => {
    const model = buildSecurityCheckModel({
      ...revoke,
      unsignedMessage: typedPermit('PermitSingle', {
        details: { token: '0xt', amount: '0x0' },
      }),
    });
    expect(model.confirmation).toBe('none');
  });

  // The server's word alone doesn't waive the look: what is signed must take the power away.
  it.each([
    ['a Permit of a value', typedPermit('Permit', { value: '1000' })],
    [
      'a Permit2 transfer',
      typedPermit('PermitTransferFrom', {
        permitted: { token: '0xt', amount: '0' },
      }),
    ],
    [
      'a Permit2 batch with an amount',
      typedPermit('PermitBatch', {
        details: [
          { token: '0xt', amount: '0' },
          { token: '0xu', amount: '5' },
        ],
      }),
    ],
    // A zero beside what is signed: the signature commits to `allowed`, not to the `value` it is shown with.
    [
      'a DAI-style Permit that signs an allowance',
      typedPermit(
        'Permit',
        { value: '0', allowed: true },
        {
          Permit: [
            { name: 'holder', type: 'address' },
            { name: 'spender', type: 'address' },
            { name: 'nonce', type: 'uint256' },
            { name: 'expiry', type: 'uint256' },
            { name: 'allowed', type: 'bool' },
          ],
        },
      ),
    ],
    ['a Permit without its types', typedPermit('Permit', { value: '0' }, {})],
    [
      'a Permit2 allowance whose amount isn’t declared',
      typedPermit(
        'PermitSingle',
        { details: { token: '0xt', amount: '0' } },
        { PermitSingle: SCHEMAS.PermitSingle.PermitSingle },
      ),
    ],
  ])(
    'still asks for a look on %s the server calls a revoke',
    (_name, message) => {
      const model = buildSecurityCheckModel({
        ...revoke,
        unsignedMessage: message,
      });
      expect(model.confirmation).toBe('risk');
      expect(ids(model)).toContain('message-permit');
    },
  );

  it('keeps today’s warning where the page doesn’t read it as a revoke', () => {
    const model = buildSecurityCheckModel({ ...revoke, isRevoke: undefined });
    expect(model.confirmation).toBe('risk');
    expect(ids(model)).toContain('message-permit');
  });

  it.each([
    [
      'a suspicious site',
      {
        urlSecurityInfo: {
          level: EHostSecurityLevel.Medium,
        } as IHostSecurity,
      },
    ],
    [
      'a flagged address',
      {
        messageDisplay: {
          ...parsedMessage,
          components: [
            buildAddressComponent({ displayType: 'critical', value: 'EOA' }),
          ],
        },
      },
    ],
    ['an order', { unsignedMessage: buildTypedDataMessage('Order') }],
  ])('still asks for a look on %s', (_name, overrides) => {
    expect(
      buildSecurityCheckModel({ ...revoke, ...overrides }).confirmation,
    ).toBe('risk');
  });
});
