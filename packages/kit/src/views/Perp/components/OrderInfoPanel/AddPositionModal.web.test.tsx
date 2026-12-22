/** @jest-environment jsdom */
import { fireEvent, render } from '@testing-library/react';

import AddPositionForm from './AddPositionModal.web';

const mockLoadForm = jest.fn();
jest.mock('./AddPositionModal.tsx', () => {
  mockLoadForm();
  return {
    __esModule: true,
    default: ({ coin, onClose }: { coin: string; onClose: () => void }) => (
      <button type="button" onClick={onClose}>
        {coin}
      </button>
    ),
  };
});
jest.mock('@onekeyhq/components', () => ({
  Spinner: () => null,
  Stack: 'div',
}));

it('loads Add Position on first mount and uses the current dialog on reopen', async () => {
  const closeFirst = jest.fn();
  const closeSecond = jest.fn();
  expect(mockLoadForm).not.toHaveBeenCalled();
  const first = render(
    <AddPositionForm
      coin="ETH"
      accountAddress="first"
      isBuy
      onClose={closeFirst}
    />,
  );
  await first.findByText('ETH');
  first.unmount();
  const second = render(
    <AddPositionForm
      coin="BTC"
      accountAddress="second"
      isBuy={false}
      onClose={closeSecond}
    />,
  );
  fireEvent.click(await second.findByText('BTC'));
  expect(closeSecond).toHaveBeenCalledTimes(1);
  expect(closeFirst).not.toHaveBeenCalled();
  expect(mockLoadForm).toHaveBeenCalledTimes(1);
});
