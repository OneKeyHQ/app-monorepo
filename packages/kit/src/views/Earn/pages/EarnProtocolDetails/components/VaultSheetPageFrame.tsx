import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { Page, ScrollView } from '@onekeyhq/components';
import type {
  IScrollViewProps,
  IStackNavigationOptions,
} from '@onekeyhq/components';

import { EarnTestIDs } from '../../../testIDs';

/**
 * The vault page as the Earn panel pushes it in its own sheet (P490): the
 * modal's header, whose Back returns to the form as it was left, in place of
 * the Earn tab's header and breadcrumb
 */
export function VaultSheetPageFrame({
  title,
  headerRight,
  onScroll,
  footer,
  children,
}: {
  title?: ReactNode;
  headerRight?: ReturnType<NonNullable<IStackNavigationOptions['headerRight']>>;
  onScroll?: IScrollViewProps['onScroll'];
  footer?: ReactNode;
  children: ReactNode;
}) {
  const renderTitle = useCallback(() => title ?? null, [title]);
  const renderRight = useCallback(() => headerRight ?? null, [headerRight]);
  return (
    <Page>
      <Page.Header
        headerTitle={renderTitle}
        // No right item at all rather than an empty one, which iOS draws as
        // a hollow glass button
        headerRight={headerRight ? renderRight : undefined}
      />
      <Page.Body>
        <ScrollView
          testID={EarnTestIDs.earnPage}
          onScroll={onScroll}
          scrollEventThrottle={onScroll ? 16 : undefined}
        >
          {children}
        </ScrollView>
      </Page.Body>
      {footer}
    </Page>
  );
}
