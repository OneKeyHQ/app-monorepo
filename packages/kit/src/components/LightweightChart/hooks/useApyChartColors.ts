import { useIsWebHorizontalLayout } from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';

// Hex, for the chart library takes colors and not theme tokens
const SUPPLY_LIGHT = {
  solid: '#008647',
  line: '#008647D4',
  top: '#00864726',
  bottom: '#00864700',
} as const;

const SUPPLY_DARK = {
  solid: '#43FEA4',
  line: '#43FEA4AB',
  top: '#43FEA426',
  bottom: '#43FEA400',
} as const;

const BORROW = {
  line: '#DA8A00C9',
  top: '#DA8A0026',
  bottom: '#DA8A0000',
} as const;

const BORROW_PHONE = {
  line: '#BF7000A3',
  top: '#BF700026',
  bottom: '#BF700000',
} as const;

const LINE_WIDTH = 2;

const DESKTOP_COLORS = {
  light: { supply: SUPPLY_LIGHT, borrow: BORROW, lineWidth: LINE_WIDTH },
  dark: { supply: SUPPLY_DARK, borrow: BORROW, lineWidth: LINE_WIDTH },
} as const;

const PHONE_COLORS = {
  light: { supply: SUPPLY_LIGHT, borrow: BORROW_PHONE, lineWidth: LINE_WIDTH },
  dark: { supply: SUPPLY_DARK, borrow: BORROW_PHONE, lineWidth: LINE_WIDTH },
} as const;

/**
 * The DeFi rate charts' colors: green for what a deposit earns, orange for
 * what a loan costs. The desktop design has the one pair on every chart, on
 * a vault's page and on a reserve's; the phone's reserve page keeps its own
 * orange
 */
export function useApyChartColors() {
  const themeVariant = useThemeVariant();
  const isDesktopDesign = useIsWebHorizontalLayout();
  return (isDesktopDesign ? DESKTOP_COLORS : PHONE_COLORS)[themeVariant];
}
