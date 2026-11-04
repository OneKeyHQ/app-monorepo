import {
  getSignGuardButtonTitle,
  getSignGuardFinding,
} from './signGuardFinding';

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
