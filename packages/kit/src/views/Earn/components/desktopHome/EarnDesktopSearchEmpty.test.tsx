/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';

import { EarnDesktopSearchEmpty } from './EarnDesktopSearchEmpty';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: ({
      children,
      onPress,
    }: {
      children: ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

it.each([
  {
    locale: 'en-US' as const,
    kind: 'tokens' as const,
    title: 'No tokens match “ETH & USDC”',
    clear: 'Clear search',
  },
  {
    locale: 'zh-CN' as const,
    kind: 'pairs' as const,
    title: '没有与“ETH & USDC”匹配的借贷组合',
    clear: '清除搜索',
  },
])(
  'shows the searched $kind and clears it in $locale',
  async ({ locale, kind, title, clear }) => {
    const messages = await loadLocaleMessages(locale);
    const onClear = jest.fn();
    render(
      <IntlProvider locale={locale} messages={messages}>
        <EarnDesktopSearchEmpty
          kind={kind}
          query="  ETH & USDC  "
          onClear={onClear}
          testID="clear"
        >
          <span />
        </EarnDesktopSearchEmpty>
      </IntlProvider>,
    );
    expect(screen.getByText(title)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: clear }));
    expect(onClear).toHaveBeenCalledTimes(1);
  },
);
