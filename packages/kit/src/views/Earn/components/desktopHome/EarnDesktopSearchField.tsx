import { useIntl } from 'react-intl';

import { Icon, SearchBar, Stack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

const CONTAINER_BASE = {
  borderRadius: '$full',
  bg: '$bgStrong',
  borderColor: '$transparent',
  overflow: 'hidden',
} as const;
const WIDE_CONTAINER_PROPS = { ...CONTAINER_BASE, w: 220 } as const;
// As tall as the pills and the network filter it shares a row with
const DESKTOP_CONTAINER_PROPS = { ...WIDE_CONTAINER_PROPS, h: 32 } as const;
const NARROW_CONTAINER_PROPS = { ...CONTAINER_BASE, w: '100%' } as const;
// Room for the search icon drawn over the input's start
const INPUT_STYLE = { pl: 32 } as const;

// The Earn and Loans tabs' search pill
export function EarnDesktopSearchField({
  testID,
  value,
  onChangeText,
  isWide = true,
  autoFocus,
}: {
  testID: string;
  value: string;
  onChangeText: (text: string) => void;
  // Opened from a search button, it takes the keyboard at once
  autoFocus?: boolean;
  /**
   * 220 px beside the filters; otherwise the search takes the rest of the
   * row, so a longer pill label doesn't move its far edge
   */
  isWide?: boolean;
}) {
  const intl = useIntl();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const wideContainerProps = isDesktopDesign
    ? DESKTOP_CONTAINER_PROPS
    : WIDE_CONTAINER_PROPS;
  return (
    <Stack
      position="relative"
      width={isWide ? 220 : undefined}
      flex={isWide ? undefined : 1}
      minWidth={0}
    >
      <SearchBar
        testID={testID}
        size="small"
        value={value}
        placeholder={intl.formatMessage({
          id: ETranslations.global_search,
        })}
        onChangeText={onChangeText}
        autoFocus={autoFocus}
        containerProps={isWide ? wideContainerProps : NARROW_CONTAINER_PROPS}
        leftIconName={undefined}
        InputComponentStyle={INPUT_STYLE}
      />
      <Stack position="absolute" left={9} top="50%" y={-9} pointerEvents="none">
        <Icon name="SearchOutline" size="$4.5" color="$iconSubdued" />
      </Stack>
    </Stack>
  );
}
