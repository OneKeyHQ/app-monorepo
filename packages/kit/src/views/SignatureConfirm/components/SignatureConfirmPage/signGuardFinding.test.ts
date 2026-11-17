import {
  ADDRESS_RISK_FINDING_ID,
  getSignGuardAllowance,
  getSignGuardButtonTitle,
  getSignGuardFinding,
  withAddressRisk,
} from './signGuardFinding';

import type { ISignatureConfirmPageModel } from '../../pageModel/signatureConfirmPageModel';
import type { ISecurityCheckFinding } from '../SecurityCheckCard/securityCheckModel';

const finding = (
  id: string,
  status: ISecurityCheckFinding['status'],
  title: string,
  category: ISecurityCheckFinding['category'] = 'operation',
): ISecurityCheckFinding => ({ id, status, title, category });

describe('getSignGuardFinding', () => {
  it('leaves a request without a risk to accept to confirm as usual', () => {
    expect(
      getSignGuardFinding({
        confirmation: 'none',
        hasRisk: false,
        status: 'warning',
        findings: [finding('a', 'warning', 'Review required')],
      }),
    ).toBeUndefined();
    expect(
      getSignGuardFinding({
        confirmation: 'pending',
        hasRisk: false,
        status: 'loading',
        findings: [],
      }),
    ).toBeUndefined();
  });

  it('names the worst finding, a malicious one before a warning', () => {
    const result = getSignGuardFinding({
      confirmation: 'risk',
      hasRisk: true,
      status: 'critical',
      findings: [
        finding('typed', 'warning', 'Typed data signature request'),
        finding('eth-sign', 'critical', 'Risky signature method'),
        finding('raw', 'unknown', 'Review raw message'),
      ],
    });
    expect(result?.kind).toBe('critical');
    expect(result?.lead?.id).toBe('eth-sign');
    expect(result?.findings.map((item) => item.id)).toEqual([
      'eth-sign',
      'typed',
      'raw',
    ]);
  });

  it('names a risk that has landed while other checks still run', () => {
    const result = getSignGuardFinding({
      confirmation: 'pending',
      hasRisk: true,
      status: 'critical',
      findings: [finding('site', 'critical', 'Malicious site', 'site')],
    });
    expect(result?.kind).toBe('critical');
    expect(result?.lead?.id).toBe('site');
  });

  it('asks for a look and a hold on a warning', () => {
    const result = getSignGuardFinding({
      confirmation: 'risk',
      hasRisk: true,
      status: 'warning',
      findings: [
        finding('site', 'warning', 'Suspected malicious behavior', 'site'),
      ],
    });
    expect(result?.kind).toBe('warning');
    expect(result?.lead?.id).toBe('site');
  });

  it('names only what lands whatever the site is when the site check of a request with an allowance did not answer', () => {
    const alert = finding('parser-alert', 'warning', 'Malicious signatures');
    expect(
      getSignGuardFinding({
        confirmation: 'risk',
        hasRisk: false,
        status: 'warning',
        findings: [alert],
        isSiteUnanswered: true,
      }),
    ).toBeUndefined();
    expect(
      getSignGuardFinding({
        confirmation: 'risk',
        hasRisk: true,
        status: 'critical',
        findings: [alert, finding('address', 'critical', 'Malicious address')],
        isSiteUnanswered: true,
      })?.kind,
    ).toBe('critical');
  });
});

describe('getSignGuardButtonTitle', () => {
  it('puts a short title on the button and keeps a long sentence for the details', () => {
    const short = getSignGuardFinding({
      confirmation: 'risk',
      hasRisk: true,
      status: 'warning',
      findings: [finding('a', 'warning', 'Review Permit authorization')],
    });
    const long = getSignGuardFinding({
      confirmation: 'risk',
      hasRisk: true,
      status: 'warning',
      findings: [
        finding(
          'b',
          'warning',
          'Malicious signatures can lead to asset loss. Make sure the dApp is trustworthy.',
        ),
      ],
    });
    expect(short && getSignGuardButtonTitle(short, 'Review required')).toBe(
      'Review Permit authorization',
    );
    expect(long && getSignGuardButtonTitle(long, 'Review required')).toBe(
      'Review required',
    );
  });
});

describe('getSignGuardAllowance', () => {
  const page = (
    hero: ISignatureConfirmPageModel['hero'],
  ): ISignatureConfirmPageModel => ({
    title: { source: 'client', key: 'approval' },
    hero,
    rows: [],
    recipients: [],
    more: [],
  });
  const approval = (
    fields: Partial<{
      isInfiniteAmount: boolean;
      amountParsed: string;
      balanceParsed: string;
    }>,
  ) =>
    ({
      kind: 'approval',
      approval: {
        token: { info: { symbol: 'USDC' } },
        isInfiniteAmount: false,
        amountParsed: '100',
        ...fields,
      },
    }) as unknown as ISignatureConfirmPageModel['hero'][number];

  it('counts any Permit, an unlimited or whole-balance approval, a whole collection and an unreadable call', () => {
    expect(
      getSignGuardAllowance({
        kind: 'message',
        pageModel: page([approval({ amountParsed: '1000' })]),
      }),
    ).toEqual({ kind: 'tokens', tokens: [{ symbol: 'USDC', amount: '1000' }] });
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([approval({ isInfiniteAmount: true })]),
      }),
    ).toEqual({ kind: 'tokens', tokens: [{ symbol: 'USDC' }] });
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([
          approval({ amountParsed: '50', balanceParsed: '50' }),
        ]),
      }),
    ).toEqual({ kind: 'tokens', tokens: [{ symbol: 'USDC', amount: '50' }] });
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([{ kind: 'collection', name: 'Azuki', revoke: false }]),
      }),
    ).toEqual({ kind: 'collection', name: 'Azuki' });
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([{ kind: 'unreadable' }]),
      }),
    ).toEqual({ kind: 'unreadable' });
  });

  it('names every token a batch hands over, in the order the page leads with them', () => {
    const token = (
      symbol: string,
      fields: { amountParsed?: string; balanceParsed: string; price: number },
    ) =>
      ({
        kind: 'approval',
        approval: {
          token: { info: { symbol }, price: fields.price },
          isInfiniteAmount: fields.amountParsed === undefined,
          isEditable: false,
          amountParsed: fields.amountParsed ?? '1e40',
          balanceParsed: fields.balanceParsed,
        },
      }) as unknown as ISignatureConfirmPageModel['hero'][number];
    expect(
      getSignGuardAllowance({
        kind: 'message',
        pageModel: page([
          token('USDC', { balanceParsed: '1', price: 1 }),
          // A Permit for nothing takes the power away, so it isn't named.
          token('DAI', { amountParsed: '0', balanceParsed: '5', price: 1 }),
          token('WETH', {
            amountParsed: '0.5',
            balanceParsed: '1',
            price: 3000,
          }),
          token('WBTC', { balanceParsed: '0.05', price: 96_000 }),
        ]),
      }),
    ).toEqual({
      kind: 'tokens',
      tokens: [
        { symbol: 'WBTC' },
        { symbol: 'WETH', amount: '0.5' },
        { symbol: 'USDC' },
      ],
    });
  });

  it('leaves a limited approval, a revoke and a send to confirm as usual', () => {
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([
          approval({ amountParsed: '10', balanceParsed: '50' }),
        ]),
      }),
    ).toBeUndefined();
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([{ kind: 'collection', name: 'Azuki', revoke: true }]),
      }),
    ).toBeUndefined();
    expect(
      getSignGuardAllowance({ kind: 'transaction', pageModel: undefined }),
    ).toBeUndefined();
  });

  it('leaves a Permit for nothing (a revoke) out', () => {
    expect(
      getSignGuardAllowance({
        kind: 'message',
        pageModel: page([approval({ amountParsed: '0' })]),
      }),
    ).toBeUndefined();
  });
});

describe('getSignGuardButtonTitle with a request-given name', () => {
  it('uses the name for a long title and keeps a short title as it is', () => {
    const lead = (title: string) => ({
      id: 'parser-alert',
      category: 'operation' as const,
      status: 'warning' as const,
      title,
    });
    expect(
      getSignGuardButtonTitle(
        {
          kind: 'warning',
          lead: lead(
            'High-risk operation: This transaction contains delegatecall, which could allow external code to control your wallet',
          ),
          findings: [],
          fallbackTitle: 'Risky operation',
        },
        'Review required',
      ),
    ).toBe('Risky operation');
    expect(
      getSignGuardButtonTitle(
        {
          kind: 'warning',
          lead: lead('Unusual call'),
          findings: [],
          fallbackTitle: 'Risky operation',
        },
        'Review required',
      ),
    ).toBe('Unusual call');
  });
});

describe('withAddressRisk', () => {
  it('names the flagged address and drops the bare call for a review', () => {
    const named = withAddressRisk(
      {
        kind: 'warning',
        lead: finding('tx-confirmation-required', 'warning', 'Review required'),
        findings: [
          finding('tx-confirmation-required', 'warning', 'Review required'),
          finding('parser-alert-0', 'warning', 'Sent to a new address'),
        ],
      },
      { title: 'Suspicious address' },
    );
    expect(named.lead).toEqual(
      finding(ADDRESS_RISK_FINDING_ID, 'warning', 'Suspicious address'),
    );
    expect(named.findings.map((item) => item.title)).toEqual([
      'Suspicious address',
      'Sent to a new address',
    ]);
    expect(getSignGuardButtonTitle(named, 'Review required')).toBe(
      'Suspicious address',
    );
  });
});
