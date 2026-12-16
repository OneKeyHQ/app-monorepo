import { useTabContainerWidth } from '@onekeyhq/components/src/composite/Tabs/hooks';
import { useIsSplitView } from '@onekeyhq/components/src/hooks/useOrientation';

import { useTabSceneWindow } from './useTabSceneWindow';

export const usePageWidth = () => {
  const isSplitting = useIsSplitView();
  const { width: screenWidth } = useTabSceneWindow();
  const width = useTabContainerWidth();
  return isSplitting && typeof width === 'number' ? width : screenWidth;
};
