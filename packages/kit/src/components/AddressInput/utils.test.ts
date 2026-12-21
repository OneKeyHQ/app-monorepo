import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  getAddressValidateTranslationId,
  shouldShowAddressQuerySpinner,
} from './utils';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

it('shows invoice guidance only for invalid Lightning recipients', () => {
  const { lightning, tlightning, btc } = getNetworkIdsMap();
  for (const id of [lightning, tlightning, 'lightningspark--0']) {
    expect(getAddressValidateTranslationId('invalid', id)).toBe(
      ETranslations.send_invalid_lightning_payment_request,
    );
    expect(getAddressValidateTranslationId('unknown', id)).toBe(
      ETranslations.send_check_request_error,
    );
  }
  expect(getAddressValidateTranslationId('invalid', btc)).toBe(
    ETranslations.send_address_invalid,
  );
});

describe('shouldShowAddressQuerySpinner', () => {
  it('never shows the spinner when idle', () => {
    expect(shouldShowAddressQuerySpinner({ loading: false, result: {} })).toBe(
      false,
    );
    expect(shouldShowAddressQuerySpinner({ loading: undefined })).toBe(false);
  });

  it('shows the spinner for the first query of an input', () => {
    expect(shouldShowAddressQuerySpinner({ loading: true })).toBe(true);
    expect(shouldShowAddressQuerySpinner({ loading: true, result: {} })).toBe(
      true,
    );
  });

  it('keeps the previous badges while re-validating the same input', () => {
    expect(
      shouldShowAddressQuerySpinner({
        loading: true,
        result: {
          input: '0xabc',
          validStatus: 'valid',
          walletAccountName: 'Wallet / Account #1',
        },
      }),
    ).toBe(false);
  });

  it('shows the spinner when retrying after an unknown status', () => {
    expect(
      shouldShowAddressQuerySpinner({
        loading: true,
        result: { input: '0xabc', validStatus: 'unknown' },
      }),
    ).toBe(true);
  });
});
