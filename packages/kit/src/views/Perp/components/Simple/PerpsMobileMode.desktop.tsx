import type * as MobileMode from './PerpsMobileMode';

export const useSimpleScope: typeof MobileMode.useSimpleScope = () => '';

export const PerpsMobileMode: typeof MobileMode.PerpsMobileMode = ({
  children,
}) => <>{children('pro')}</>;

export function PerpsMobileModeSelector() {
  return null;
}
