import { useIntl } from 'react-intl';

import { Button, SizableText, XStack } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import type { ITronRewardCardState } from '@onekeyhq/kit/src/views/RewardCenter/pages/RewardCenter';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { multichainBenefit } from './MultichainDetails';

const loginRequiredLabel = ETranslations.subsidy_login_required__title;

type IBenefitCardEntryProps = {
  wide: boolean;
  signedIn: boolean;
  selected?: boolean;
  onPress: () => void | Promise<void>;
};

function BenefitCard({
  title,
  description,
  descriptionMaxWidth,
  actionLabel,
  onPress,
  testID,
  cardTestID,
  selected,
  wide,
  signedIn,
}: IBenefitCardEntryProps & {
  title: string;
  description: string;
  descriptionMaxWidth?: number;
  actionLabel?: string;
  testID: string;
  cardTestID?: string;
}) {
  const desktopGuest = wide && !signedIn;
  const trailingText = desktopGuest ? description : actionLabel;
  return (
    <Button
      testID={testID}
      childrenAsText={false}
      onPress={onPress}
      alignSelf="stretch"
      height="auto"
      px={wide ? '$3' : '$4'}
      py="$4"
      bg="$bgSubdued"
      borderRadius="$6"
      borderWidth={0}
      {...(wide && {
        bg: '$transparent',
        mx: '$-3',
        pr: '$2.5',
        py: desktopGuest ? '$3.5' : '$2',
        borderRadius: '$3',
        hoverStyle: { bg: '$bgHover' },
        pressStyle: { bg: '$bgHover' },
      })}
      aria-pressed={selected}
    >
      <XStack
        testID={cardTestID}
        flex={1}
        alignItems="center"
        gap="$3"
        pointerEvents="none"
      >
        <ListItem.Text
          flex={1}
          minWidth={0}
          gap="$1"
          primary={title}
          secondary={desktopGuest ? undefined : description}
          primaryTextProps={{
            size: desktopGuest ? '$headingMd' : '$headingSm',
          }}
          secondaryTextProps={{
            size: '$bodySm',
            maxWidth: descriptionMaxWidth,
          }}
        />
        <XStack
          alignItems="center"
          flexShrink={0}
          gap="$1.5"
          maxWidth={desktopGuest ? '60%' : undefined}
        >
          {trailingText ? (
            <SizableText
              size={desktopGuest ? '$bodyMd' : '$bodySmMedium'}
              color="$textSubdued"
              {...(desktopGuest && { flexShrink: 1, textAlign: 'right' })}
            >
              {trailingText}
            </SizableText>
          ) : null}
          <ListItem.DrillIn color={selected ? '$iconActive' : '$iconSubdued'} />
        </XStack>
      </XStack>
    </Button>
  );
}

export function TronBenefitCard({
  wide,
  signedIn,
  selected,
  onPress,
  accountName,
  claimed,
  validUntil,
  exhausted = false,
}: IBenefitCardEntryProps &
  Partial<
    Pick<
      ITronRewardCardState,
      'accountName' | 'claimed' | 'validUntil' | 'exhausted'
    >
  >) {
  const intl = useIntl();
  let description = signedIn
    ? intl.formatMessage({
        id: ETranslations.subsidy_daily_per_address__desc,
      })
    : intl.formatMessage({ id: ETranslations.subsidy_daily_limit__desc });
  let actionLabel: string | undefined = signedIn
    ? intl.formatMessage({ id: ETranslations.subsidy_claim__action })
    : intl.formatMessage({ id: loginRequiredLabel });
  if (signedIn && claimed === undefined) {
    description = accountName || description;
    actionLabel = undefined;
  } else if (claimed) {
    const notice = validUntil
      ? intl.formatMessage(
          { id: ETranslations.subsidy_claimed_until__desc },
          {
            time: intl.formatTime(validUntil, {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        )
      : intl.formatMessage({
          id: ETranslations.subsidy_claimed_today__title,
        });
    description = [accountName, notice].filter(Boolean).join(' · ');
    actionLabel = intl.formatMessage({
      id: ETranslations.subsidy_claimed__title,
    });
  } else if (exhausted) {
    description = intl.formatMessage({
      id: ETranslations.subsidy_code_available__desc,
    });
    actionLabel = intl.formatMessage({
      id: ETranslations.wallet_subsidy_all_used,
    });
  }
  return (
    <BenefitCard
      cardTestID="subsidy-tron-energy"
      testID="subsidy-tron-claim"
      wide={wide}
      signedIn={signedIn}
      selected={selected}
      title={intl.formatMessage({
        id: ETranslations.subsidy_tron_energy__title,
      })}
      description={description}
      descriptionMaxWidth={wide && claimed ? 168 : undefined}
      actionLabel={
        wide && signedIn && !claimed && !exhausted ? undefined : actionLabel
      }
      onPress={onPress}
    />
  );
}

export function MultichainBenefitCard({
  wide,
  signedIn,
  selected,
  onPress,
}: IBenefitCardEntryProps) {
  const intl = useIntl();
  const actionLabel = signedIn
    ? intl.formatMessage({ id: ETranslations.global_details })
    : intl.formatMessage({ id: loginRequiredLabel });
  return (
    <BenefitCard
      testID="subsidy-detail-multichain"
      wide={wide}
      signedIn={signedIn}
      selected={selected}
      title={intl.formatMessage({ id: multichainBenefit.title })}
      description={
        signedIn || wide
          ? intl.formatMessage({
              id: ETranslations.subsidy_eligible_transfers__desc,
            })
          : intl.formatMessage({
              id: ETranslations.subsidy_selected_transfers__desc,
            })
      }
      actionLabel={signedIn && wide ? undefined : actionLabel}
      onPress={onPress}
    />
  );
}
