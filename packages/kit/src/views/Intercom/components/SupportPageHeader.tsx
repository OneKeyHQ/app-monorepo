import { useRef } from 'react';
import type { ReactNode } from 'react';

import { HeaderTitle } from '@react-navigation/elements';
import { useNavigationState, useRoute } from '@react-navigation/native';

import {
  HeaderButtonGroup,
  NavBackButton,
  NavCloseButton,
  Page,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useSupportNavigation } from '../hooks/useSupportNavigation';

type ISupportPageHeaderProps = {
  title?: string;
  headerTitle?: () => ReactNode;
};

// The navigation bar's own height and title style, so the header drawn here
// is the bar it stands in for.
const HEADER_HEIGHT = 52;
const TITLE_STYLE = { lineHeight: 28, fontWeight: '600' } as const;

function InPageHeader({ title, headerTitle }: ISupportPageHeaderProps) {
  const theme = useTheme();
  const navigation = useSupportNavigation();
  const { key } = useRoute();
  const index = useNavigationState((state) =>
    state.routes.findIndex((route) => route.key === key),
  );
  // After a pop the navigator's state no longer lists this page while it still
  // slides out, and its arrow must not turn into a close button then.
  const lastIndex = useRef(index);
  if (index >= 0) lastIndex.current = index;
  return (
    <>
      <Page.Header headerShown={false} />
      <XStack
        testID="support-page-header"
        height={HEADER_HEIGHT}
        px="$5"
        alignItems="center"
      >
        <HeaderButtonGroup mr="$3">
          {lastIndex.current > 0 ? (
            <NavBackButton onPress={navigation.pop} />
          ) : (
            <NavCloseButton onPress={navigation.close} />
          )}
        </HeaderButtonGroup>
        <YStack flexShrink={1} ml="$1">
          {headerTitle ? (
            headerTitle()
          ) : (
            <HeaderTitle
              tintColor={theme.text.val}
              allowFontScaling={false}
              style={TITLE_STYLE}
            >
              {title}
            </HeaderTitle>
          )}
        </YStack>
      </XStack>
    </>
  );
}

// The header of a support page pushed onto the support home.
//
// On web, desktop and the extension the modal navigator slides only a page's
// body: the page's navigation bar stands still at the top, over the page
// underneath, from the first frame of a push until the page is removed after a
// pop. The support home draws its own header, so that bar covered it for the
// whole slide. There the navigation bar stays off (see the router) and the
// page draws the same header itself, which moves with it. On iOS and Android
// the navigation bar belongs to its screen and moves with it.
export function SupportPageHeader(props: ISupportPageHeaderProps) {
  return platformEnv.isNative ? (
    <Page.Header {...props} />
  ) : (
    <InPageHeader {...props} />
  );
}
