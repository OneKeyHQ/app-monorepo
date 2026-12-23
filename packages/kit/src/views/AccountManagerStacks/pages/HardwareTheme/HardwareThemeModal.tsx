import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Button,
  Icon,
  IconButton,
  Image,
  ImageCrop,
  Input,
  Page,
  SizableText,
  Spinner,
  Stack,
  Switch,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  type IDeviceUploadThemeParams,
  type IPro2ThemeHeroIconKey,
  type IPro2ThemeHeroIcons,
  type IPro2ThemePortfolioColors,
  PRO2_THEME_HERO_ICON_SIZE,
  PRO2_THEME_HERO_ICON_SLOTS,
  hasThemeOverride,
  isValidHexRgb888,
  normalizeHexRgb888,
} from '@onekeyhq/shared/src/hardware/themeSdkTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EAccountManagerStacksRoutes,
  IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';
import deviceHomeScreenUtils from '@onekeyhq/shared/src/utils/deviceHomeScreenUtils';
import imageUtils from '@onekeyhq/shared/src/utils/imageUtils';

export type IThemeDraft = {
  id: string;
  portfolioColors: [string, string, string, string, string];
  portfolioOtherColor: string;
  portfolioGradient: boolean | undefined;
  heroIcons: IPro2ThemeHeroIcons;
};

type IThemePreset = {
  key: string;
  label: string;
  id: string;
  portfolioColors: [string, string, string, string, string];
  portfolioOtherColor: string;
  portfolioGradient: boolean;
};

export const PRO2_THEME_PRESETS: IThemePreset[] = [
  {
    key: 'emerald',
    label: 'Emerald',
    id: 'emerald',
    portfolioColors: ['#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#f59e0b'],
    portfolioOtherColor: '#64748b',
    portfolioGradient: true,
  },
  {
    key: 'sunset',
    label: 'Sunset',
    id: 'sunset',
    portfolioColors: ['#f97316', '#ef4444', '#ec4899', '#a855f7', '#eab308'],
    portfolioOtherColor: '#78716c',
    portfolioGradient: true,
  },
  {
    key: 'ocean',
    label: 'Ocean',
    id: 'ocean',
    portfolioColors: ['#0284c7', '#2563eb', '#4f46e5', '#0d9488', '#38bdf8'],
    portfolioOtherColor: '#475569',
    portfolioGradient: false,
  },
];

export function createEmptyThemeDraft(): IThemeDraft {
  return {
    id: '',
    portfolioColors: ['', '', '', '', ''],
    portfolioOtherColor: '',
    portfolioGradient: undefined,
    heroIcons: {},
  };
}

export function buildThemeUploadParamsFromDraft(
  draft: IThemeDraft,
): IDeviceUploadThemeParams {
  const params: IDeviceUploadThemeParams = {};
  const trimmedId = draft.id.trim();
  if (trimmedId.length > 0) {
    params.id = trimmedId;
  }

  const trimmedColors = draft.portfolioColors.map((color) => color.trim());
  const hasAnyPortfolioColor = trimmedColors.some((color) => color.length > 0);
  if (hasAnyPortfolioColor) {
    if (!trimmedColors.every((color) => isValidHexRgb888(color))) {
      throw new OneKeyLocalError(
        'Enter all 5 portfolio colors using #RRGGBB format.',
      );
    }
    params.portfolioColors = trimmedColors.map(
      normalizeHexRgb888,
    ) as IPro2ThemePortfolioColors;
  }

  const trimmedOtherColor = draft.portfolioOtherColor.trim();
  if (trimmedOtherColor.length > 0) {
    if (!isValidHexRgb888(trimmedOtherColor)) {
      throw new OneKeyLocalError(
        'Enter portfolio other color using #RRGGBB format.',
      );
    }
    params.portfolioOtherColor = normalizeHexRgb888(trimmedOtherColor);
  }

  if (draft.portfolioGradient !== undefined) {
    params.portfolioGradient = draft.portfolioGradient;
  }

  const iconEntries = PRO2_THEME_HERO_ICON_SLOTS.filter(
    (slot) =>
      typeof draft.heroIcons[slot] === 'string' && draft.heroIcons[slot],
  );
  if (iconEntries.length > 0) {
    const heroIcons: IPro2ThemeHeroIcons = {};
    for (const slot of iconEntries) {
      heroIcons[slot] = draft.heroIcons[slot];
    }
    params.heroIcons = heroIcons;
  }

  if (!hasThemeOverride(params)) {
    throw new OneKeyLocalError(
      'Select at least one hero icon or portfolio style override before applying.',
    );
  }

  return params;
}

function getHeroIconSlotLabel(
  slot: IPro2ThemeHeroIconKey,
  intl: ReturnType<typeof useIntl>,
): string {
  switch (slot) {
    case 'securityKeys':
      return 'Security Keys';
    case 'receive':
      return intl.formatMessage({ id: ETranslations.global_receive });
    case 'connectWallet':
      return 'Connect Wallet';
    case 'scan':
      return 'Scan';
    case 'nftGallery':
      return intl.formatMessage({ id: ETranslations.global_nft });
    case 'settings':
      return intl.formatMessage({ id: ETranslations.global_settings });
    case 'backUp':
      return intl.formatMessage({ id: ETranslations.global_backup });
    case 'findMy':
      return 'Find My';
    case 'tips':
      return 'Tips';
  }
}

export default function HardwareThemeModal({
  route,
}: IPageScreenProps<
  IAccountManagerStacksParamList,
  EAccountManagerStacksRoutes.HardwareThemeModal
>) {
  const { device } = route.params;
  const intl = useIntl();
  const [draft, setDraft] = useState<IThemeDraft>(createEmptyThemeDraft);
  const [isApplying, setIsApplying] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const {
    result: themeConfig,
    isLoading: isConfigLoading,
    run: reloadThemeConfig,
  } = usePromiseResult(
    async () =>
      backgroundApiProxy.serviceHardware.getDeviceThemeConfig({
        dbDeviceId: device?.id,
      }),
    [device?.id],
    { watchLoading: true },
  );

  const iconSize = useMemo(
    () =>
      themeConfig?.iconSize ?? {
        width: PRO2_THEME_HERO_ICON_SIZE,
        height: PRO2_THEME_HERO_ICON_SIZE,
      },
    [themeConfig?.iconSize],
  );

  const canApply = useMemo(() => {
    const hasHeroIcon = PRO2_THEME_HERO_ICON_SLOTS.some((slot) =>
      Boolean(draft.heroIcons[slot]),
    );
    const hasPortfolioInput =
      draft.portfolioColors.some((color) => color.trim().length > 0) ||
      draft.portfolioOtherColor.trim().length > 0 ||
      draft.portfolioGradient !== undefined;
    return hasHeroIcon || hasPortfolioInput;
  }, [draft]);

  const isBusy = isApplying || isResetting;

  const handleSelectPreset = useCallback((preset: IThemePreset) => {
    setDraft((prev) => ({
      ...prev,
      id: preset.id,
      portfolioColors: [...preset.portfolioColors] as [
        string,
        string,
        string,
        string,
        string,
      ],
      portfolioOtherColor: preset.portfolioOtherColor,
      portfolioGradient: preset.portfolioGradient,
    }));
  }, []);

  const handleClearDraft = useCallback(() => {
    setDraft(createEmptyThemeDraft());
  }, []);

  const handlePickHeroIcon = useCallback(
    async (slot: IPro2ThemeHeroIconKey) => {
      if (isBusy) return;
      const picked = await ImageCrop.openPicker({
        width: iconSize.width,
        height: iconSize.height,
      }).catch((error: unknown) => {
        const isCancelled =
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'E_PICKER_CANCELLED';
        if (!isCancelled) {
          errorToastUtils.toastIfError(error);
          errorToastUtils.showToastOfError(error);
        }
        return undefined;
      });
      if (!picked?.data) {
        return;
      }

      try {
        const base64 = await deviceHomeScreenUtils.buildCustomThemeIconBase64({
          url: picked.data,
          sizeInfo: iconSize,
        });
        setDraft((prev) => ({
          ...prev,
          heroIcons: {
            ...prev.heroIcons,
            [slot]: base64,
          },
        }));
      } catch {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.hardware_wallpaper_crop_failed__msg,
          }),
        });
      }
    },
    [iconSize, intl, isBusy],
  );

  const handleClearHeroIcon = useCallback((slot: IPro2ThemeHeroIconKey) => {
    setDraft((prev) => {
      const nextHeroIcons = { ...prev.heroIcons };
      delete nextHeroIcons[slot];
      return {
        ...prev,
        heroIcons: nextHeroIcons,
      };
    });
  }, []);

  const handleResetTheme = useCallback(async () => {
    if (!device?.id || isBusy) return;
    setIsResetting(true);
    try {
      await backgroundApiProxy.serviceHardware.resetDeviceTheme({
        dbDeviceId: device.id,
      });
      Toast.success({
        title: intl.formatMessage({ id: ETranslations.global_success }),
      });
      await reloadThemeConfig();
    } catch (error) {
      errorToastUtils.toastIfError(error);
      errorToastUtils.showToastOfError(error);
    } finally {
      setIsResetting(false);
    }
  }, [device?.id, intl, isBusy, reloadThemeConfig]);

  const activeThemeLabel =
    themeConfig?.activeThemePath && themeConfig.activeThemePath.length > 0
      ? themeConfig.activeThemePath
      : intl.formatMessage({ id: ETranslations.global_default });

  let gradientLabel: string;
  if (draft.portfolioGradient === undefined) {
    gradientLabel = intl.formatMessage({ id: ETranslations.global_default });
  } else if (draft.portfolioGradient) {
    gradientLabel = 'On';
  } else {
    gradientLabel = 'Off';
  }

  return (
    <Page scrollEnabled safeAreaEnabled>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.settings_theme })}
      />
      <Page.Body px="$4" testID="hardware-theme-page">
        <YStack gap="$5" py="$3">
          {/* Active state and reset action */}
          <YStack
            p="$3.5"
            borderRadius="$3"
            borderWidth={1}
            borderColor="$borderSubdued"
            gap="$2.5"
          >
            <XStack alignItems="center" justifyContent="space-between" gap="$2">
              <YStack flex={1} gap="$1">
                <SizableText size="$bodyMdMedium" color="$text">
                  {intl.formatMessage({ id: ETranslations.settings_theme })}
                </SizableText>
                {isConfigLoading && !themeConfig ? (
                  <Spinner size="small" />
                ) : (
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    testID="hardware-theme-active-path"
                  >
                    {activeThemeLabel}
                  </SizableText>
                )}
              </YStack>
              <Button
                size="small"
                variant="secondary"
                disabled={isBusy}
                loading={isResetting}
                onPress={() => {
                  void handleResetTheme();
                }}
                testID="hardware-theme-reset-button"
              >
                {intl.formatMessage({ id: ETranslations.global_reset })}
              </Button>
            </XStack>
          </YStack>

          {/* Presets */}
          <YStack gap="$2">
            <XStack alignItems="center" justifyContent="space-between">
              <SizableText size="$headingSm" fontWeight="600">
                Presets
              </SizableText>
              <Button
                size="small"
                variant="tertiary"
                disabled={isBusy}
                onPress={handleClearDraft}
                testID="hardware-theme-clear-draft-button"
              >
                {intl.formatMessage({ id: ETranslations.global_clear })}
              </Button>
            </XStack>
            <XStack flexWrap="wrap" gap="$2">
              {PRO2_THEME_PRESETS.map((preset) => (
                <Button
                  key={preset.key}
                  size="small"
                  variant="secondary"
                  disabled={isBusy}
                  onPress={() => handleSelectPreset(preset)}
                  testID={`hardware-theme-preset-${preset.key}`}
                >
                  {preset.label}
                </Button>
              ))}
            </XStack>
          </YStack>

          {/* Theme ID and Portfolio styling */}
          <YStack gap="$3">
            <SizableText size="$headingSm" fontWeight="600">
              {intl.formatMessage({ id: ETranslations.global_portfolio })}
            </SizableText>

            <YStack gap="$1.5">
              <SizableText size="$bodySmMedium" color="$textSubdued">
                Theme ID
              </SizableText>
              <Input
                size="small"
                value={draft.id}
                onChangeText={(text) =>
                  setDraft((prev) => ({ ...prev, id: text }))
                }
                placeholder="cyber-green"
                disabled={isBusy}
                testID="hardware-theme-id-input"
              />
            </YStack>

            <YStack gap="$2">
              <SizableText size="$bodySmMedium" color="$textSubdued">
                Portfolio Colors (#RRGGBB)
              </SizableText>
              {draft.portfolioColors.map((colorValue, index) => (
                <XStack key={index} alignItems="center" gap="$2">
                  <Stack
                    w="$6"
                    h="$6"
                    borderRadius="$2"
                    borderWidth={1}
                    borderColor="$borderSubdued"
                    backgroundColor={
                      isValidHexRgb888(colorValue)
                        ? (normalizeHexRgb888(colorValue) as any)
                        : '$bgSubdued'
                    }
                  />
                  <Stack flex={1}>
                    <Input
                      size="small"
                      value={colorValue}
                      onChangeText={(text) =>
                        setDraft((prev) => {
                          const next = [...prev.portfolioColors] as [
                            string,
                            string,
                            string,
                            string,
                            string,
                          ];
                          next[index] = text;
                          return { ...prev, portfolioColors: next };
                        })
                      }
                      placeholder="#10b981"
                      disabled={isBusy}
                      testID={`hardware-theme-portfolio-color-${index}`}
                    />
                  </Stack>
                </XStack>
              ))}
            </YStack>

            <YStack gap="$1.5">
              <SizableText size="$bodySmMedium" color="$textSubdued">
                {`${intl.formatMessage({ id: ETranslations.global_others })} (#RRGGBB)`}
              </SizableText>
              <XStack alignItems="center" gap="$2">
                <Stack
                  w="$6"
                  h="$6"
                  borderRadius="$2"
                  borderWidth={1}
                  borderColor="$borderSubdued"
                  backgroundColor={
                    isValidHexRgb888(draft.portfolioOtherColor)
                      ? (normalizeHexRgb888(draft.portfolioOtherColor) as any)
                      : '$bgSubdued'
                  }
                />
                <Stack flex={1}>
                  <Input
                    size="small"
                    value={draft.portfolioOtherColor}
                    onChangeText={(text) =>
                      setDraft((prev) => ({
                        ...prev,
                        portfolioOtherColor: text,
                      }))
                    }
                    placeholder="#64748b"
                    disabled={isBusy}
                    testID="hardware-theme-portfolio-other-color-input"
                  />
                </Stack>
              </XStack>
            </YStack>

            <XStack alignItems="center" justifyContent="space-between" gap="$2">
              <YStack flex={1}>
                <SizableText size="$bodyMdMedium" color="$text">
                  Portfolio Gradient
                </SizableText>
                <SizableText size="$bodySm" color="$textSubdued">
                  {gradientLabel}
                </SizableText>
              </YStack>
              <XStack alignItems="center" gap="$2">
                {draft.portfolioGradient !== undefined ? (
                  <Button
                    size="small"
                    variant="tertiary"
                    disabled={isBusy}
                    onPress={() =>
                      setDraft((prev) => ({
                        ...prev,
                        portfolioGradient: undefined,
                      }))
                    }
                    testID="hardware-theme-gradient-clear-button"
                  >
                    {intl.formatMessage({ id: ETranslations.global_clear })}
                  </Button>
                ) : null}
                <Switch
                  value={Boolean(draft.portfolioGradient)}
                  disabled={isBusy}
                  onChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      portfolioGradient: checked,
                    }))
                  }
                  testID="hardware-theme-gradient-switch"
                />
              </XStack>
            </XStack>
          </YStack>

          {/* Hero Card Icons */}
          <YStack gap="$2.5">
            <SizableText size="$headingSm" fontWeight="600">
              {`Hero Icons (${iconSize.width}x${iconSize.height})`}
            </SizableText>
            <XStack flexWrap="wrap" gap="$3">
              {PRO2_THEME_HERO_ICON_SLOTS.map((slot) => {
                const iconBase64 = draft.heroIcons[slot];
                const slotLabel = getHeroIconSlotLabel(slot, intl);
                return (
                  <YStack
                    key={slot}
                    w={96}
                    gap="$1.5"
                    alignItems="center"
                    position="relative"
                  >
                    <Stack
                      w={84}
                      h={84}
                      borderRadius="$3"
                      borderWidth={1}
                      borderColor="$borderSubdued"
                      justifyContent="center"
                      alignItems="center"
                      overflow="hidden"
                      onPress={() => {
                        void handlePickHeroIcon(slot);
                      }}
                      testID={`hardware-theme-hero-icon-${slot}`}
                    >
                      {iconBase64 ? (
                        <Image
                          w={84}
                          h={84}
                          resizeMode="cover"
                          source={{
                            uri: imageUtils.prefixBase64Uri(
                              iconBase64,
                              'image/jpeg',
                            ),
                          }}
                        />
                      ) : (
                        <Icon
                          name="PlusSmallOutline"
                          size="$6"
                          color="$iconSubdued"
                        />
                      )}
                    </Stack>
                    {iconBase64 ? (
                      <IconButton
                        size="small"
                        icon="CrossedSmallOutline"
                        disabled={isBusy}
                        onPress={() => handleClearHeroIcon(slot)}
                        testID={`hardware-theme-hero-icon-clear-${slot}`}
                      />
                    ) : null}
                    <SizableText
                      size="$bodySm"
                      color="$textSubdued"
                      textAlign="center"
                      numberOfLines={2}
                    >
                      {slotLabel}
                    </SizableText>
                  </YStack>
                );
              })}
            </XStack>
          </YStack>
        </YStack>
      </Page.Body>
      <Page.Footer
        onCancel={() => {}}
        confirmButtonProps={{
          disabled: !canApply || isBusy,
          loading: isApplying,
          testID: 'hardware-theme-apply-button',
        }}
        onConfirm={async (close) => {
          if (!device?.id) return;
          setIsApplying(true);
          try {
            const themeParams = buildThemeUploadParamsFromDraft(draft);
            await backgroundApiProxy.serviceHardware.setDeviceTheme({
              dbDeviceId: device.id,
              themeParams,
            });
            Toast.success({
              title: intl.formatMessage({ id: ETranslations.global_success }),
            });
            await reloadThemeConfig();
            close();
          } catch (error) {
            errorToastUtils.toastIfError(error);
            errorToastUtils.showToastOfError(error);
          } finally {
            setIsApplying(false);
          }
        }}
      />
    </Page>
  );
}
