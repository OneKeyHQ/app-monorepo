import {
  getSignGuardAllowance,
  getSignGuardButtonTitle,
  getSignGuardFinding,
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
    ).toEqual({ kind: 'tokens', symbol: 'USDC', amount: '1000' });
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([approval({ isInfiniteAmount: true })]),
      }),
    ).toEqual({ kind: 'tokens', symbol: 'USDC' });
    expect(
      getSignGuardAllowance({
        kind: 'transaction',
        pageModel: page([
          approval({ amountParsed: '50', balanceParsed: '50' }),
        ]),
      }),
    ).toEqual({ kind: 'tokens', symbol: 'USDC', amount: '50' });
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
});
