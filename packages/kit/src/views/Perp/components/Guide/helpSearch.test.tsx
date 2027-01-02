/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { WebAccountPanelArticles } from '@onekeyhq/kit/src/components/TabPageHeader/components/WebAccountPanel/WebAccountPanelArticles';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { PerpGuideContent } from './PerpGuideContent';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
  openUrlInDiscovery: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));

jest.mock(
  '@onekeyhq/kit/src/components/TabPageHeader/components/WebAccountPanel/atoms/WebAccountPanelListItem',
  () => ({ WebAccountPanelListItem: () => null }),
);

jest.mock(
  '@onekeyhq/kit/src/components/TabPageHeader/components/WebAccountPanel/atoms/WebAccountPanelSectionTitle',
  () => ({ WebAccountPanelSectionTitle: () => null }),
);

jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: PropsWithChildren) => <>{children}</>;
  const { TextInput } =
    jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Divider: () => null,
    Icon: () => null,
    ScrollView: Stack,
    SearchBar: TextInput,
    SizableText: () => null,
    XStack: Stack,
    YStack: Stack,
  };
});

describe.each([
  ['the Perps guide', () => <PerpGuideContent />],
  [
    'the account panel',
    () => <WebAccountPanelArticles onRequestClose={() => {}} />,
  ],
])('help search of %s', (_, renderContent) => {
  beforeEach(() => jest.clearAllMocks());

  // A public test vector, 32 bytes in hex and a text in the form of a key.
  it.each([
    ['how to set a stop loss', '?q=how%20to%20set%20a%20stop%20loss'],
    [`${'abandon '.repeat(11)}about`, ''],
    [`0x${'0'.repeat(63)}1`, ''],
    ['5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf', ''],
  ])('opens the help center for %j with %j', async (text, query) => {
    render(renderContent());
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(openUrlExternal).toHaveBeenCalledTimes(1));
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://help.onekey.so${query}`,
    );
  });
});
