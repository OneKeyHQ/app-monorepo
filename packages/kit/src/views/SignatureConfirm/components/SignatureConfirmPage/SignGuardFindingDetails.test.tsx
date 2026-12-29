/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';
import type { IHostSecurity } from '@onekeyhq/shared/types/discovery';
import type { ITransactionSecurityCheckResult } from '@onekeyhq/shared/types/transactionSecurity';

import {
  getSignGuardSourceName,
  sortSignGuardSources,
  useSignGuardFindingDetails,
} from './SignGuardFindingDetails';

import type { ISignGuardLine, ISignGuardVerdict } from './signGuardVerdict';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    role,
    'aria-label': label,
    testID,
    onPress,
    children,
  }: {
    role?: string;
    'aria-label'?: string;
    testID?: string;
    onPress?: () => void;
    children?: ReactNode;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- The role comes from the press props.
    <div
      role={role}
      aria-label={label}
      data-testid={testID}
      onClick={onPress}
      onKeyDown={onPress ? () => onPress() : undefined}
    >
      {children}
    </div>
  );
  return {
    Button: ({
      testID,
      disabled,
      onPress,
      children,
    }: {
      testID?: string;
      disabled?: boolean;
      onPress?: () => void;
      children?: ReactNode;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Icon: () => null,
    NATIVE_HIT_SLOP: {},
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Spinner: () => <span>spinning</span>,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({
  CONFIRM_HAIRLINE: {},
  CONFIRM_WIDE_LINE: {},
  useIsConfirmWide: () => false,
}));
jest.mock('./SignatureConfirmRow', () => ({
  SignatureConfirmLabelColumn: ({ children }: { children: ReactNode }) =>
    children,
  SignatureConfirmRow: ({
    label,
    children,
  }: {
    label: string;
    children: ReactNode;
  }) => (
    <div data-testid="source-row">
      {label}: {children}
    </div>
  ),
  SignatureConfirmValueText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  getSignatureConfirmPressProps: (onPress: () => void) => ({
    role: 'button',
    onPress,
  }),
}));
// What the address text's own module loads besides.
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('./SignatureConfirmValues', () => {
  const { WarnedAddressesProvider, useIsFlaggedAddress } = jest.requireActual<
    typeof import('./SignatureConfirmValues')
  >('./SignatureConfirmValues');
  return {
    WarnedAddressesProvider,
    AddressText: ({ address }: { address: string }) => (
      <span data-flagged={useIsFlaggedAddress(address)}>{address}</span>
    ),
  };
});

const { High, Medium, Security, Unknown } = EHostSecurityLevel;

const SITE_LINE: ISignGuardLine = {
  id: 'site-high',
  tone: 'critical',
  title: 'Malicious site',
  reason: 'Flagged by several sources.',
} as ISignGuardLine;
const FAILED_LINE: ISignGuardLine = {
  id: 'tx-security-check-failed',
  tone: 'neutral',
  title: "Couldn't check this transaction",
} as ISignGuardLine;

function site(sources: IHostSecurity['checkSources']): IHostSecurity {
  return {
    host: 'example.org',
    level: High,
    attackTypes: [],
    phishingSite: true,
    checkSources: sources,
    alert: 'Malicious site detected',
    detail: { title: 'Malicious site', content: 'Flagged by several sources.' },
    projectName: '',
    createdAt: '',
  } as IHostSecurity;
}

const PRIME: ITransactionSecurityCheckResult = {
  level: High,
  detail: {
    code: 'known_malicious_interaction',
    title: 'Address flagged',
    content: 'An address in this transaction is associated with risk.',
    features: [
      {
        level: High,
        code: 'known_drainer',
        title: 'Spender has drained other wallets',
        content: 'Tokens approved to this address were taken within minutes.',
        address: '0x000000000022d473030f116ddee9f6b43ac78ba3',
      },
    ],
  },
} as ITransactionSecurityCheckResult;
const PRIME_LINE: ISignGuardLine = {
  id: 'tx-security-known_malicious_interaction',
  tone: 'critical',
  title: 'Address flagged',
} as ISignGuardLine;

function Harness({
  lines,
  urlSecurityInfo,
  transactionSecurityInfo,
  onRetry,
  isRetrying = false,
}: {
  lines: ISignGuardLine[];
  urlSecurityInfo?: IHostSecurity;
  transactionSecurityInfo?: ITransactionSecurityCheckResult;
  onRetry?: () => void;
  isRetrying?: boolean;
}) {
  const details = useSignGuardFindingDetails({
    host: 'example.org',
    verdict: { lines } as ISignGuardVerdict,
    urlSecurityInfo,
    transactionSecurityInfo,
    onRetry,
    isRetrying,
  });
  return (
    <>
      <div data-testid="title">{details.pushedPage?.title ?? ''}</div>
      {details.page ?? details.renderLines(lines)}
      {details.pushedPage ? (
        <button type="button" onClick={details.pushedPage.onBack}>
          back
        </button>
      ) : null}
    </>
  );
}

describe('sortSignGuardSources', () => {
  it('puts the services that flagged the site first, worst first', () => {
    expect(
      sortSignGuardSources([
        { name: 'scam-sniffer', riskLevel: Unknown },
        { name: 'goplus', riskLevel: Medium },
        { name: 'blockaid', riskLevel: High },
        { name: 'other', riskLevel: Security },
      ]).map(({ name }) => name),
    ).toEqual(['blockaid', 'goplus', 'other', 'scam-sniffer']);
  });

  it('names the services as they write themselves', () => {
    expect(getSignGuardSourceName('scam-sniffer')).toBe('Scam Sniffer');
    expect(getSignGuardSourceName('goplus')).toBe('GoPlus');
    expect(getSignGuardSourceName('new-service')).toBe('New Service');
  });
});

describe('useSignGuardFindingDetails', () => {
  it("opens a flagged site's line on each service's answer, and goes back", () => {
    render(
      <Harness
        lines={[SITE_LINE]}
        urlSecurityInfo={site([
          { name: 'scam-sniffer', riskLevel: Unknown },
          { name: 'goplus', riskLevel: High },
          { name: 'blockaid', riskLevel: High },
        ])}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByTestId('title').textContent).toBe('example.org');
    expect(
      screen.getAllByTestId('source-row').map((row) => row.textContent),
    ).toEqual([
      `GoPlus: ${ETranslations.global_malicious}`,
      `Blockaid: ${ETranslations.global_malicious}`,
      `Scam Sniffer: ${ETranslations.sign_guard_source_no_record__title}`,
    ]);
    fireEvent.click(screen.getByText('back'));
    expect(screen.queryByTestId('sign-guard-site-details')).toBeNull();
  });

  it('leaves a site no service flagged without anything to open', () => {
    render(
      <Harness
        lines={[SITE_LINE]}
        urlSecurityInfo={site([
          { name: 'goplus', riskLevel: Unknown },
          { name: 'blockaid', riskLevel: Unknown },
        ])}
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the ends of an address plain wherever one of the findings warns about it', () => {
    const risky = `0x${'a'.repeat(40)}`;
    const doubtful = `0x${'b'.repeat(40)}`;
    const fine = `0x${'c'.repeat(40)}`;
    const features = [
      { level: High, address: risky },
      // The same address again, under a finding that doesn't warn.
      { level: Security, address: risky },
      { level: Medium, address: doubtful },
      { level: Security, address: fine },
      { level: Unknown, address: fine },
    ].map((feature, index) => ({ ...feature, code: `finding-${index}` }));
    render(
      <Harness
        lines={[PRIME_LINE]}
        transactionSecurityInfo={{
          ...PRIME,
          detail: { ...PRIME.detail, features },
        }}
      />,
    );
    fireEvent.click(screen.getByText('Address flagged'));
    const marks = (address: string) =>
      screen.getAllByText(address).map((node) => node.dataset.flagged);
    expect(marks(risky)).toEqual(['true', 'true']);
    expect(marks(doubtful)).toEqual(['true']);
    expect(marks(fine)).toEqual(['false', 'false']);
  });

  it("opens Prime's line on each thing it found, with its address", () => {
    render(<Harness lines={[PRIME_LINE]} transactionSecurityInfo={PRIME} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByTestId('title').textContent).toBe(
      ETranslations.prime_feature_transaction_security_check__title,
    );
    expect(screen.getByText('Spender has drained other wallets')).toBeTruthy();
    // Its ends aren't green, which beside the warning would read as cleared.
    expect(
      screen.getByText('0x000000000022d473030f116ddee9f6b43ac78ba3').dataset
        .flagged,
    ).toBe('true');
  });

  it('runs a failed check again from its line, and waits while it runs', () => {
    const onRetry = jest.fn<void, []>();
    const { rerender } = render(
      <Harness lines={[FAILED_LINE]} onRetry={onRetry} />,
    );
    fireEvent.click(screen.getByTestId('sign-guard-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(<Harness lines={[FAILED_LINE]} onRetry={onRetry} isRetrying />);
    const retry = screen.getByTestId('sign-guard-retry') as HTMLButtonElement;
    expect(retry.disabled).toBe(true);
    expect(screen.getByText('spinning')).toBeTruthy();
  });
});
