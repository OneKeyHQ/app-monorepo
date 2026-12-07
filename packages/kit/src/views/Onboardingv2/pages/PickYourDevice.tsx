import { useCallback, useMemo } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import { useNavigationState } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Anchor,
  Button,
  Icon,
  Image,
  Page,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
  useLiquidGlassHeaderTopInset,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_BG_BORDER_COLOR,
  ANIMATE_ONLY_OPACITY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import { ONEKEY_BUY_HARDWARE_URL } from '@onekeyhq/shared/src/config/appConfig';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes';

import useAppNavigation from '../../../hooks/useAppNavigation';
import {
  LayoutHeader,
  LayoutHeaderBack,
  LayoutHeaderLanguageSelector,
  LayoutHeaderTitle,
  OnboardingNativeHeaderBack,
} from '../components/Layout';
import { showLegacyDevicesDialog } from '../components/LegacyDevicesDialog';
import { showOtherDevicesDialog } from '../components/OtherDevicesDialog';
import PixelShimmer from '../components/PixelShimmer';

// Neutral shimmer for the non-OneKey "use another device" card; OneKey device
// cards fall back to PixelShimmer's brand-green default.
const SHIMMER_NEUTRAL = ['#94A3B8', '#CBD5E1', '#A0AEC0'];

export default function PickYourDevice() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { gtMd } = useMedia();
  const DEVICES = useMemo<
    Array<{
      name: string;
      tags?: Array<{ label: string; icon?: IKeyOfIcons }>;
      deviceType: EDeviceType[];
      image: ReturnType<typeof require>;
      colors?: string[];
      dialog?: 'legacy' | 'others';
    }>
  >(
    () => [
      {
        name: intl.formatMessage({
          id: ETranslations.onekey_pro_series__title,
        }),
        tags: [{ label: 'Pro' }, { label: 'Pro 2' }],
        deviceType: [EDeviceType.Pro, EDeviceType.Pro2],
        image: require('@onekeyhq/kit/assets/pick-pro-2.png'),
      },
      {
        name: 'OneKey Neo',
        deviceType: [EDeviceType.Neo],
        image: require('@onekeyhq/kit/assets/pick-neo.png'),
      },
      {
        name: 'OneKey Classic',
        tags: [{ label: '1S' }, { label: '1S Pure' }],
        deviceType: [EDeviceType.Classic1s, EDeviceType.ClassicPure],
        image: require('@onekeyhq/kit/assets/pick-classic.png'),
      },
      // Mini has no Bluetooth, so native skips the Legacy (Mini/Touch)
      // picker and offers Touch directly.
      platformEnv.isNative
        ? {
            name: 'OneKey Touch',
            deviceType: [EDeviceType.Touch],
            image: require('@onekeyhq/kit/assets/pick-touch.png'),
          }
        : {
            name: intl.formatMessage({
              id: ETranslations.legacy_devices__title,
            }),
            tags: [{ label: 'Mini' }, { label: 'Touch' }],
            deviceType: [],
            image: require('@onekeyhq/kit/assets/pick-legacy.png'),
            colors: SHIMMER_NEUTRAL,
            dialog: 'legacy',
          },
      {
        name: intl.formatMessage({ id: ETranslations.use_another_device }),
        tags: [
          { label: 'Ledger', icon: 'LedgerBrand' },
          { label: 'Trezor', icon: 'TrezorBrand' },
          { label: 'Keystone', icon: 'KeystoneBrand' },
        ],
        deviceType: [],
        image: require('@onekeyhq/kit/assets/pick-others.png'),
        colors: SHIMMER_NEUTRAL,
        dialog: 'others',
      },
    ],
    [intl],
  );

  const scrollable = platformEnv.isNative || !gtMd;
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  // iOS 26: host the header in the native Liquid Glass bar (like the other
  // onboarding pages) so the language switcher gets the system glass capsule
  // instead of a flat self-drawn pill.
  const useNativeHeader = platformEnv.isNativeIOS26Plus;
  // The transparent glass bar overlays the top of the content; reserve room for
  // it via the shared inset (consistent across all onboarding glass pages).
  const glassTopInset = useLiquidGlassHeaderTopInset();
  const bodyTopInset = useNativeHeader ? glassTopInset : undefined;
  const renderHeaderLanguage = useCallback(
    () => <LayoutHeaderLanguageSelector />,
    [],
  );
  const isFirstScreen = useNavigationState((state) => state.index) === 0;
  const renderHeaderBack = useCallback(
    () => <OnboardingNativeHeaderBack exit />,
    [],
  );
  const pickTitle = intl.formatMessage({ id: ETranslations.pick_your_device });

  const body = (
    <YStack
      flex={1}
      pt={bodyTopInset ?? '$2'}
      $gtMd={{ pt: bodyTopInset ?? 0 }}
    >
      <YStack
        gap="$5"
        flex={1}
        px="$5"
        $gtMd={{
          flexDirection: 'row',
          alignItems: 'stretch',
          gap: 0,
          px: 0,
        }}
      >
        {DEVICES.map(({ name, tags, image, deviceType, colors, dialog }) => (
          <YStack
            key={name}
            testID={`onboarding-device-card-${dialog ?? deviceType.join('-')}`}
            group="card"
            userSelect="none"
            $gtMd={{ flex: 1 }}
            onPress={() => {
              defaultLogger.onboarding.page.pickYourDevice(
                dialog ?? deviceType.join(','),
              );
              if (dialog === 'legacy') {
                showLegacyDevicesDialog();
                return;
              }
              if (dialog === 'others') {
                showOtherDevicesDialog();
                return;
              }
              void navigation.push(EOnboardingPagesV2.ConnectYourDevice, {
                deviceType,
              });
            }}
          >
            <YStack
              p="$5"
              borderWidth={1}
              borderColor="$borderSubdued"
              borderRadius="$5"
              borderCurve="continuous"
              minHeight="$56"
              bg="$bgSubdued"
              gap="$3"
              $gtMd={{
                flex: 1,
                p: '$6',
                pt: '$16',
                minHeight: 0,
                bg: 'transparent',
                borderWidth: 0,
                borderRadius: 0,
                gap: '$16',
                overflow: 'hidden',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {/* Hover bg layer — no responsive overrides so
                  $group-card-* always wins over $gtMd cascade */}
              <Stack
                position="absolute"
                top={0}
                left={0}
                right={0}
                bottom={0}
                transition="quick"
                animateOnly={ANIMATE_ONLY_BG_BORDER_COLOR}
                pointerEvents="none"
                $gtMd={{
                  borderLeftWidth: 1,
                  borderRightWidth: 1,
                  borderLeftColor: '$transparent',
                  borderRightColor: '$transparent',
                }}
                $group-card-hover={{
                  borderColor: '$borderSubdued',
                }}
              />
              {/* Clerk-style pixel shimmer on hover (web + desktop wide layout
                  only); renders null on native. Painted above the hover tint
                  but behind the device image and text. */}
              {gtMd ? <PixelShimmer colors={colors} /> : null}
              <YStack
                position="absolute"
                transition="medium"
                animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
                enterStyle={{
                  opacity: 0,
                  y: 16,
                }}
                left="50%"
                top={0}
                right={0}
                bottom={0}
                alignItems="center"
                justifyContent="center"
                $group-card-hover={{ y: -4 }}
                $gtMd={{
                  position: 'relative',
                  left: 'auto',
                  right: 'auto',
                  top: 'auto',
                  bottom: 'auto',
                  w: 240,
                  h: 240,
                }}
              >
                <Image
                  source={image}
                  width="100%"
                  height="90%"
                  $gtMd={{ height: '100%' }}
                  resizeWidth={240}
                  resizeMode="contain"
                />
              </YStack>
              {/* Wide cards center their content, so the text block keeps the
                  height of one title line and one tag row: a wrapped title or
                  tag row grows downward without shifting the image and title. */}
              <YStack
                gap="$3"
                $gtMd={{ gap: '$5', alignItems: 'center', height: 78 }}
              >
                <SizableText
                  size="$headingXl"
                  $gtMd={{ size: '$heading2xl', textAlign: 'center' }}
                >
                  {name}
                </SizableText>
                {/* The narrow card's image fills its right half: the tags
                    wrap before reaching it. */}
                <XStack
                  gap="$2"
                  flexWrap="wrap"
                  maxWidth="50%"
                  $gtMd={{
                    minHeight: '$6',
                    maxWidth: '100%',
                    justifyContent: 'center',
                  }}
                >
                  {tags?.map(({ label, icon }) => (
                    <XStack
                      key={label}
                      gap="$1"
                      alignItems="center"
                      px="$2"
                      py="$1"
                      borderRadius="$1"
                      borderCurve="continuous"
                      borderWidth={1}
                      borderColor="$borderActive"
                    >
                      {icon ? (
                        <Icon name={icon} size="$4" color="$text" />
                      ) : null}
                      <SizableText size="$bodySmMedium">{label}</SizableText>
                    </XStack>
                  ))}
                </XStack>
              </YStack>
            </YStack>
          </YStack>
        ))}
      </YStack>
      {platformEnv.isNativeAndroid ? (
        <Button
          testID="onboarding-device-card-classic-v2-test"
          mx="$5"
          mt="$5"
          onPress={() => {
            defaultLogger.onboarding.page.pickYourDevice('classic-v2-test');
            navigation.push(EOnboardingPagesV2.ConnectYourDevice, {
              deviceType: [],
              classicV2Test: true,
            });
          }}
        >
          Classic V2 Test
        </Button>
      ) : null}
    </YStack>
  );

  const buyFooter = (
    <XStack
      px="$5"
      pt="$3"
      pb={Math.max(safeAreaBottom, 12)}
      gap="$1"
      justifyContent="center"
      alignItems="center"
      pointerEvents="box-none"
      $gtMd={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        pb: '$8',
        zIndex: 2,
      }}
    >
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({
          // oxlint-disable-next-line @cspell/spellchecker
          id: ETranslations.global_onekey_prompt_dont_have_yet,
        })}
      </SizableText>
      <Anchor
        display="flex"
        color="$text"
        hoverStyle={{
          color: '$textSubdued',
        }}
        href={ONEKEY_BUY_HARDWARE_URL}
        target="_blank"
        size="$bodyMd"
        hitSlop={{
          top: 8,
          left: 8,
          right: 8,
          bottom: 8,
        }}
      >
        {intl.formatMessage({ id: ETranslations.global_buy_one })}
      </Anchor>
    </XStack>
  );

  return (
    <Page safeAreaEnabled={false}>
      {useNativeHeader ? (
        // Deeper onboarding screen: the navigator supplies the native system
        // back (chevron); we only host the centered title + glass language
        // switcher in the native bar. Opened on its own (Device Management's
        // "add device" resets straight to this screen), the stack has no
        // history and so no system back — the shell supplies the exit cross,
        // as on the first onboarding screen: leaving here leaves onboarding.
        <Page.Header
          headerTitleAlign="center"
          headerTitle={pickTitle}
          headerLeft={isFirstScreen ? renderHeaderBack : undefined}
          headerRight={renderHeaderLanguage}
        />
      ) : (
        <YStack
          $gtMd={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 10,
          }}
        >
          <LayoutHeader>
            <LayoutHeaderBack />
            <LayoutHeaderTitle>{pickTitle}</LayoutHeaderTitle>
            <LayoutHeaderLanguageSelector />
          </LayoutHeader>
        </YStack>
      )}
      {scrollable ? (
        <ScrollView flex={1} contentContainerStyle={{ flexGrow: 1 }}>
          {body}
        </ScrollView>
      ) : (
        body
      )}
      {buyFooter}
    </Page>
  );
}
