import { createIntl } from 'react-intl';

import { Dialog } from '@onekeyhq/components';

import { showPrivateSendGuideDialog } from './components/PrivateSendGuideDialog';

jest.mock('@onekeyhq/components', () => ({ Dialog: { show: jest.fn() } }));
jest.mock('@onekeyhq/kit/src/components/TermsOfUseLink', () => ({
  ExplainerDialogScrollView: () => null,
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));

it('waits for the private send guide to close before restoring keypad focus', async () => {
  const focus = jest.fn();
  const intl = createIntl({ locale: 'en', onError: jest.fn() });
  showPrivateSendGuideDialog({ intl, onClose: focus });
  expect(focus).not.toHaveBeenCalled();
  const [guide] = jest.mocked(Dialog.show).mock.calls[0];
  await guide.onClose?.();
  expect(focus).toHaveBeenCalledTimes(1);
});
