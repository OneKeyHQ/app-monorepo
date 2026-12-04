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
 * The window's size at first when the page does not give its chart's. The
 * browser keeps the size the user gives the window afterwards.
 */
const INITIAL_WINDOW_SIZE = { width: 640, height: 540 };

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
  async requestWindow(size) {
    const pictureInPicture = getPictureInPicture();
    if (!pictureInPicture) {
      throw new OneKeyLocalError('The floating chart is unavailable');
    }
    // The browser keeps the window on screen and above its smallest size.
    return pictureInPicture.requestWindow(size ?? INITIAL_WINDOW_SIZE);
  },
  // The browser's title bar shows the site's address, so that no page can
  // pass for another site.
  titleBarShowsTitle: false,
});

export default floatingChart;
