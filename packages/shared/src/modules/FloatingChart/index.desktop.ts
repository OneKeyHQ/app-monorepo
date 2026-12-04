import { OneKeyLocalError } from '../../errors';

import { FLOATING_CHART_DESKTOP_WINDOW } from './desktopWindow';
import { createFloatingChartWindowModule } from './web/floatingChartWindowModule';

/**
 * The desktop app's floating chart: an empty window of the app's page that the
 * app's main process keeps above other windows and apps. Electron opens no
 * Document Picture-in-Picture window.
 */
const floatingChart = createFloatingChartWindowModule({
  // Declared by the installed app, which a newer page can run on.
  isAvailable: () => Boolean(globalThis.desktopApi?.supportsFloatingChart),
  async requestWindow() {
    const { name, width, height } = FLOATING_CHART_DESKTOP_WINDOW;
    const chartWindow = globalThis.open(
      'about:blank',
      name,
      `width=${width},height=${height}`,
    );
    if (!chartWindow) {
      throw new OneKeyLocalError('The floating chart is unavailable');
    }
    return chartWindow;
  },
  // The window's native title bar shows its page title.
  titleBarShowsTitle: true,
});

export default floatingChart;
