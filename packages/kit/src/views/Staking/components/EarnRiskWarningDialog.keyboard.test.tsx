/** @jest-environment jsdom */

import type { HTMLAttributes, MouseEvent, ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { showEarnRiskWarningDialog } from './EarnRiskWarningDialog';

const mockClose = jest.fn(async () => undefined);
const mockOpenUrl = jest.fn();
const mockSetAccepted = jest.fn(async (_value: boolean) => undefined);
const mockDialogShow = jest.fn((_options: { renderContent: ReactNode }) => ({
  close: mockClose,
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: { termsTag?: (chunks: string[]) => ReactNode },
    ) => (values?.termsTag ? <>I agree to {values.termsTag(['Terms'])}</> : id),
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    onPress,
    ...props
  }: {
    children?: ReactNode;
    onPress?: () => void;
  } & HTMLAttributes<HTMLDivElement>) =>
    createElement('div', { ...props, onClick: onPress }, children);
  return {
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Checkbox: ({
      value,
      onChange,
      shouldStopPropagation,
      containerProps: { flexShrink, ...containerProps } = {},
      my,
      testID,
    }: {
      value: boolean;
      onChange: (value: boolean) => void;
      shouldStopPropagation?: boolean;
      containerProps?: HTMLAttributes<HTMLDivElement> & { flexShrink?: number };
      my?: string;
      testID?: string;
    }) =>
      createElement('div', {
        ...containerProps,
        'data-flex-shrink': flexShrink,
        'data-my': my,
        'data-testid': testID,
        onClick: (event: MouseEvent<HTMLDivElement>) => {
          if (shouldStopPropagation) event.stopPropagation();
          onChange(!value);
        },
      }),
    Button: ({
      children,
      disabled,
      onPress,
    }: {
      children?: ReactNode;
      disabled?: boolean;
      onPress?: () => void;
    }) => (
      <button type="button" disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
    Dialog: {
      show: (options: { renderContent: ReactNode }) => mockDialogShow(options),
    },
    useDialogInstance: () => ({ close: mockClose }),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isRuntimeBrowser: true },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => {
    mockOpenUrl(url);
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: {
      page: {
        earnRiskDisclaimerAgree: jest.fn(),
        earnRiskDisclaimerReject: jest.fn(),
      },
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      earnExtra: {
        getRiskDisclaimerAccepted: async () => false,
        setRiskDisclaimerAccepted: (value: boolean) => mockSetAccepted(value),
      },
    },
  },
}));

beforeEach(() => {
  mockDialogShow.mockClear();
  mockOpenUrl.mockClear();
  mockSetAccepted.mockClear();
  platformEnv.isNative = false;
});

function expectFirstLineAlignment(checkbox: HTMLElement) {
  expect({
    gap: checkbox.parentElement?.getAttribute('gap'),
    shrink: checkbox.dataset.flexShrink,
    padding: checkbox.getAttribute('py'),
    margin: checkbox.dataset.my,
  }).toEqual({ gap: '$2', shrink: '0', padding: '$0', margin: '$0' });
}

it('allows keyboard acknowledgement without enabling confirmation prematurely', async () => {
  void showEarnRiskWarningDialog({
    provider: 'test',
    symbol: 'USDC',
    title: 'Risk',
  });
  await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
  const options = mockDialogShow.mock.calls[0]?.[0];
  if (!options) throw new OneKeyLocalError('Risk dialog was not shown');
  render(options.renderContent);
  const confirm = screen.getByRole('button', { name: 'global.confirm' });
  const checkbox = screen.getByRole('checkbox', { name: /I agree to Terms/ });
  expectFirstLineAlignment(checkbox);
  expect(confirm).toHaveProperty('disabled', true);
  checkbox.focus();
  fireEvent.keyDown(checkbox, { key: ' ' });
  expect(checkbox.getAttribute('aria-checked')).toBe('true');
  expect(confirm).toHaveProperty('disabled', false);
  fireEvent.keyDown(checkbox, { key: ' ', repeat: true });
  expect(checkbox.getAttribute('aria-checked')).toBe('true');
  fireEvent.keyDown(checkbox, { key: ' ' });
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  expect(confirm).toHaveProperty('disabled', true);
  fireEvent.click(checkbox);
  expect(checkbox.getAttribute('aria-checked')).toBe('true');
  expect(confirm).toHaveProperty('disabled', false);
  fireEvent.click(checkbox);
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  expect(confirm).toHaveProperty('disabled', true);
  const terms = screen.getByRole('link', { name: 'Terms' });
  fireEvent.click(terms);
  await waitFor(() => expect(mockOpenUrl).toHaveBeenCalledTimes(1));
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  terms.focus();
  fireEvent.keyDown(terms, { key: 'Enter' });
  await waitFor(() => expect(mockOpenUrl).toHaveBeenCalledTimes(2));
  fireEvent.keyDown(terms, { key: 'Enter', repeat: true });
  expect(mockOpenUrl).toHaveBeenCalledTimes(2);
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  expect(confirm).toHaveProperty('disabled', true);
});

it('records consent only after desktop confirmation', async () => {
  const result = showEarnRiskWarningDialog({
    provider: 'test',
    symbol: 'USDC',
    title: 'Risk',
  });
  await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
  const options = mockDialogShow.mock.calls[0]?.[0];
  if (!options) throw new OneKeyLocalError('Risk dialog was not shown');
  render(options.renderContent);
  const confirm = screen.getByRole('button', { name: 'global.confirm' });
  expect(mockSetAccepted).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(confirm);
  await expect(result).resolves.toBe(true);
  expect(mockSetAccepted).toHaveBeenCalledWith(true);
});

it('preserves checkbox click behavior on native', async () => {
  platformEnv.isNative = true;
  void showEarnRiskWarningDialog({
    provider: 'test',
    symbol: 'USDC',
    title: 'Risk',
  });
  await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
  const options = mockDialogShow.mock.calls[0]?.[0];
  if (!options) throw new OneKeyLocalError('Risk dialog was not shown');
  render(options.renderContent);
  const confirm = screen.getByRole('button', { name: 'global.confirm' });
  const checkbox = screen.getByTestId('earn-risk-warning-checkbox');
  expectFirstLineAlignment(checkbox);
  expect(confirm).toHaveProperty('disabled', true);
  fireEvent.click(checkbox);
  expect(confirm).toHaveProperty('disabled', false);
  fireEvent.click(checkbox);
  expect(confirm).toHaveProperty('disabled', true);
});
