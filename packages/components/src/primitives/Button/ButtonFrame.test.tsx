/** @jest-environment jsdom */

import { ButtonFrame, getSharedButtonStyles } from '.';

jest.mock('@onekeyhq/components/src/shared/tamagui', () =>
  jest.requireActual<typeof import('../../shared/tamagui')>(
    '../../shared/tamagui',
  ),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: true },
}));
jest.mock('../Haptics', () => ({}));
jest.mock('../Icon', () => ({}));
jest.mock('../Spinner', () => ({}));
jest.mock('../SizeableText', () => ({}));
jest.mock('./GlassHeaderContext', () => ({}));
jest.mock('./useEvent', () => ({}));

it('keeps the Android label under the same frame when loading ends during dismissal', () => {
  const frameProps = (loading: boolean) => ({
    ...ButtonFrame.staticConfig.defaultProps,
    ...getSharedButtonStyles({
      variant: 'primary',
      disabled: true,
      disabledColors: true,
      loading,
    }).sharedFrameStyles,
  });

  expect(frameProps(true)).toMatchObject({ collapsable: false });
  expect(frameProps(false)).toMatchObject({ collapsable: false });
});
