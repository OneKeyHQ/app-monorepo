import { useCallback } from 'react';

import { CommonActions, useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import { Icon, Page, SizableText, Stack, YStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalReferFriendsRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalReferFriendsParamList } from '@onekeyhq/shared/src/routes';

import { PrizeSummary } from '../../prize/components/PrizeCard';

import type { RouteProp } from '@react-navigation/core';

type IRouteParams = RouteProp<
  IModalReferFriendsParamList,
  EModalReferFriendsRoutes.PrizeClaimSuccess
>;

function PrizeClaimSuccessPage() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const route = useRoute<IRouteParams>();
  const { prize, title, description } = route.params;

  // Taking the close argument keeps Page.Footer from popping the stack.
  const handleViewHistory = useCallback(
    (_close: () => void) => {
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: EModalReferFriendsRoutes.RedemptionHistory }],
        }),
      );
    },
    [navigation],
  );

  const handleDone = useCallback(() => {
    navigation.popStack();
  }, [navigation]);

  return (
    <Page scrollEnabled>
      {/* The page itself says it was submitted; no header title. */}
      <Page.Header headerLeft={() => null} />
      <Page.Body px="$5" py="$8" $gtMd={{ py: '$5' }}>
        <YStack alignItems="center" gap="$6" pt="$6" $gtMd={{ pt: '$2' }}>
          <Stack
            bg="$bgSuccessStrong"
            borderRadius="$full"
            p="$5"
            alignItems="center"
            justifyContent="center"
          >
            <Icon name="CheckLargeOutline" size="$12" color="$iconInverse" />
          </Stack>
          <YStack alignItems="center" gap="$2">
            <SizableText size="$headingXl" textAlign="center">
              {title}
            </SizableText>
            {description ? (
              <SizableText
                size="$bodyLg"
                color="$textSubdued"
                textAlign="center"
              >
                {description}
              </SizableText>
            ) : null}
          </YStack>
          {prize.kind === 'physical' && (prize.name || prize.imageUrl) ? (
            <YStack
              // An image-only card hugs its photo instead of spanning the page.
              w={prize.name ? '100%' : undefined}
              bg="$bgSubdued"
              borderRadius="$4"
              p="$3"
            >
              <PrizeSummary prize={prize} />
            </YStack>
          ) : null}
        </YStack>
      </Page.Body>
      <Page.Footer
        onConfirm={handleDone}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_done })}
        onCancel={handleViewHistory}
        onCancelText={intl.formatMessage({
          id: ETranslations.redemption_btc_success_view_history,
        })}
      />
    </Page>
  );
}

export default PrizeClaimSuccessPage;
