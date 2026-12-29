import { I18nManager } from 'react-native';

// The two columns split the window evenly.
export function getInPageColumnWidths(windowWidth: number) {
  const leftWidth = Math.floor(windowWidth / 2);
  return { leftWidth, rightWidth: windowWidth - leftWidth };
}

// 1: the right column is on the right. -1: on an Android device set to a
// language written from right to left, React Native swaps the columns, as it
// does any left and right. It leaves a translateX and a measured position as
// they are, so those take this sign.
export function getRightColumnSide() {
  return I18nManager.isRTL ? -1 : 1;
}
