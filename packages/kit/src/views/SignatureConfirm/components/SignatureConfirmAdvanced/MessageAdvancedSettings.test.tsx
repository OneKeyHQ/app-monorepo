/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { MessageAdvancedSettings } from './MessageAdvancedSettings';

const mockCopy = jest.fn<void, [string]>();
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  SegmentControl: ({
    options,
    onChange,
  }: {
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  }) => (
    <>
      {options.map(({ value, label }) => (
        <button type="button" key={value} onClick={() => onChange(value)}>
          {label}
        </button>
      ))}
    </>
  ),
  YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('./AdvancedSettings', () => ({
  AdvancedSettings: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('../SignatureConfirmDataViewer', () => ({
  DataViewerTab: ({
    dataGroup,
    showCopy,
  }: {
    dataGroup: { data: string }[];
    showCopy: boolean;
  }) => (
    <button
      type="button"
      disabled={!showCopy}
      onClick={() => mockCopy(dataGroup[0].data)}
    >
      {dataGroup[0].data}
    </button>
  ),
}));

it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
  'displays and copies the reviewed %s text unchanged',
  (type) => {
    const messageText = '{"message":{"amount":9007199254740993}}';
    render(
      <MessageAdvancedSettings
        unsignedMessage={{ type, message: messageText.replace('993', '992') }}
        review={{
          text: messageText,
          original: messageText.replace('993', '992'),
        }}
      />,
    );
    const copy = screen.getByRole('button', { name: messageText });
    expect(copy.textContent).toBe(messageText);
    fireEvent.click(copy);
    expect(mockCopy).toHaveBeenLastCalledWith(messageText);
    fireEvent.click(screen.getByRole('button', { name: 'raw_data__title' }));
    const raw = messageText.replace('993', '992');
    expect(copy.textContent).toBe(raw);
    fireEvent.click(copy);
    expect(mockCopy).toHaveBeenLastCalledWith(raw);
    fireEvent.click(screen.getByRole('button', { name: 'settings.sign_text' }));
    expect(copy.textContent).toBe(messageText);
  },
);
