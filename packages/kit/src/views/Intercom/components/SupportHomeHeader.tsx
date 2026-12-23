import { useIntl } from 'react-intl';

import {
  GlassButtonCapsule,
  IconButton,
  Image,
  LinearGradient,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useTheme,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IIntercomAppearance,
  IIntercomAvatar,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';

import { SupportAvatars } from './SupportAvatar';

// Both support tabs draw their close button here, so switching tabs never
// moves it. Its center is 38 dp down, level with the home logo row, and
// `center` dp in from the side, which the home logo and the Messages tab's
// refresh button mirror on the left: the iOS 26 glass circle (44 dp) sits
// 16 dp in like the navigation bar's buttons on the other support pages; a
// plain tertiary button reaches 7 dp past its 24 dp glyph, so it starts
// further in.
const GLASS_CLOSE_INSET = { top: 16, side: 16, center: 38 } as const;
const PLAIN_CLOSE_INSET = { top: 26, side: 28, center: 40 } as const;
export function getSupportCloseInset() {
  return isLiquidGlassAvailable() ? GLASS_CLOSE_INSET : PLAIN_CLOSE_INSET;
}
const LOGO_ROW_TOP = 22;
const LOGO_SIZE = 32;

export function SupportHomeHeader({
  appearance,
  avatars,
  loading,
  onClose,
}: {
  appearance?: IIntercomAppearance;
  avatars?: IIntercomAvatar[];
  loading?: boolean;
  onClose: () => void;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const dark = useThemeVariant() === 'dark';
  const logo = (dark && appearance?.logoDarkUrl) || appearance?.logoUrl;
  const illustration = dark
    ? appearance?.headerImageDarkUrl
    : appearance?.headerImageUrl;
  // The brand row is the header's bar: the logo takes the leading slot that
  // the Messages tab gives its refresh button, its center as far in as the
  // close button's on the right. The greeting below is content and lines up
  // with the text of the cards.
  const barInset = getSupportCloseInset().center - LOGO_SIZE / 2;
  return (
    <YStack testID="support-home-header" overflow="hidden" bg="$bgApp">
      {illustration ? (
        <YStack
          testID="support-home-illustration"
          position="absolute"
          top={0}
          left={0}
          right={0}
          aspectRatio={599 / 493}
          pointerEvents="none"
        >
          <Image
            source={{ uri: illustration }}
            width="100%"
            height="100%"
            resizeMode="cover"
          />
        </YStack>
      ) : null}
      <LinearGradient
        pointerEvents="none"
        position="absolute"
        bottom={0}
        left={0}
        right={0}
        height={100}
        colors={[`${theme.bgApp.val}00`, theme.bgApp.val]}
      />
      {loading ? (
        // Two 34px text rows under a 32px brand row, matching the loaded header.
        <YStack
          testID="support-home-header-skeleton"
          pt={LOGO_ROW_TOP}
          pb="$7"
          gap="$16"
        >
          <XStack px={barInset}>
            <Skeleton w={LOGO_SIZE} h={LOGO_SIZE} />
          </XStack>
          <YStack px="$10">
            <YStack height={34} justifyContent="center">
              <Skeleton w={120} h={24} />
            </YStack>
            <YStack height={34} justifyContent="center">
              <Skeleton w={200} h={24} />
            </YStack>
          </YStack>
        </YStack>
      ) : (
        <YStack pt={LOGO_ROW_TOP} pb="$7" gap="$16">
          <XStack height={32} px={barInset} alignItems="center" gap="$3">
            {logo ? (
              <Image
                source={{ uri: logo }}
                width={LOGO_SIZE}
                height={LOGO_SIZE}
                resizeMode="contain"
              />
            ) : (
              <SizableText size="$headingXl">
                {appearance?.brandName || 'OneKey'}
              </SizableText>
            )}
            {appearance?.showAvatars && avatars?.length ? (
              <SupportAvatars avatars={avatars} size={32} />
            ) : null}
          </XStack>
          <YStack px="$10">
            {appearance?.greeting ? (
              <SizableText
                size="$heading2xl"
                fontSize={28}
                lineHeight={34}
                color="$textSubdued"
              >
                {appearance.greeting}
              </SizableText>
            ) : null}
            <SizableText size="$heading2xl" fontSize={28} lineHeight={34}>
              {appearance?.introduction ||
                intl.formatMessage({ id: ETranslations.global_support })}
            </SizableText>
          </YStack>
        </YStack>
      )}
      <SupportCloseButton onPress={onClose} floating />
    </YStack>
  );
}

export function SupportCloseButton({
  onPress,
  floating = false,
}: {
  onPress: () => void;
  // Laid over the home header, or in the flow of a header row that already
  // sits at this spot.
  floating?: boolean;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.global_close });
  const inset = getSupportCloseInset();
  return (
    <YStack
      {...(floating && {
        position: 'absolute',
        top: inset.top,
        right: inset.side,
      })}
    >
      {/* On iOS 26 the same Liquid Glass circle as the navigation bar's
          buttons on the other support pages; elsewhere a plain button. */}
      <GlassButtonCapsule circular>
        <IconButton
          testID="support-close"
          icon="CrossedLargeOutline"
          variant="tertiary"
          // Without a border the glass circle is 44 dp and the whole of it
          // presses the button, as with the app's other glass buttons.
          {...(isLiquidGlassAvailable() && { borderWidth: 0, hitSlop: 4 })}
          // The apps read `accessibilityLabel`; on web only `aria-label`
          // reaches the element.
          accessibilityLabel={label}
          aria-label={label}
          onPress={onPress}
        />
      </GlassButtonCapsule>
    </YStack>
  );
}
