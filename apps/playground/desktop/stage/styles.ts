// The app's own sheet of the desktop's styles, with its states held where a story asks (held.ts), and where things stand.
import { putStyles as putDesktopStyles } from '@onekeyhq/components/src/desktop/styles';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { SAMPLE_CSS } from '../together/sampleCss';

import { STAGE_CSS } from './css';
import { heldStates } from './held';

const ID = 'onekey-desktop-look';

export function putStyles() {
  putDesktopStyles();
  const sheet = document.getElementById(ID);
  if (!sheet) {
    throw new OneKeyLocalError('The desktop has put its styles elsewhere');
  }
  sheet.textContent = heldStates(
    [sheet.textContent, STAGE_CSS, SAMPLE_CSS].join('\n'),
  );
}
