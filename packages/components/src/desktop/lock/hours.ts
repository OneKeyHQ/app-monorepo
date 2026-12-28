// The hour behind the lock's glass. No imports: the window's preload paints by it too (firstFrame.ts).
export type IHour = 'dawn' | 'day' | 'dusk' | 'night';

export const hourNow = (): IHour => {
  const hour = new Date().getHours();
  if (hour < 5 || hour >= 20) return 'night';
  if (hour < 8) return 'dawn';
  return hour < 17 ? 'day' : 'dusk';
};
