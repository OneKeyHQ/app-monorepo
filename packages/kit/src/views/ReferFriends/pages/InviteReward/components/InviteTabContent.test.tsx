/**
 * @jest-environment jsdom
 */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ReferFriendsTestIDs } from '@onekeyhq/kit/src/views/ReferFriends/testIDs';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IInviteSummary } from '@onekeyhq/shared/src/referralCode/type';

import { InviteTabContent } from './InviteTabContent';

// Parity guard for the invite tab redesign: every entry point the previous
// invite page exposed must still be reachable and wired to the same action.

const mockCopyText = jest.fn();
const mockCopyUrl = jest.fn();
const mockShowReferralShareDialog = jest.fn();
const mockGetReferralShareCopy = jest.fn(
  (_intl: unknown, _inviteeRate?: string) => ({
    headlineId: 'headline',
    shareText: '',
  }),
);
const mockNavigateToYourReferred = jest.fn();
const mockNavigateToInviteCodes = jest.fn();
const mockNavigateToEditAddress = jest.fn();
const mockNavigateToRewardHistory = jest.fn();
const mockButtonClick = jest.fn<void, [unknown]>();
const mockNavigateToHardwareSalesReward = jest.fn();
const mockNavigateToPerpsReward = jest.fn();
const mockNavigateToSwapReward = jest.fn();
const mockNavigateToEarnReward = jest.fn();
let mockMd = false;

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  // description and renderTrigger are the visible slots of Empty and
  // Popover. The mock has to paint them or those surfaces disappear.
  const createComponent = (): unknown =>
    new Proxy(
      ({
        children,
        testID,
        onPress,
        renderTrigger,
        description,
      }: {
        children?: ReactNode;
        testID?: string;
        onPress?: (e: { stopPropagation: () => void }) => void;
        renderTrigger?: ReactNode;
        description?: ReactNode;
      }) =>
        React.createElement(
          'div',
          {
            'data-testid': testID,
            onClick: onPress
              ? (e: { stopPropagation: () => void }) => onPress(e)
              : undefined,
          },
          description,
          renderTrigger,
          children,
        ),
      {
        // Static members such as Badge.Text or Toast.success.
        get: (target, key) =>
          typeof key === 'string' && /^[A-Z]/.test(key) && !(key in target)
            ? createComponent()
            : target[key as 'name'],
      },
    );
  const hooks: Record<string, unknown> = {
    useMedia: () => ({ md: mockMd, gtMd: !mockMd }),
    useClipboard: () => ({ copyText: mockCopyText, copyUrl: mockCopyUrl }),
    usePageWidth: () => 393,
  };
  return new Proxy(
    {},
    {
      get: (_target, key: string) =>
        key === '__esModule' ? false : (hooks[key] ?? createComponent()),
    },
  );
});

jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    ui: {
      button: {
        click: (params: unknown) => mockButtonClick(params),
      },
    },
    referral: {
      page: {
        copyReferralCode: jest.fn(),
        shareReferralLink: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    testID,
    title,
    subtitle,
    children,
    onPress,
    renderItemText,
  }: {
    testID?: string;
    title?: string;
    subtitle?: ReactNode;
    children?: ReactNode;
    onPress?: () => void;
    renderItemText?: ReactNode;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {renderItemText ?? title}
      {subtitle}
      {children}
    </button>
  ),
}));

jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ format: (value: string) => value }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));

jest.mock('@onekeyhq/kit/src/components/InfoIcon', () => ({
  InfoIcon: ({ tooltip }: { tooltip: { title: string } }) => (
    <span data-testid={`info-${tooltip.title}`} />
  ),
}));

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/YourReferred/hooks',
  () => ({ useNavigateToYourReferred: () => mockNavigateToYourReferred }),
);
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/RewardDistributionHistory/hooks/useNavigateToRewardHistory',
  () => ({ useNavigateToRewardHistory: () => mockNavigateToRewardHistory }),
);
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/HardwareSalesReward/hooks/useNavigateToHardwareSalesReward',
  () => ({
    useNavigateToHardwareSalesReward: () => mockNavigateToHardwareSalesReward,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/PerpsReward/hooks/useNavigateToPerpsReward',
  () => ({ useNavigateToPerpsReward: () => mockNavigateToPerpsReward }),
);
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/SwapReward/hooks/useNavigateToSwapReward',
  () => ({ useNavigateToSwapReward: () => mockNavigateToSwapReward }),
);
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/EarnReward/hooks/useNavigateToEarnReward',
  () => ({ useNavigateToEarnReward: () => mockNavigateToEarnReward }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/components/ReferralShare',
  () => ({
    showReferralShareDialog: (data: unknown) => {
      mockShowReferralShareDialog(data);
    },
    getReferralShareCopy: (intl: unknown, inviteeRate?: string) =>
      mockGetReferralShareCopy(intl, inviteeRate),
  }),
);
jest.mock('./ReferralLinkDropdown', () => ({
  ReferralLinkDropdown: () => null,
}));
jest.mock('./SuspensionAlert', () => ({
  SuspensionAlert: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/InviteCodes/hooks/useNavigateToInviteCodes',
  () => ({ useNavigateToInviteCodes: () => mockNavigateToInviteCodes }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/ReferralLevel/hooks/useNavigateToReferralLevel',
  () => ({ useNavigateToReferralLevel: () => jest.fn() }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/pages/EditAddress/hooks/useNavigateToEditAddress',
  () => ({ useNavigateToEditAddress: () => mockNavigateToEditAddress }),
);

let mockRewardScopes: { subject: string; description: string }[] = [];
jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/hooks/useInviteRewardScopes',
  () => ({
    useInviteRewardScopes: () => mockRewardScopes,
  }),
);

jest.mock('./useInviteCardStyle', () => ({
  useInviteHomeCardStyle: () => ({}),
}));

const TOKEN = {
  networkId: 'evm--1',
  address: '0xusdc',
  logoURI: '',
  name: 'USD Coin',
  symbol: 'USDC',
};
const REWARD = [
  { token: TOKEN, amount: '10', fiatValue: '10', usdValue: '10' },
];

const SUMMARY = {
  inviteUrl: 'https://onekey.so/r/ABC123',
  inviteCode: 'ABC123',
  withdrawAddresses: [],
  enabledNetworks: ['evm--1'],
  rebateConfig: {
    level: 1,
    emoji: '',
    icon: '',
    rebate: 10,
    discount: 5,
    threshold: 0,
    thresholdFiatValue: '0',
    labelKey: '',
    label: 'Gold',
  },
  rebateLevels: [],
  cumulativeRewards: {
    distributed: '20',
    undistributed: '10',
    pending: '0',
    nextDistribution: '2026-11-01',
    token: TOKEN,
  },
  HardwareSales: {
    title: '',
    description: '',
    available: REWARD,
    pending: REWARD,
    nextStage: { isEnd: false, percent: '', amount: '', label: '' },
  },
  Perp: { title: '', description: '', available: REWARD },
  Onchain: { title: 'DeFi', description: '', available: REWARD, swap: REWARD },
} as unknown as IInviteSummary;

function renderTab(summaryInfo: IInviteSummary = SUMMARY) {
  return render(
    <InviteTabContent
      summaryInfo={summaryInfo}
      fetchSummaryInfo={jest.fn()}
      levelDetail={undefined}
    />,
  );
}

describe('InviteTabContent entry points', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMd = false;
    mockRewardScopes = [];
  });

  it('keeps the partner badge separate from the level and clears it when the plan is removed', () => {
    mockMd = true;
    const { rerender } = renderTab({
      ...SUMMARY,
      partnerPlan: { planId: 'test-plan' },
    });
    expect(
      screen.getByText(ETranslations.referral_partner_benefits__title),
    ).toBeTruthy();
    expect(
      screen.getByTestId(ReferFriendsTestIDs.inviteLevelPill).parentElement
        ?.textContent,
    ).not.toContain(ETranslations.referral_partner_benefits__title);
    rerender(
      <InviteTabContent
        summaryInfo={SUMMARY}
        fetchSummaryInfo={jest.fn()}
        levelDetail={undefined}
      />,
    );
    expect(
      screen.queryByText(ETranslations.referral_partner_benefits__title),
    ).toBeNull();
    expect(
      screen.getByTestId(ReferFriendsTestIDs.inviteLevelPill),
    ).toBeTruthy();
  });

  it('uses the effective invitee discount when opening the share card', () => {
    renderTab({
      ...SUMMARY,
      partnerPlan: { planId: 'test-plan' },
      configs: { HardwareSales: { status: 'ok', rebate: 50, discount: 8 } },
    });
    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.inviteShareCardBtn));
    expect(mockGetReferralShareCopy).toHaveBeenLastCalledWith(
      expect.anything(),
      '8%',
    );
  });

  it('copies the invite link and the invite code', () => {
    renderTab();

    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.copyLinkBtn));
    expect(mockCopyUrl).toHaveBeenCalledWith(SUMMARY.inviteUrl);

    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.inviteCodeLine));
    expect(mockCopyText).toHaveBeenCalledWith(SUMMARY.inviteCode);
  });

  it('copies the code and the link from their whole rows on compact', () => {
    mockMd = true;
    renderTab();

    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.inviteLinkRow));
    expect(mockCopyUrl).toHaveBeenCalledTimes(1);
    expect(mockCopyUrl).toHaveBeenCalledWith(SUMMARY.inviteUrl);

    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.inviteCodeRow));
    expect(mockCopyText).toHaveBeenCalledTimes(1);
    expect(mockCopyText).toHaveBeenCalledWith(SUMMARY.inviteCode);
  });

  it('opens the share card from the desktop invite card', () => {
    renderTab();

    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.inviteShareCardBtn));
    expect(mockShowReferralShareDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        inviteCode: SUMMARY.inviteCode,
        inviteUrl: SUMMARY.inviteUrl,
      }),
    );
  });

  it('keeps the share card on the footer on compact layouts', () => {
    mockMd = true;
    renderTab();

    expect(
      screen.queryByTestId(ReferFriendsTestIDs.inviteShareCardBtn),
    ).toBeNull();
  });

  it('opens the invite codes page from the code line', () => {
    renderTab();

    fireEvent.click(screen.getByTestId(ReferFriendsTestIDs.inviteManageCodes));
    expect(mockNavigateToInviteCodes).toHaveBeenCalled();
  });

  it.each([false, true])(
    'keeps referral list and reward history entries (compact: %s)',
    (md) => {
      mockMd = md;
      renderTab();

      fireEvent.click(
        screen.getByTestId(ReferFriendsTestIDs.inviteYourReferred),
      );
      expect(mockNavigateToYourReferred).toHaveBeenCalled();

      fireEvent.click(
        screen.getByTestId(ReferFriendsTestIDs.inviteRewardHistory),
      );
      // The payout history starts from the summary already loaded here.
      expect(mockNavigateToRewardHistory).toHaveBeenCalledWith({
        summaryInfo: SUMMARY,
      });
      // Tracked like the shared Button's clicks, keyed by testID.
      expect(mockButtonClick).toHaveBeenCalledWith({
        trackId: ReferFriendsTestIDs.inviteRewardHistory,
      });
    },
  );

  it('leaves the withdraw address to the reward history page', () => {
    renderTab();

    expect(
      screen.queryByTestId(ReferFriendsTestIDs.inviteWithdrawAddressRow),
    ).toBeNull();
  });

  it('edits the payout address straight from the desktop earnings card', () => {
    renderTab();

    fireEvent.click(
      screen.getByTestId(ReferFriendsTestIDs.invitePayoutAddress),
    );
    expect(mockNavigateToEditAddress).toHaveBeenCalledWith(
      expect.objectContaining({ enabledNetworks: SUMMARY.enabledNetworks }),
    );
    expect(mockNavigateToRewardHistory).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'asks for a missing payout address and leaves a set one to the payout history (compact: %s)',
    (md) => {
      mockMd = md;
      const { rerender } = renderTab();

      fireEvent.click(
        screen.getByTestId(ReferFriendsTestIDs.invitePayoutAddress),
      );
      expect(mockNavigateToEditAddress).toHaveBeenCalledTimes(1);

      rerender(
        <InviteTabContent
          summaryInfo={
            {
              ...SUMMARY,
              withdrawAddresses: [{ networkId: 'evm--1', address: '0xpayout' }],
            } as unknown as IInviteSummary
          }
          fetchSummaryInfo={jest.fn()}
          levelDetail={undefined}
        />,
      );
      expect(
        screen.queryByTestId(ReferFriendsTestIDs.invitePayoutAddress),
      ).toBeNull();
      expect(screen.queryByText('0xpayout')).toBeNull();
    },
  );

  it.each([false, true])(
    'opens each page from its card title (compact: %s)',
    (md) => {
      mockMd = md;
      renderTab();

      fireEvent.click(screen.getByText(ETranslations.referral_your_code));
      expect(mockNavigateToInviteCodes).toHaveBeenCalledTimes(1);
      // Desktop opens the referral list from the invite card title; compact
      // keeps a row under the code card, easier to spot than the headline.
      fireEvent.click(
        screen.getByText(
          md
            ? ETranslations.referral_referral_list
            : ETranslations.referral_home__title,
        ),
      );
      expect(mockNavigateToYourReferred).toHaveBeenCalledTimes(1);
      fireEvent.click(
        screen.getByText(ETranslations.referral_cumulative_rewards),
      );
      expect(mockNavigateToRewardHistory).toHaveBeenCalledTimes(1);
      // The code label and the code beside it do different things.
      expect(mockCopyText).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByTestId(
          md
            ? ReferFriendsTestIDs.inviteCodeRow
            : ReferFriendsTestIDs.inviteCodeLine,
        ),
      );
      expect(mockCopyText).toHaveBeenCalledWith(SUMMARY.inviteCode);
      expect(mockNavigateToInviteCodes).toHaveBeenCalledTimes(1);
      // The titles replace the separate links.
      expect(
        screen.queryByText(ETranslations.referral_manage_codes__action),
      ).toBeNull();
      expect(
        screen.queryAllByText(ETranslations.referral_referral_list),
      ).toHaveLength(md ? 1 : 0);
      expect(
        screen.queryByText(ETranslations.referral_payout_history__title),
      ).toBeNull();
    },
  );

  it('opens the compact page on the invite hero with the level', () => {
    mockMd = true;
    renderTab();

    expect(screen.getByText(ETranslations.referral_home__title)).toBeTruthy();
    expect(
      screen.getByTestId(ReferFriendsTestIDs.inviteLevelPill),
    ).toBeTruthy();
  });

  it('shows the hero as a still image on compact layouts', () => {
    mockMd = true;
    renderTab();

    expect(
      screen.getByTestId(ReferFriendsTestIDs.inviteHeroImage),
    ).toBeTruthy();
  });

  it.each([false, true])(
    'routes every reward row to its detail page (compact: %s)',
    (md) => {
      mockMd = md;
      renderTab();

      fireEvent.click(screen.getByText(ETranslations.referral_referred_type_3));
      fireEvent.click(screen.getByText(ETranslations.perps_perps));
      fireEvent.click(screen.getByText(ETranslations.global_swap));
      fireEvent.click(screen.getByText(ETranslations.referral_referred_type_2));

      expect(mockNavigateToHardwareSalesReward).toHaveBeenCalledTimes(1);
      expect(mockNavigateToPerpsReward).toHaveBeenCalledTimes(1);
      expect(mockNavigateToSwapReward).toHaveBeenCalledTimes(1);
      expect(mockNavigateToEarnReward).toHaveBeenCalledWith('DeFi');
    },
  );

  it('shows one empty state instead of empty product entries', () => {
    renderTab({
      ...SUMMARY,
      HardwareSales: { ...SUMMARY.HardwareSales, available: [], pending: [] },
      Perp: { ...SUMMARY.Perp, available: [] },
      Onchain: { ...SUMMARY.Onchain, available: [], swap: [] },
    } as unknown as IInviteSummary);

    expect(screen.queryByText(ETranslations.perps_perps)).toBeNull();
    expect(screen.queryByText(ETranslations.global_learn_more)).toBeNull();
  });

  it.each([false, true])(
    'shows server reward scope without opening the product (compact: %s)',
    (md) => {
      mockMd = md;
      mockRewardScopes = [
        { subject: 'Swap', description: 'Swap providers' },
        { subject: 'Earn', description: 'DeFi venues' },
      ];
      renderTab();

      // Swap and DeFi each carry scope copy.
      const scopeInfos = screen.getAllByTestId(
        ReferFriendsTestIDs.inviteRewardScopeInfo,
      );
      expect(scopeInfos).toHaveLength(2);

      for (const scopeInfo of scopeInfos) {
        fireEvent.click(scopeInfo);
      }
      expect(mockNavigateToSwapReward).not.toHaveBeenCalled();
      expect(mockNavigateToEarnReward).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'offers reward scope from the empty earnings card (compact: %s)',
    (md) => {
      mockMd = md;
      mockRewardScopes = [
        { subject: 'Swap', description: 'Swap providers' },
        { subject: 'Earn', description: 'DeFi venues' },
      ];
      renderTab({
        ...SUMMARY,
        HardwareSales: { ...SUMMARY.HardwareSales, available: [], pending: [] },
        Perp: { ...SUMMARY.Perp, available: [] },
        Onchain: { ...SUMMARY.Onchain, available: [], swap: [] },
      } as IInviteSummary);

      expect(
        screen.getByTestId(ReferFriendsTestIDs.inviteRewardScopeLearnMore),
      ).toBeTruthy();
      expect(screen.getByText(ETranslations.global_learn_more)).toBeTruthy();
      expect(screen.queryByText(ETranslations.global_swap)).toBeNull();
      expect(
        screen.queryByText(ETranslations.referral_referred_type_2),
      ).toBeNull();
    },
  );

  it('explains hardware pending rewards without repeating the payout date', () => {
    renderTab();

    expect(
      screen.getByTestId(`info-${ETranslations.referral_hw_pending_pop_title}`),
    ).toBeTruthy();
    expect(
      screen.queryByTestId(
        `info-${ETranslations.referral_hw_undistributed_pop_title}`,
      ),
    ).toBeNull();
  });
});
