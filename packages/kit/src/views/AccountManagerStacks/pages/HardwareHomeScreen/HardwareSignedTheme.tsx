import { useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Image,
  Page,
  SegmentControl,
  SizableText,
  XStack,
  YStack,
  useMedia,
  usePageNavigation,
  usePreventRemove,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IDBDevice } from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { IHardwareTheme } from '@onekeyhq/kit-bg/src/services/ServiceHardware/serviceHardwarePortfolioSync/themeBundle';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  clearPendingDeviceTheme,
  confirmDeviceThemeReadback,
} from './hardwareThemeDemo';
import {
  themeDemoHomeImages,
  themeDemoPortfolioImages,
} from './hardwareThemeDemoPortfolio';

export default function HardwareSignedTheme({ device }: { device: IDBDevice }) {
  const intl = useIntl();
  const zh = intl.locale.startsWith('zh');
  const { pop } = usePageNavigation();
  const { gtMd } = useMedia();
  const [choice, setChoice] = useState<string>();
  const [showHome, setShowHome] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [applied, setApplied] = useState<string>();
  const [retry, setRetry] = useState(false);
  const submitting = useRef(false);
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      const params = { dbDeviceId: device.id };
      const catalog =
        await backgroundApiProxy.serviceHardwarePortfolioSync.getHardwareThemes(
          params,
        );
      const current =
        await backgroundApiProxy.serviceHardware.readBackDeviceTheme(params);
      if (!current.verified) return undefined;
      return { ...catalog, current: current.activeThemeGuid ?? '' };
    },
    [device.id],
    { watchLoading: true },
  );
  usePreventRemove(busy, () => undefined);

  const current = applied ?? result?.current;
  const items = result?.items ?? [];
  const selected =
    choice ??
    (items.some((item) => item.guid === current) ? current : '') ??
    '';
  const item = items.find((t) => t.guid === selected);
  const category = item?.category ?? 'colors';
  const scene = showHome ? 'home' : 'portfolio';
  const preview = item?.previews.find((t) => t.scene === scene)?.url;
  const defaultImage = showHome
    ? themeDemoHomeImages.default
    : themeDemoPortfolioImages.default;
  const loadingLabel = zh ? '正在加载主题…' : 'Loading themes…';
  const errorLabel = zh ? '无法获取设备主题。' : 'Device themes unavailable.';
  const width = gtMd ? 170 : 136;
  const choose = (guid: string) => {
    setChoice(guid);
    setNotice(undefined);
    setRetry(false);
  };

  const apply = useCallback(async () => {
    if (submitting.current || !result || (selected && !item)) return;
    submitting.current = true;
    setBusy(true);
    setNotice(undefined);
    try {
      const outcome =
        await backgroundApiProxy.serviceHardwarePortfolioSync.applyHardwareTheme(
          {
            dbDeviceId: device.id,
            guid: selected,
            version: item?.version,
            portfolioGradient: item?.portfolio_gradient,
          },
        );
      if (
        outcome.themeGuid !== selected ||
        outcome.portfolioStatus === 'unconfirmed'
      ) {
        setRetry(true);
        setNotice(
          zh
            ? '请重连设备后重试，以确认当前主题。'
            : 'Reconnect and retry to verify the active theme.',
        );
        return;
      }
      clearPendingDeviceTheme(device);
      confirmDeviceThemeReadback({ device, activeThemeGuid: selected || null });
      setApplied(selected);
      setRetry(false);
      if (outcome.portfolioStatus === 'updated') {
        setNotice(
          zh ? '主题与资产配色已更新。' : 'Theme and Portfolio colors updated.',
        );
      } else {
        setNotice(
          zh
            ? '主题已应用，配色将在下次资产同步时更新。'
            : 'Theme applied. Colors will update on the next Portfolio sync.',
        );
      }
    } catch (error) {
      if (errorToastUtils.isUserCancelStyleError(error)) {
        setChoice(undefined);
        setRetry(false);
        return;
      }
      setRetry(true);
      const deviceTheme = await backgroundApiProxy.serviceHardware
        .readBackDeviceTheme({ dbDeviceId: device.id })
        .catch(() => undefined);
      if (
        deviceTheme?.verified &&
        (deviceTheme.activeThemeGuid ?? '') === selected
      ) {
        confirmDeviceThemeReadback({
          device,
          activeThemeGuid: selected || null,
        });
        setApplied(selected);
        setNotice(
          zh
            ? '主题已应用，资产配色尚未确认。请重试。'
            : 'Theme applied. Retry to confirm Portfolio colors.',
        );
        return;
      }
      setNotice(
        zh
          ? '更新未完成。重试时将核对设备主题，继续未完成的步骤。'
          : 'Update incomplete. Retry to check the device theme and finish applying colors.',
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }, [device, item, result, selected, zh]);

  const pending =
    applied === undefined &&
    result?.pendingGuid === current &&
    current === selected;
  const pendingText = zh
    ? '资产配色待更新，可重试或等待下次同步。'
    : 'Portfolio colors are pending. Retry or wait for the next sync.';
  const previewText = zh
    ? '轻点预览图切换首页和资产视图。'
    : 'Tap the preview to switch between Home and Portfolio.';
  const title = zh ? '设备主题' : 'Device theme';
  const retryText = intl.formatMessage({ id: ETranslations.global_retry });
  const renderChoice = (option?: IHardwareTheme) => {
    const guid = option?.guid ?? '';
    const name = option?.name ?? (zh ? '默认' : 'Default');
    return (
      <YStack key={guid || 'default'} width="50%" p="$1">
        <ListItem
          render="button"
          role="button"
          disabled={busy}
          aria-pressed={selected === guid}
          testID={`hardware-theme-choice-${guid || 'default'}`}
          onPress={() => choose(guid)}
          bg="$bgSubdued"
          borderWidth={1.5}
          borderColor={selected === guid ? '$borderActive' : '$transparent'}
          mx="$0"
          px="$2"
        >
          <Image
            width={30}
            height={48}
            borderRadius="$1"
            resizeMode="contain"
            source={
              option
                ? { uri: option.previews.find((t) => t.scene === 'home')?.url }
                : themeDemoHomeImages.default
            }
          />
          <ListItem.Text
            flexShrink={1}
            primary={name}
            primaryTextProps={{ numberOfLines: 2, size: '$bodyMdMedium' }}
          />
        </ListItem>
      </YStack>
    );
  };
  return (
    <Page scrollEnabled safeAreaEnabled>
      <Page.Header title={title} />
      <Page.Body px="$4" py="$3">
        {result ? (
          <XStack
            gap="$4"
            flexDirection="column"
            $gtMd={{ flexDirection: 'row', alignItems: 'flex-start' }}
          >
            <YStack
              render="button"
              role="button"
              aria-label={zh ? '切换预览' : 'Switch preview'}
              onPress={() => setShowHome((value) => !value)}
              alignItems="center"
              justifyContent="center"
              width={gtMd ? 220 : '100%'}
              bg="$bgSubdued"
              borderRadius="$4"
              py="$3"
            >
              <Image
                source={preview ? { uri: preview } : defaultImage}
                width={width}
                height={Math.round((width * 813) / 480)}
                borderRadius="$3"
                resizeMode="contain"
              />
            </YStack>
            <YStack gap="$3" minWidth={0} $gtMd={{ flex: 1 }}>
              <SegmentControl
                fullWidth
                value={category}
                options={[
                  {
                    value: 'colors',
                    label: zh ? '纯色' : 'Colors',
                    disabled: busy,
                  },
                  {
                    value: 'featured',
                    label: zh ? '特色' : 'Featured',
                    disabled:
                      busy || !items.some((t) => t.category === 'featured'),
                  },
                ]}
                onChange={(value) => {
                  if (value !== category)
                    choose(
                      items.find(
                        (t) => t.category === value && t.guid === current,
                      )?.guid ??
                        (value === 'colors'
                          ? ''
                          : (items.find((t) => t.category === 'featured')
                              ?.guid ?? '')),
                    );
                }}
              />
              <XStack flexWrap="wrap" mx="$-1">
                {category === 'colors' ? renderChoice() : null}
                {items
                  .filter((t) => t.category === category)
                  .map((t) => renderChoice(t))}
              </XStack>
              <SizableText size="$bodySm" color="$textSubdued">
                {notice ?? (pending ? pendingText : previewText)}
              </SizableText>
            </YStack>
          </XStack>
        ) : (
          <YStack gap="$3" alignItems="center">
            <SizableText>{isLoading ? loadingLabel : errorLabel}</SizableText>
            {isLoading ? null : (
              <Button testID="hardware-theme-reload" onPress={() => void run()}>
                {retryText}
              </Button>
            )}
          </YStack>
        )}
      </Page.Body>
      <Page.Footer
        onCancel={() => pop()}
        cancelButtonProps={{ disabled: busy }}
        onConfirm={() => void apply()}
        onConfirmText={retry || pending ? retryText : undefined}
        confirmButtonProps={{
          loading: busy,
          disabled:
            busy ||
            !result ||
            (!retry &&
              selected === current &&
              (applied !== undefined || result.pendingGuid !== selected)),
        }}
      />
    </Page>
  );
}
