/** @jest-environment jsdom */

import { ListItemIconButton } from '.';

import { render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

jest.mock('@onekeyhq/components', () => ({
  ActionList: ({ items }: { items: { label: string }[] }) => (
    <div>
      {items.map(({ label }) => (
        <span key={label}>{label}</span>
      ))}
    </div>
  ),
  useClipboard: () => ({ copyText: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: { IconButton: () => null },
}));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../../../Home/pages/urlAccount/urlAccountUtils', () => ({}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

it('keeps copy and edit available while hiding Portfolio for a retired contact', () => {
  const contact = { id: 'contact', address: 'saved-address' };
  const { rerender } = render(
    <ListItemIconButton {...contact} networkId="dot--polkadot" />,
  );
  expect(screen.getByText(ETranslations.global_portfolio)).toBeTruthy();

  rerender(<ListItemIconButton {...contact} networkId="dot--manta" />);
  expect(screen.queryByText(ETranslations.global_portfolio)).toBeNull();
  expect(screen.getByText(ETranslations.global_copy_address)).toBeTruthy();
  expect(screen.getByText(ETranslations.global_edit)).toBeTruthy();
});
