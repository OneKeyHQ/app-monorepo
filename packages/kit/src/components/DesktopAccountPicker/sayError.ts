// Said as the app says its own errors: once, and not at all where someone changed their mind, here or on the device.
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';

export const sayError = (error: unknown) => {
  errorToastUtils.toastIfError(error);
  errorToastUtils.showToastOfError(error);
};
