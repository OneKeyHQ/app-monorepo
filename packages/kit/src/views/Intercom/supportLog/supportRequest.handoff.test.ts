import type { ISupportLogHandoffRequest } from '@onekeyhq/shared/src/modules3rdParty/intercom/extensionSupportLogHandoff';
import { notifyIntercomOpenFailed } from '@onekeyhq/shared/src/modules3rdParty/intercom/openFailure';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';

import { tryShowIntercom } from '../client';

import { showSupportLogConsentDialog } from './showSupportLogConsentDialog';
import {
  readSupportHandoffPhoto,
  removeSupportHandoffPhoto,
  stageSupportHandoffPhoto,
} from './supportHandoffPhoto';
import { startSupportLogUpload } from './supportLogJobs';
import {
  attachSupportLogs,
  claimSupportComposeUpload,
  contactSupportForError,
  getSupportCompose,
  listenForSupportHandoff,
} from './supportRequest';

import type { IntlShape } from 'react-intl';

const mockHandoff = jest.fn<Promise<void>, [ISupportLogHandoffRequest]>();
const mockPopup = { isExtensionUiPopup: true, isExtensionUiExpandTab: false };
const targetKey = 'onekeySupportLogHandoff:7';

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: { isReady: () => true } },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtensionUiPopup: true, isExtensionUiExpandTab: false },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      handOffExtensionSupportLogs: (handoff: ISupportLogHandoffRequest) =>
        mockHandoff(handoff),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/intercom/openFailure', () => ({
  notifyIntercomOpenFailed: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/extUtils', () => ({
  closeExtensionPopupAfterExpandTabOpen: jest.fn(),
}));

jest.mock('./showSupportLogConsentDialog', () => ({
  showSupportLogConsentDialog: jest.fn(),
}));

jest.mock('./supportLogJobs', () => ({
  startSupportLogUpload: jest.fn(),
}));

jest.mock('./supportHandoffPhoto', () => ({
  stageSupportHandoffPhoto: jest.fn(),
  readSupportHandoffPhoto: jest.fn(),
  removeSupportHandoffPhoto: jest.fn(async () => {}),
}));

jest.mock('../client', () => ({ tryShowIntercom: jest.fn() }));

jest.mock('../client/identity', () => ({
  getCurrentIntercomUserId: jest.fn(async () => null),
}));

const intl = { formatMessage: () => 'logs' } as unknown as IntlShape;
const errorContext = {
  title: 'Signing failed',
  diagnosticText: 'RequestId: r-1',
  occurredAt: 0,
};

async function flushHandoff() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('extension support handoff', () => {
  const storage = {
    get: jest.fn(),
    remove: jest.fn(),
  };
  const onChanged = {
    addListener: jest.fn(),
    removeListener: jest.fn(),
  };
  const tabs = { getCurrent: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(platformEnv, mockPopup);
    tabs.getCurrent.mockResolvedValue({ id: 7 });
    storage.get.mockResolvedValue({});
    storage.remove.mockResolvedValue(undefined);
    mockHandoff.mockResolvedValue(undefined);
    jest.mocked(showSupportLogConsentDialog).mockResolvedValue('upload');
    jest.mocked(startSupportLogUpload).mockReturnValue('log-job');
    jest.mocked(tryShowIntercom).mockResolvedValue(true);
    (globalThis as { chrome?: unknown }).chrome = {
      storage: { session: storage, onChanged },
      tabs,
    };
  });

  it('stages a selected photo and hands off the draft before closing the popup', async () => {
    const photo = {
      id: 'local-id',
      mime: 'image/png',
      size: 3,
      width: 1,
      height: 1,
    };
    const image = { ...photo, path: 'blob:popup', blob: new Blob(['img']) };
    jest.mocked(stageSupportHandoffPhoto).mockResolvedValue(photo);
    await expect(
      attachSupportLogs({
        intl,
        ownerUserId: null,
        requestId: 'r-1',
        errorContext,
        draft: 'My unsent message',
        image,
      }),
    ).resolves.toBeUndefined();

    expect(mockHandoff).toHaveBeenCalledWith({
      ownerUserId: null,
      conversationId: undefined,
      requestId: 'r-1',
      errorContext,
      draft: 'My unsent message',
      photo,
    });
    expect(stageSupportHandoffPhoto).toHaveBeenCalledWith(image);
    expect(closeExtensionPopupAfterExpandTabOpen).toHaveBeenCalledTimes(1);
  });

  it('keeps the popup open when the background cannot arrange the handoff', async () => {
    mockHandoff.mockRejectedValue(new Error('tab failed'));

    await attachSupportLogs({ intl, ownerUserId: null, draft: 'Keep this' });

    expect(closeExtensionPopupAfterExpandTabOpen).not.toHaveBeenCalled();
    expect(notifyIntercomOpenFailed).toHaveBeenCalledTimes(1);
  });

  it('restores a photo and draft and starts the upload once the composer claims them', async () => {
    Object.assign(platformEnv, {
      isExtensionUiPopup: false,
      isExtensionUiExpandTab: true,
    });
    const photo = {
      id: 'local-id',
      mime: 'image/png',
      size: 3,
      width: 1,
      height: 1,
    };
    const restoredPhoto = { ...photo, blob: new Blob(['img']) };
    jest.mocked(readSupportHandoffPhoto).mockResolvedValue(restoredPhoto);
    const pending = {
      ownerUserId: null,
      conversationId: '42',
      photo,
      draft: 'Resume in this conversation',
      expiresAt: Date.now() + 1000,
    };
    storage.get.mockResolvedValue({ [targetKey]: pending });
    jest.mocked(tryShowIntercom).mockImplementation(async (params) => {
      expect(getSupportCompose(params?.composeId)).toMatchObject({
        photo: restoredPhoto,
        draft: pending.draft,
      });
      expect(startSupportLogUpload).not.toHaveBeenCalled();
      expect(storage.remove).not.toHaveBeenCalled();
      return true;
    });

    const stop = listenForSupportHandoff(intl);
    await flushHandoff();

    expect(storage.get).toHaveBeenCalledWith(targetKey);
    expect(tryShowIntercom).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: '42',
        preserveSupportStack: true,
      }),
      null,
    );
    expect(storage.remove).toHaveBeenCalledWith(targetKey);
    expect(removeSupportHandoffPhoto).toHaveBeenCalledWith(photo.id);
    expect(startSupportLogUpload).not.toHaveBeenCalled();
    const composeId = jest.mocked(tryShowIntercom).mock.calls[0][0]?.composeId;
    expect(claimSupportComposeUpload(composeId)).toBe('log-job');
    expect(claimSupportComposeUpload(composeId)).toBeUndefined();
    expect(startSupportLogUpload).toHaveBeenCalledTimes(1);
    stop?.();
  });

  it('leaves the handoff available when the target could not present the conversation', async () => {
    Object.assign(platformEnv, {
      isExtensionUiPopup: false,
      isExtensionUiExpandTab: true,
    });
    storage.get.mockResolvedValue({
      [targetKey]: { ownerUserId: null, expiresAt: Date.now() + 1000 },
    });
    jest.mocked(tryShowIntercom).mockResolvedValue(false);

    const stop = listenForSupportHandoff(intl);
    await flushHandoff();

    expect(storage.remove).not.toHaveBeenCalled();
    expect(startSupportLogUpload).not.toHaveBeenCalled();
    expect(
      getSupportCompose(
        jest.mocked(tryShowIntercom).mock.calls[0][0]?.composeId,
      ),
    ).toBeUndefined();
    stop?.();
  });
  it('drops a handoff from a different support identity', async () => {
    Object.assign(platformEnv, {
      isExtensionUiPopup: false,
      isExtensionUiExpandTab: true,
    });
    storage.get.mockResolvedValue({
      [targetKey]: {
        ownerUserId: 'previous-user',
        expiresAt: Date.now() + 1000,
      },
    });

    const stop = listenForSupportHandoff(intl);
    await flushHandoff();

    expect(storage.remove).toHaveBeenCalledWith(targetKey);
    expect(tryShowIntercom).not.toHaveBeenCalled();
    expect(startSupportLogUpload).not.toHaveBeenCalled();
    stop?.();
  });
  it('does not upload when an error toast cannot open a composer', async () => {
    platformEnv.isExtensionUiPopup = false;
    jest.mocked(tryShowIntercom).mockResolvedValue(false);

    await contactSupportForError({ intl, requestId: 'r-1', errorContext });

    expect(tryShowIntercom).toHaveBeenCalled();
    expect(startSupportLogUpload).not.toHaveBeenCalled();
    const composeId = jest.mocked(tryShowIntercom).mock.calls[0][0]?.composeId;
    expect(getSupportCompose(composeId)).toBeUndefined();
  });
});
