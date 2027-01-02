/** @jest-environment jsdom */
// From the broom through the real service, store and event to the empty page.
import type { ReactNode } from 'react';

import { TextEncoder } from 'util';

import { act, fireEvent, render, screen } from '@testing-library/react';
import 'fake-indexeddb/auto';

import type ServiceSettingClass from '@onekeyhq/kit-bg/src/services/ServiceSetting';

import RecentFeatures from './RecentFeatures';

let mockService: ServiceSettingClass;

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Page = ({ children }: { children?: ReactNode }) => <>{children}</>;
  Page.Header = ({ headerRight }: { headerRight: () => ReactNode }) =>
    headerRight();
  Page.Body = Page;
  return {
    ...jest.requireActual<object>('@onekeyhq/components'),
    Page,
    XStack: Box,
    Empty: ({ title }: { title: string }) => <p>{title}</p>,
    HeaderIconButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" aria-label="clear" onClick={onPress} />
    ),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: () => ({
      promise: Promise.resolve(),
      resolve: () => undefined,
      reset: () => undefined,
    }),
    useNetInfo: () => ({}),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    get serviceSetting() {
      return mockService;
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/MoreActionButton', () => ({
  MoreActionProvider: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('../components/RecentFeatureItem', () => ({
  RecentFeatureItem: ({ testID }: { testID: string }) => (
    <i data-testid={testID} />
  ),
}));
jest.mock('../hooks/useRecentFeatureActions', () => ({
  useRecentFeatureActions: () => ({ availability: {}, openers: {} }),
}));

// The store measures values with it, and jsdom has none.
Object.assign(globalThis, { TextEncoder });

it('shows the empty page once the broom has cleared the store', async () => {
  const ServiceSetting = jest.requireActual<{
    default: typeof ServiceSettingClass;
  }>('@onekeyhq/kit-bg/src/services/ServiceSetting').default;
  mockService = Object.create(
    ServiceSetting.prototype as object,
  ) as ServiceSettingClass;
  await mockService.recordRecentFeature({ id: 'notif' });
  render(<RecentFeatures />);
  await screen.findByTestId('recent-features-item-notif');

  await act(async () => {
    fireEvent.click(screen.getByLabelText('clear'));
  });

  await screen.findByText('recent_features_empty__title');
  expect(screen.queryByTestId('recent-features-item-notif')).toBeNull();
  expect(screen.queryByLabelText('clear')).toBeNull();
  expect(await mockService.getRecentFeatures()).toEqual([]);
});
