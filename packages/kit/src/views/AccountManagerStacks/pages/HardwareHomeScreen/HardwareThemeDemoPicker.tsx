import { useIntl } from 'react-intl';

import {
  Image,
  SegmentControl,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';

import {
  colorThemeIds,
  featuredThemeIds,
  themeOptions,
} from './hardwareThemeDemoPresets';

import type { IThemeDemoId } from './hardwareThemeDemo';

export default function HardwareThemeDemoPicker({
  current,
  selected,
  onSelect,
  disabled = false,
}: {
  current: IThemeDemoId;
  selected: IThemeDemoId;
  onSelect: (id: IThemeDemoId) => void;
  disabled?: boolean;
}) {
  const { locale } = useIntl();
  const zh = locale.startsWith('zh');

  const { gtMd } = useMedia();
  const featured = 'icons' in themeOptions[selected];
  const ids = featured ? featuredThemeIds : colorThemeIds;
  const tileSize = gtMd ? 44 : 36;

  return (
    <YStack gap="$3">
      <SegmentControl
        fullWidth
        exposePressedState
        value={featured ? 'featured' : 'colors'}
        options={[
          {
            value: 'colors',
            label: zh ? '纯色' : 'Colors',
            disabled,
            testID: 'hardware-theme-colors',
          },
          {
            value: 'featured',
            label: zh ? '特色' : 'Featured',
            disabled,
            testID: 'hardware-theme-featured',
          },
        ]}
        onChange={(value) => {
          const next = value === 'featured' ? featuredThemeIds : colorThemeIds;
          if (!disabled && !next.includes(selected)) {
            onSelect(next.includes(current) ? current : next[0]);
          }
        }}
      />
      <XStack
        testID="hardware-theme-picker"
        role="group"
        aria-label={zh ? '设备主题' : 'Device theme'}
        flexWrap="wrap"
        rowGap="$2"
        mx="$-1"
      >
        {ids.map((id) => {
          const option = themeOptions[id];
          const name = option[zh ? 'zh' : 'en'];
          const active = id === selected;
          return (
            <Stack key={id} width="50%" px="$1">
              <ListItem
                render="button"
                role="button"
                tabIndex={disabled ? -1 : 0}
                disabled={disabled}
                aria-pressed={active}
                aria-label={name}
                testID={`hardware-theme-choice-${id}`}
                onPress={() => onSelect(id)}
                height={featured ? 88 : 64}
                justifyContent="center"
                flexDirection="column"
                alignItems="stretch"
                mx="$0"
                px="$2"
                py="$2"
                gap="$1.5"
                bg="$bgSubdued"
                borderWidth={1.5}
                borderColor={active ? '$borderActive' : '$transparent'}
                focusVisibleStyle={{
                  outlineWidth: 2,
                  outlineStyle: 'solid',
                  outlineColor: '$focusRing',
                }}
              >
                {'icons' in option ? (
                  <XStack
                    height={44}
                    alignItems="center"
                    justifyContent="center"
                    gap="$1.5"
                  >
                    {option.icons.map((icon) => (
                      <Image
                        key={icon}
                        source={icon}
                        width={tileSize}
                        height={tileSize}
                        borderRadius={tileSize * 0.18}
                        resizeMode="contain"
                      />
                    ))}
                  </XStack>
                ) : (
                  <XStack
                    height="$5"
                    overflow="hidden"
                    borderRadius="$1.5"
                    alignItems="stretch"
                  >
                    <Stack flex={1} bg={option.main} />
                    <Stack flex={1} bg={option.soft} />
                  </XStack>
                )}
                <XStack
                  gap="$1"
                  alignItems="center"
                  justifyContent={featured ? 'center' : 'space-between'}
                >
                  <ListItem.Text
                    flexShrink={1}
                    primary={name}
                    primaryTextProps={{
                      size: '$bodyMdMedium',
                      numberOfLines: 1,
                    }}
                  />
                </XStack>
              </ListItem>
            </Stack>
          );
        })}
      </XStack>
    </YStack>
  );
}
