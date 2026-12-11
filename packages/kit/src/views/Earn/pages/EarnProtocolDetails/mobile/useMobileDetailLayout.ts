import { useIsEarnDesktopDesign } from '../../../hooks/useEarnLayout';

// The phone detail layout: every native app, iPad and the iOS app on a Mac
// included, and web and the extension under 768 px. One width source for the
// page, so a wide native window never pairs the phone sections with the
// desktop form column (decision 2.3).
export function useMobileDetailLayout() {
  return !useIsEarnDesktopDesign();
}
