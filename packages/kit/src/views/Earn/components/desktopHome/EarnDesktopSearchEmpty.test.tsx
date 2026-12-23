/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';

import { EarnDesktopSearchEmpty } from './EarnDesktopSearchEmpty';

jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  // The product's empty state, showing what it was given
  Empty: ({
    testID,
    illustration,
    title,
    description,
    buttonProps,
  }: {
    testID?: string;
    illustration?: string;
    title?: ReactNode;
    description?: ReactNode;
    buttonProps?: {
      testID?: string;
      variant?: string;
      size?: string;
      loading?: boolean;
      onPress?: () => void;
      children?: ReactNode;
    };
  }) => (
    <div data-testid={testID} data-illustration={illustration}>
      <span>{title}</span>
      {description ? <p>{description}</p> : null}
      {buttonProps ? (
        <button
          type="button"
          data-testid={buttonProps.testID}
          data-variant={buttonProps.variant ?? 'its own'}
          data-size={buttonProps.size ?? 'its own'}
          data-loading={buttonProps.loading ? 'yes' : 'no'}
          onClick={buttonProps.onPress}
        >
          {buttonProps.children}
        </button>
      ) : null}
    </div>
  ),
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
    const { container } = render(
      <IntlProvider locale={locale} messages={messages}>
        <EarnDesktopSearchEmpty
          kind={kind}
          query="  ETH & USDC  "
          onClear={onClear}
          testID="clear"
        />
      </IntlProvider>,
    );
    expect(screen.getByText(title)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: clear }));
    expect(onClear).toHaveBeenCalledTimes(1);
    // OK-69504: a search that has ended shows the line and the way back, under
    // the searches' own picture, and no grey rows of a list still loading
    const empty = container.firstElementChild as HTMLElement;
    expect(empty.dataset.illustration).toBe('QuestionMark');
    expect(empty.children).toHaveLength(2);
    expect(screen.queryByTestId('earn-empty-ghost')).toBeNull();
  },
);
