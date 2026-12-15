// The two columns split the window evenly.
export function getInPageColumnWidths(windowWidth: number) {
  const leftWidth = Math.floor(windowWidth / 2);
  return { leftWidth, rightWidth: windowWidth - leftWidth };
}
