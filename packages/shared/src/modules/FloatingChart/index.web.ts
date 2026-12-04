import { OneKeyLocalError } from '../../errors';

import { createFloatingChartWindowModule } from './web/floatingChartWindowModule';

// Document Picture-in-Picture, not in this TypeScript's DOM library yet.
interface IDocumentPictureInPicture {
  requestWindow: (options?: {
    width?: number;
    height?: number;
  }) => Promise<Window>;
}

/**
 * The window's size at first, in the chart's proportions: Chrome makes the
 * window at least 240 wide.
 */
const INITIAL_WINDOW_SIZE = { width: 240, height: 367 };

function getPictureInPicture(): IDocumentPictureInPicture | undefined {
  return (
    globalThis as { documentPictureInPicture?: IDocumentPictureInPicture }
  ).documentPictureInPicture;
}

/**
 * The web's floating chart: a Document Picture-in-Picture window, which the
 * browser keeps above other windows and apps.
 */
const floatingChart = createFloatingChartWindowModule({
  isAvailable: () =>
    typeof getPictureInPicture()?.requestWindow === 'function' &&
    globalThis.isSecureContext !== false,
  async requestWindow() {
    const pictureInPicture = getPictureInPicture();
    if (!pictureInPicture) {
      throw new OneKeyLocalError('The floating chart is unavailable');
    }
    return pictureInPicture.requestWindow(INITIAL_WINDOW_SIZE);
  },
});

export default floatingChart;
