import de from '@onekeyhq/shared/src/locale/json/de.json';
import ru from '@onekeyhq/shared/src/locale/json/ru.json';

import { RECENT_FEATURE_DISPLAY } from './recentFeatureDisplay';

// A cell holds about ten characters a line on a 360 wide phone, and two lines.
const SHOWN_CHARACTERS = 20;

describe('RECENT_FEATURE_DISPLAY', () => {
  it.each([
    ['de', de],
    ['ru', ru],
  ])('tells the two network features apart on a narrow phone in %s', (_, t) => {
    const copy = t as Record<string, string>;
    const [add, exported] = (['addNetwork', 'exportNet'] as const).map((id) =>
      copy[RECENT_FEATURE_DISPLAY[id].shortTitle ?? ''].slice(
        0,
        SHOWN_CHARACTERS,
      ),
    );
    expect(add).toBeTruthy();
    expect(exported).toBeTruthy();
    expect(add).not.toBe(exported);
  });
});
