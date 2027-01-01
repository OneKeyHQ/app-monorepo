import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useIsFocused, useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import {
  Page,
  SizableText,
  YStack,
  useInModalDialog,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IPageNavigationProp } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorProvider';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { ITronRewardCardState } from '@onekeyhq/kit/src/views/RewardCenter/pages/RewardCenter';
import { TronRewardCenterContent } from '@onekeyhq/kit/src/views/RewardCenter/pages/RewardCenter';
import { useSettingsPageStyle } from '@onekeyhq/kit/src/views/Setting/pages/Tab/useSettingsPageStyle';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IModalRewardCenterParamList,
  ISubsidyBenefit,
} from '@onekeyhq/shared/src/routes';
import { EModalRewardCenterRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { subsidyModalSize } from '../../router/subsidyModalSize';

import { MultichainBenefitCard, TronBenefitCard } from './BenefitCard';
import { DesktopSubsidyLayout } from './DesktopSubsidyLayout';
import { MobileSubsidyLayout } from './MobileSubsidyLayout';
import { MultichainDetails, multichainBenefit } from './MultichainDetails';
import {
  useLoadingClaimDetails,
  useSubsidyPanels,
  useSubsidySignIn,
} from './subsidyCenterHooks';
import { SubsidyFAQ } from './SubsidyFAQ';
import {
  DesktopGuestLayout,
  GuestSignInCard,
  TronGuestDetails,
} from './SubsidyGuest';
import {
  SubsidyRecentRecords,
  SubsidyRecordsPaged,
  SubsidySummaryIssue,
  subsidyRecordsCopy,
} from './SubsidyRecords';
import { SUBSIDY_RECENT_RECORD_LIMIT } from './subsidyRecordUtils';
import {
  SubsidySummaryHero,
  SubsidySummaryStats,
  SubsidyTotalAmount,
  summaryCopy,
} from './SubsidySummary';
import { TronClaimView, subsidyDialogProps } from './TronClaimDialog';
import {
  getSubsidyMemberId,
  refreshSubsidyRecords,
  useSubsidyIdentity,
  useSubsidyRecentHistory,
  useSubsidySummary,
} from './useSubsidyRecords';

import type { ISubsidyPanel } from './DesktopSubsidyLayout';
import type { RouteProp } from '@react-navigation/core';

function SubsidyCenter() {
  const intl = useIntl();
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalRewardCenterParamList>>();
  const { params: routeParams } =
    useRoute<
      RouteProp<
        IModalRewardCenterParamList,
        EModalRewardCenterRoutes.RewardCenter
      >
    >();
  const { isLoggedIn, loginPending, showLogin } = useSubsidySignIn();
  const identity = useSubsidyIdentity();
  const { gtMd } = useMedia();
  const wide = Boolean(
    gtMd &&
    (platformEnv.isDesktop || platformEnv.isWeb || platformEnv.isExtension),
  );
  // The auth atom updates before the login dialog has finished closing.
  const signedIn = isLoggedIn && !(wide && loginPending);
  // False while the full record list covers this page.
  const isFocused = useIsFocused();
  const summaryQuery = useSubsidySummary(identity);
  // The wide page takes only the record count from the recent records; the
  // narrow one lists them.
  const historyQuery = useSubsidyRecentHistory(identity, {
    isShown: !wide && isFocused,
  });
  // Records in the 90-day window: a number, or unknown while loading or when
  // the server could not count them (then the count is simply not shown).
  const recordTotal =
    typeof historyQuery.data?.total === 'number'
      ? historyQuery.data.total
      : undefined;
  const hasMoreRecords =
    recordTotal === undefined
      ? Boolean(historyQuery.data?.hasMore)
      : recordTotal > SUBSIDY_RECENT_RECORD_LIMIT;
  const desktopGuest = wide && !signedIn;
  // The wide layout unmounts when the window narrows. Keep the preview
  // for this guest session so widening the window restores it.
  const [guestBenefit, setGuestBenefit] = useState<ISubsidyBenefit>();
  useEffect(() => {
    if (signedIn) setGuestBenefit(undefined);
  }, [signedIn]);
  const { pageBackgroundColor, headerStyle, headerBackgroundColor } =
    useSettingsPageStyle(wide && signedIn);
  // The TRON energy entries that predate the subsidy center (wallet "More",
  // transaction confirmation) open this page for one account. They expect the
  // claim itself, so the page opens straight into it.
  const opensTronClaim = Boolean(
    routeParams?.accountId && routeParams?.networkId,
  );
  const {
    activePanel,
    setPanel,
    resumeAfterLogin,
    openTron,
    handlePageMounted,
    claimDialog,
  } = useSubsidyPanels({
    wide,
    opensTronClaim,
    canResume: signedIn && isFocused,
  });
  const {
    activeAccount: { account, network, wallet },
  } = useActiveAccount({ num: 0 });
  const dialog = useInModalDialog();
  // The dialog already clears the home indicator, including its native
  // fallback when a modal reports zero. Only reduce the extra footer padding.
  const { bottom } = useSafeAreaInsets();
  const bottomInset =
    bottom ||
    (subsidyDialogProps.useInitialSafeAreaBottomInsetFallback
      ? initialWindowMetrics?.insets.bottom
      : 0);
  // A claim or redemption adds a record and can change the totals: the
  // summary, the recent records and an open record list of the member it was
  // issued to reload. The request can outlive this page and the session, so
  // the member is bound into the callback the request starts with, not read
  // when it completes.
  const handleIssued = useCallback(
    () => refreshSubsidyRecords(identity),
    [identity],
  );
  const loadingClaimDetails = useLoadingClaimDetails(
    routeParams?.networkId || network?.id,
  );

  if (desktopGuest) {
    return (
      <Page onMounted={handlePageMounted}>
        <DesktopGuestLayout
          benefit={guestBenefit}
          onBenefitChange={setGuestBenefit}
          onSignIn={() =>
            showLogin(
              guestBenefit ? () => resumeAfterLogin(guestBenefit) : undefined,
            )
          }
        />
      </Page>
    );
  }

  // The blocks below are built once; the wide and the narrow page only
  // arrange them.
  const multichainTitle = intl.formatMessage({ id: multichainBenefit.title });
  const multichainDetails = <MultichainDetails />;
  const faq = <SubsidyFAQ alignChevronToEdge={!wide} />;
  const totalLabel = intl.formatMessage({ id: summaryCopy.totalLabel });
  // Desktop and web show no counts, only the retry when the totals failed.
  const summaryStats =
    platformEnv.isDesktop || platformEnv.isWeb ? (
      <SubsidySummaryIssue compact={wide} query={summaryQuery} />
    ) : (
      <SubsidySummaryStats compact={wide} query={summaryQuery} />
    );
  const benefitsTitle = signedIn
    ? intl.formatMessage({ id: ETranslations.subsidy_my_benefits__title })
    : intl.formatMessage({ id: ETranslations.subsidy_available__title });
  // Only the signed-in wide page has a panel to mark as selected.
  const isSelected = (panel: ISubsidyPanel) =>
    wide && signedIn ? activePanel === panel : undefined;

  const handleBenefitPress = (benefit: ISubsidyBenefit) => {
    const isTron = benefit === 'tron';
    if (isTron && signedIn) {
      openTron();
      return;
    }
    if (wide) {
      setPanel(benefit);
      return;
    }
    const detailsDialog = dialog.show({
      title: isTron
        ? intl.formatMessage({ id: ETranslations.subsidy_tron_energy__title })
        : multichainTitle,
      ...subsidyDialogProps,
      footerProps: bottomInset ? { pb: '$2' } : undefined,
      onConfirmText: intl.formatMessage({
        id: signedIn
          ? ETranslations.global_got_it
          : ETranslations.sign_in_to_onekey_id__title,
      }),
      onConfirm: async ({ preventClose }) => {
        if (!signedIn) {
          preventClose();
          await detailsDialog.close();
          await showLogin(isTron ? () => resumeAfterLogin('tron') : undefined);
        }
      },
      renderContent: isTron ? <TronGuestDetails /> : multichainDetails,
    });
  };
  const multichainCard = (
    <MultichainBenefitCard
      wide={wide}
      signedIn={signedIn}
      selected={isSelected('multichain')}
      onPress={() => handleBenefitPress('multichain')}
    />
  );

  const renderSubsidyBenefits = ({
    accountName,
    claimed,
    validUntil,
    exhausted = false,
    claimDetails: rewardClaimDetails,
  }: Partial<ITronRewardCardState> = {}) => {
    // An entry that fixes the account (transaction confirmation) hides the
    // selector, so the claim view names the account in plain text instead.
    const claimDetails = rewardClaimDetails && {
      ...rewardClaimDetails,
      accountSelector: rewardClaimDetails.accountSelector ?? (
        <SizableText size="$bodyMdMedium" numberOfLines={1}>
          {accountName}
        </SizableText>
      ),
    };
    const tronCard = (
      <TronBenefitCard
        wide={wide}
        signedIn={signedIn}
        selected={isSelected('tron')}
        accountName={accountName}
        claimed={claimed}
        validUntil={validUntil}
        exhausted={exhausted}
        onPress={() => handleBenefitPress('tron')}
      />
    );
    if (wide) {
      let detail: ReactNode;
      let detailTitle: string | undefined;
      switch (activePanel) {
        case 'tron':
          detailTitle = intl.formatMessage({
            id: ETranslations.subsidy_tron_energy__title,
          });
          detail = (
            <TronClaimView details={claimDetails ?? loadingClaimDetails} />
          );
          break;
        case 'multichain':
          detailTitle = multichainTitle;
          detail = multichainDetails;
          break;
        case 'history':
          detailTitle = intl.formatMessage({ id: subsidyRecordsCopy.title });
          detail = <SubsidyRecordsPaged compact identity={identity} />;
          break;
        case 'help':
          detailTitle = intl.formatMessage({ id: ETranslations.global_faqs });
          detail = (
            <YStack pl="$3" pr="$2" py="$1">
              {faq}
            </YStack>
          );
          break;
      }
      return (
        <DesktopSubsidyLayout
          detailTitle={detailTitle}
          totalLabel={totalLabel}
          total={
            <SubsidyTotalAmount
              query={summaryQuery}
              size="$heading4xl"
              fontVariant={['tabular-nums']}
            />
          }
          summary={summaryStats}
          recordCount={recordTotal}
          benefitCards={
            <>
              {tronCard}
              {multichainCard}
            </>
          }
          activePanel={activePanel}
          onSelectPanel={setPanel}
        >
          {detail}
        </DesktopSubsidyLayout>
      );
    }
    return (
      <>
        {tronCard}
        {signedIn && claimDetails ? (
          <TronClaimView dialog={claimDialog} details={claimDetails} />
        ) : null}
      </>
    );
  };

  const benefitsContent = signedIn ? (
    <TronRewardCenterContent
      params={{
        // An entry that names an account claims for it; the "More" entry
        // names none and follows the wallet's current account.
        accountId: routeParams?.accountId || account?.id || '',
        networkId: routeParams?.networkId || network?.id || '',
        walletId: routeParams?.walletId || wallet?.id,
        showAccountSelector: routeParams?.showAccountSelector,
        onClose: routeParams?.onClose,
      }}
      renderLoading={renderSubsidyBenefits}
      renderInline={renderSubsidyBenefits}
      onekeyUserId={getSubsidyMemberId(identity)}
      onIssued={handleIssued}
    />
  ) : (
    renderSubsidyBenefits()
  );

  return (
    <Page
      backgroundColor={pageBackgroundColor}
      onMounted={handlePageMounted}
      safeAreaEnabled={wide}
    >
      <Page.Header
        headerContainerBackgroundColor={headerBackgroundColor}
        headerStyle={headerStyle}
        title={intl.formatMessage({ id: ETranslations.subsidy_center__title })}
        headerTitle={undefined}
        {...(!platformEnv.isNative && {
          ...subsidyModalSize,
          headerLeft: undefined,
        })}
        headerRight={undefined}
      />
      <Page.Body>
        {wide ? (
          benefitsContent
        ) : (
          <MobileSubsidyLayout
            signedIn={signedIn}
            overview={
              signedIn ? (
                <SubsidySummaryHero
                  query={summaryQuery}
                  totalLabel={totalLabel}
                  summary={summaryStats}
                />
              ) : (
                <GuestSignInCard onSignIn={showLogin} />
              )
            }
            benefitsTitle={benefitsTitle}
            benefitCards={
              <>
                {benefitsContent}
                {multichainCard}
              </>
            }
            recentRecords={<SubsidyRecentRecords query={historyQuery} />}
            hasMoreRecords={hasMoreRecords}
            onViewAllRecords={() =>
              navigation.push(EModalRewardCenterRoutes.SubsidyHistory)
            }
            faq={faq}
          />
        )}
      </Page.Body>
    </Page>
  );
}

export default function SubsidyCenterModal() {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home }}
      enabledNum={[0]}
    >
      <SubsidyCenter />
    </AccountSelectorProviderMirror>
  );
}
