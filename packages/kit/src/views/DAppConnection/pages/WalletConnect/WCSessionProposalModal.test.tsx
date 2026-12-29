/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import SessionProposalModal from './WCSessionProposalModal';

import type { Verify } from '@walletconnect/types';

const url = 'https://swap.example:8443/path?query=ignored#hash';
let mockUrl: string;
let mockVerified: Verify.Context['verified'] | undefined;
let mockLevel: EHostSecurityLevel | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { host: string }) =>
      values ? `${id} ${values.host}` : id,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Page: {
    Header: () => null,
    Body: ({ children }: PropsWithChildren) => children,
    Footer: () => null,
  },
  Notice: ({ title, type }: { title: string; type: string }) => (
    <span data-testid={type}>{title}</span>
  ),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceWalletConnect: {} },
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappQuery', () => () => ({
  proposal: {
    params: { proposer: { metadata: { url: mockUrl, name: 'Claimed name' } } },
    verifyContext: mockVerified && { verified: mockVerified },
  },
}));
jest.mock(
  '../DappOpenModalPage',
  () =>
    ({ children }: PropsWithChildren) =>
      children,
);
jest.mock('../../hooks/useRiskDetection', () => ({
  useRiskDetection: () => ({
    urlSecurityInfo: mockLevel && { level: mockLevel },
  }),
}));
jest.mock('../../components/DAppAccountList', () => ({}));
jest.mock('../../components/DAppRequestContent', () => ({
  DAppRequestedPermissionContent: () => null,
}));
jest.mock('../../components/DAppRequestLayout', () => ({
  DAppRequestFooter: () => null,
  DAppRequestLayout: ({
    origin,
    children,
  }: PropsWithChildren<{ origin: string }>) => (
    <>
      <span data-testid="site">{origin}</span>
      {children}
    </>
  ),
}));

describe('WalletConnect proposal site warning', () => {
  beforeEach(() => {
    mockUrl = url;
    mockLevel = EHostSecurityLevel.Unknown;
    mockVerified = { validation: 'UNKNOWN', origin: url, verifyUrl: '' };
  });

  it('shows only the claimed host and port in a warning, separate from site identity', () => {
    render(<SessionProposalModal />);
    expect(screen.getByTestId('site').textContent).toBe('');
    expect(screen.getByTestId('warning').textContent).toBe(
      `${ETranslations.sign_guard_site_not_verified__title} swap.example:8443`,
    );
  });

  it.each(['VALID', 'INVALID'] as const)(
    'keeps the SDK origin on %s',
    (validation) => {
      const origin =
        validation === 'VALID'
          ? 'https://swap.example:8443'
          : 'https://other.example';
      mockVerified = { validation, origin, verifyUrl: '' };
      render(<SessionProposalModal />);
      expect(screen.getByTestId('site').textContent).toBe(origin);
      expect(screen.queryByTestId('warning')).toBeNull();
    },
  );

  it.each([undefined, EHostSecurityLevel.High, EHostSecurityLevel.Medium])(
    'does not add the claim while risk is pending or elevated (%s)',
    (level) => {
      mockLevel = level;
      render(<SessionProposalModal />);
      expect(screen.queryByTestId('warning')).toBeNull();
    },
  );

  it.each([
    undefined,
    { validation: 'UNKNOWN', origin: url, verifyUrl: '', isScam: true },
    { validation: 'UNKNOWN', origin: 'https://other.example', verifyUrl: '' },
    { validation: 'INVALID', origin: url, verifyUrl: '' },
    { validation: 'VALID', origin: '', verifyUrl: '' },
  ] as const)(
    'ignores a missing, conflicting or unsafe context (%j)',
    (verified) => {
      mockVerified = verified;
      render(<SessionProposalModal />);
      expect(screen.getByTestId('site').textContent).toBe('');
      expect(screen.queryByTestId('warning')).toBeNull();
    },
  );

  it.each([
    'not a URL',
    'data:text/plain,site',
    'https://trusted.example@other.example',
    'https://xn--bcher-kva.example',
  ])('omits ambiguous or unsupported claims (%s)', (claim) => {
    mockUrl = claim;
    mockVerified = { validation: 'UNKNOWN', origin: claim, verifyUrl: '' };
    render(<SessionProposalModal />);
    expect(screen.queryByTestId('warning')).toBeNull();
  });
});
