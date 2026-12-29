/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';

import { PrimeGiftClaimContent, PrimeGiftClaimView } from './PrimeGiftViews';

const mockCopyText = jest.fn();
const messages: Record<string, string> = enMessages;

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual('react') as typeof import('react');
  function Container({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) {
    return React.createElement('div', { 'data-testid': testID }, children);
  }
  return {
    NoticeGroup: Container,
    Notice: ({
      title,
      description,
      testID,
    }: {
      title?: ReactNode;
      description?: ReactNode;
      testID?: string;
    }) =>
      React.createElement('div', { 'data-testid': testID }, title, description),
    Button: ({
      children,
      disabled,
      onPress,
      testID,
      'aria-expanded': ariaExpanded,
    }: {
      children?: ReactNode;
      disabled?: boolean;
      onPress?: () => void;
      testID?: string;
      'aria-expanded'?: boolean;
    }) =>
      React.createElement(
        'button',
        {
          'data-testid': testID,
          disabled,
          onClick: disabled ? undefined : onPress,
          type: 'button',
          'aria-expanded': ariaExpanded,
        },
        children,
      ),
    Dialog: { show: jest.fn() },
    Icon: () => null,
    LottieView: () => null,
    Page: Object.assign(Container, {
      Footer: Container,
      FooterActions: Container,
    }),
    ScrollView: Container,
    SizableText: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => React.createElement('span', { 'data-testid': testID }, children),
    Stack: Container,
    XStack: ({
      children,
      testID,
      role,
      onPress,
      onKeyDown,
      tabIndex,
      'aria-checked': ariaChecked,
    }: {
      children?: ReactNode;
      testID?: string;
      role?: string;
      onPress?: () => void;
      onKeyDown?: (event: { key: string; preventDefault: () => void }) => void;
      tabIndex?: number;
      'aria-checked'?: boolean;
    }) =>
      React.createElement(
        'div',
        {
          'data-testid': testID,
          role,
          'aria-checked': ariaChecked,
          onClick: onPress,
          onKeyDown,
          tabIndex,
        },
        children,
      ),
    YStack: Container,
    useClipboard: () => ({ copyText: mockCopyText }),
    useThemeName: () => 'light',
  };
});

jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    ListItem: ({
      children,
      subtitle,
      testID,
      title,
    }: {
      children?: ReactNode;
      subtitle?: ReactNode;
      testID?: string;
      title?: ReactNode;
    }) =>
      React.createElement(
        'div',
        { 'data-testid': testID },
        title,
        subtitle,
        children,
      ),
  };
});

jest.mock('../pages/PrimeDashboard/PrimeBenefitsList', () => ({
  PrimeBenefitsItem: () => null,
}));
jest.mock('../pages/PrimeFeatures/primeFeatureIntroUtils', () => ({
  PRIME_FEATURE_INTROS: [],
}));
jest.mock('./PrimeDarkDialogContainer', () => ({
  PrimeDarkDialogContainer: () => null,
}));
jest.mock('./PrimeGiftCampaignBanner', () => ({
  PrimeGiftCampaignBanner: () => null,
}));

function renderContent(
  props: Partial<Parameters<typeof PrimeGiftClaimContent>[0]> = {},
) {
  const onViewCode = jest.fn();
  const onCopyCode = jest.fn();
  const view = render(
    <IntlProvider locale="en" messages={messages}>
      <PrimeGiftClaimContent
        deviceModelName="OneKey Pro 2"
        eligibilityStatus="Redemption code received"
        isEligible
        isAccountReady
        isDeviceVerified
        accountName="ada@example.com"
        giftMonths={6}
        onViewCode={onViewCode}
        onCopyCode={onCopyCode}
        {...props}
      />
    </IntlProvider>,
  );
  return { ...view, onViewCode, onCopyCode };
}

describe('PrimeGiftClaimContent redemption code', () => {
  beforeEach(() => {
    mockCopyText.mockClear();
  });

  it('keeps the code collapsed until viewed, copies it, and stays open', () => {
    const { rerender, onViewCode, onCopyCode } = renderContent({
      redemptionCode: undefined,
      isEligible: false,
      isDeviceVerified: false,
      eligibilityStatus: 'Confirmed after device verification',
    });
    expect(screen.queryByTestId('prime-gift-view-code')).toBeNull();
    rerender(
      <IntlProvider locale="en" messages={messages}>
        <PrimeGiftClaimContent
          deviceModelName="OneKey Pro 2"
          eligibilityStatus="Redemption code received"
          isEligible
          isAccountReady
          isDeviceVerified
          accountName="ada@example.com"
          giftMonths={6}
          redemptionCode="OKP-GIFT-CODE"
          onViewCode={onViewCode}
          onCopyCode={onCopyCode}
        />
      </IntlProvider>,
    );
    const toggle = screen.getByTestId('prime-gift-view-code');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('prime-gift-redemption-code')).toBeNull();
    fireEvent.click(toggle);
    expect(
      screen.getByTestId('prime-gift-view-code').getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByTestId('prime-gift-redemption-code').textContent).toBe(
      'OKP-GIFT-CODE',
    );
    expect(onViewCode).toHaveBeenCalledTimes(1);
    expect(onViewCode.mock.calls[0]).toEqual([]);

    fireEvent.click(screen.getByTestId('prime-gift-copy-code'));
    expect(mockCopyText).toHaveBeenCalledWith('OKP-GIFT-CODE');
    expect(onCopyCode).toHaveBeenCalledTimes(1);
    expect(onCopyCode.mock.calls[0]).toEqual([]);
    expect(screen.getByTestId('prime-gift-redemption-code').textContent).toBe(
      'OKP-GIFT-CODE',
    );
    expect(
      screen.getByTestId('prime-gift-view-code').getAttribute('aria-expanded'),
    ).toBe('true');

    fireEvent.click(screen.getByTestId('prime-gift-view-code'));
    expect(screen.queryByTestId('prime-gift-redemption-code')).toBeNull();
    expect(
      screen.getByTestId('prime-gift-view-code').getAttribute('aria-expanded'),
    ).toBe('false');
    expect(onViewCode).toHaveBeenCalledTimes(1);
  });
});

describe('PrimeGiftClaimContent account logout', () => {
  const claimProps = {
    deviceModelName: 'OneKey Pro 2',
    eligibilityStatus: 'Redemption code received',
    isEligible: true,
    isAccountReady: true,
    accountName: 'ada@example.com',
  };

  it('logs out a signed-in account', () => {
    const onLogout = jest.fn();
    renderContent({ onLogout });
    fireEvent.click(screen.getByTestId('prime-gift-logout'));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('prime-gift-logout').textContent).toBe(
      messages['prime.log_out'],
    );
  });

  it('hides logout until an account is ready', () => {
    renderContent({
      onLogout: jest.fn(),
      isAccountReady: false,
      accountName: undefined,
    });
    expect(screen.queryByTestId('prime-gift-logout')).toBeNull();
  });

  it('keeps logout unavailable while the claim view is processing', () => {
    const onLogout = jest.fn();
    render(
      <IntlProvider locale="en" messages={messages}>
        <PrimeGiftClaimView
          {...claimProps}
          onLogout={onLogout}
          primaryLabel="Claim"
          isProcessing
          onSubmit={() => undefined}
        />
      </IntlProvider>,
    );
    const logout = screen.getByTestId('prime-gift-logout');
    expect((logout as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(logout);
    expect(onLogout).not.toHaveBeenCalled();
  });
});

describe('PrimeGiftClaimContent claim-source question', () => {
  const options = ['x', 'friend', 'other'] as const;

  it('asks for a channel after verification and hides the code until answered', () => {
    const onSelect = jest.fn();
    const { rerender } = renderContent({
      redemptionCode: 'OKP-GIFT-CODE',
      claimSource: {
        options: [...options],
        isQuestionVisible: true,
        onSelect,
      },
    });
    expect(screen.getByTestId('prime-gift-check-claim').textContent).toContain(
      messages.prime_gift_claim_source_question__title,
    );
    expect(
      screen
        .getAllByRole('radio')
        .map((option) => option.getAttribute('data-testid')),
    ).toEqual([
      'prime-gift-claim-source-x',
      'prime-gift-claim-source-friend',
      'prime-gift-claim-source-other',
    ]);
    expect(screen.queryByTestId('prime-gift-view-code')).toBeNull();
    fireEvent.click(screen.getByTestId('prime-gift-claim-source-friend'));
    expect(onSelect).toHaveBeenCalledWith('friend');

    rerender(
      <IntlProvider locale="en" messages={messages}>
        <PrimeGiftClaimContent
          deviceModelName="OneKey Pro 2"
          eligibilityStatus="Redemption code received"
          isEligible
          isAccountReady
          isDeviceVerified
          redemptionCode="OKP-GIFT-CODE"
          claimSource={{
            options: [...options],
            selected: 'friend',
            isQuestionVisible: true,
            onSelect,
          }}
        />
      </IntlProvider>,
    );
    expect(
      screen
        .getByTestId('prime-gift-claim-source-friend')
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByTestId('prime-gift-view-code')).toBeTruthy();
  });

  it('selects an option from the keyboard on web', () => {
    const onSelect = jest.fn();
    renderContent({
      redemptionCode: 'OKP-GIFT-CODE',
      claimSource: {
        options: [...options],
        isQuestionVisible: true,
        onSelect,
      },
    });
    const option = screen.getByTestId('prime-gift-claim-source-friend');
    expect(option.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(option, { key: 'Enter' });
    fireEvent.keyDown(screen.getByTestId('prime-gift-claim-source-x'), {
      key: ' ',
    });
    fireEvent.keyDown(option, { key: 'Tab' });
    expect(onSelect.mock.calls).toEqual([['friend'], ['x']]);
  });

  it('shows the pending hint before verification and no options', () => {
    renderContent({
      isDeviceVerified: false,
      isEligible: false,
      claimSource: {
        options: [...options],
        isQuestionVisible: false,
        onSelect: jest.fn(),
      },
    });
    expect(screen.getByTestId('prime-gift-check-claim').textContent).toContain(
      messages.prime_gift_claim_source_pending__desc,
    );
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('does not promise a question before verification when this account already answered', () => {
    renderContent({
      isDeviceVerified: false,
      isEligible: false,
      claimSource: {
        options: [...options],
        isQuestionVisible: false,
        hasStoredAnswer: true,
        onSelect: jest.fn(),
      },
    });
    const step = screen.getByTestId('prime-gift-check-claim').textContent;
    expect(step).toContain(messages.prime_gift_eligibility_pending__desc);
    expect(step).not.toContain(messages.prime_gift_claim_source_pending__desc);
  });

  it('shows the ineligible reason on the verify step and keeps step 3 closed', () => {
    renderContent({
      isEligible: false,
      eligibilityStatus: 'Claimed',
      redemptionCode: undefined,
      claimSource: {
        options: [...options],
        isQuestionVisible: false,
        onSelect: jest.fn(),
      },
    });
    expect(screen.getByTestId('prime-gift-check-device').textContent).toContain(
      'Claimed',
    );
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByTestId('prime-gift-view-code')).toBeNull();
  });

  it('skips the question when this OneKey ID already answered', () => {
    renderContent({
      redemptionCode: 'OKP-GIFT-CODE',
      claimSource: {
        options: [...options],
        isQuestionVisible: false,
        onSelect: jest.fn(),
      },
    });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByTestId('prime-gift-view-code')).toBeTruthy();
  });

  it('renders the required-answer hint above the primary action', () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <PrimeGiftClaimView
          deviceModelName="OneKey Pro 2"
          eligibilityStatus="Redemption code received"
          isEligible
          isAccountReady
          primaryLabel="Claim"
          isProcessing={false}
          onSubmit={() => undefined}
          hint={messages.prime_gift_claim_source_required__msg}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId('prime-gift-claim-hint').textContent).toBe(
      messages.prime_gift_claim_source_required__msg,
    );
  });
});
