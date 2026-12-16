/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import { PrivacyRegionNotice } from '@onekeyhq/kit/src/components/PrivacyRegionNotice';

jest.mock('@onekeyhq/components', () => ({
  Notice: ({
    testID,
    description,
    action,
  }: {
    testID: string;
    description: string;
    action: {
      primary: string;
      primaryTestID: string;
      onPrimaryPress: () => void;
    };
  }) => (
    <div data-testid={testID}>
      <span data-testid={`${testID}-description`}>{description}</span>
      <button
        type="button"
        data-testid={action.primaryTestID}
        onClick={action.onPrimaryPress}
      >
        {action.primary}
      </button>
    </div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

it('uses the Private Send copy and keeps the redetect flow for send', () => {
  const onRedetect = jest.fn(() => Promise.resolve());
  render(
    <PrivacyRegionNotice
      feature="send"
      isChecking={false}
      onRedetect={onRedetect}
    />,
  );

  expect(
    screen.getByTestId('send-privacy-region-notice-description').textContent,
  ).toBe('private_send_region_restricted__desc');
  const button = screen.getByTestId('send-privacy-region-redetect');
  expect(button.textContent).toBe('private_send_region_restricted__action');

  fireEvent.click(button);
  expect(onRedetect).toHaveBeenCalledTimes(1);
});

it('keeps the shared redetect copy for Swap privacy mode', () => {
  render(
    <PrivacyRegionNotice
      feature="swap"
      isChecking={false}
      onRedetect={() => Promise.resolve()}
    />,
  );

  expect(
    screen.getByTestId('swap-privacy-region-notice-description').textContent,
  ).toBe('trade_privacy_mode_region_restricted__desc');
  expect(screen.getByTestId('swap-privacy-region-redetect').textContent).toBe(
    'redetect__action',
  );
});
