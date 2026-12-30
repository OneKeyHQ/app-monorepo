import { useIntl } from 'react-intl';

import { IconButton } from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';

// The sidebar frame spans 18 of 25 SVG units. Match the chart controls'
// ~16px visible glyph without changing the button or its hit area.
const SIDEBAR_ICON_SCALE = 1.1;

const SIDEBAR_BUTTONS = {
  market: {
    expand: PerpTestIDs.ExpandMarketSidebar,
    collapse: PerpTestIDs.CollapseMarketSidebar,
    label: ETranslations.global_market,
  },
  orderBook: {
    expand: PerpTestIDs.ExpandOrderBook,
    collapse: PerpTestIDs.CollapseOrderBook,
    label: ETranslations.perps_order_book,
  },
};

export function PerpSidebarToggle({
  panel,
  collapsed = false,
  onPress,
}: {
  panel: keyof typeof SIDEBAR_BUTTONS;
  collapsed?: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  const button = SIDEBAR_BUTTONS[panel];
  const title = intl.formatMessage({
    id: collapsed
      ? ETranslations.shortcut_show_sidebar
      : ETranslations.shortcut_hide_sidebar,
  });
  // Both sidebar glyphs draw the pane on the left. Mirror the entire
  // glyph so the divider as well as the arrow matches the order book.
  const mirror = panel === 'orderBook';
  return (
    <IconButton
      testID={collapsed ? button.expand : button.collapse}
      icon={collapsed ? 'SidebarRightArrowCustom' : 'SidebarLeftArrowCustom'}
      iconSize="$5"
      {...HEADER_ICON_BUTTON_STYLE_PROPS}
      iconProps={{
        ...HEADER_ICON_BUTTON_STYLE_PROPS.iconProps,
        scaleX: mirror ? -SIDEBAR_ICON_SCALE : SIDEBAR_ICON_SCALE,
        scaleY: SIDEBAR_ICON_SCALE,
      }}
      size="small"
      variant="tertiary"
      alignSelf="center"
      title={title}
      accessibilityLabel={`${intl.formatMessage({ id: button.label })} ${title}`}
      tooltipProps={{ triggerAsChild: 'except-style' }}
      onPress={onPress}
    />
  );
}
