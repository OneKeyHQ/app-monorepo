import { createInPageFullscreenStore } from '@onekeyhq/kit/src/components/InPageTwoColumn/createInPageStore';

// Kept apart from the layout component so the form's chart button can toggle
// it without importing the layout (which imports the chart page).
export const perpChartFullscreenStore = createInPageFullscreenStore();
