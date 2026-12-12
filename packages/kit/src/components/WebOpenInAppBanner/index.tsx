export interface IWebOpenInAppBannerProps {
  // `tabBar`: inside the mobile bottom tab bar (narrow layouts).
  // `floating`: a card in the bottom-right corner (wide layouts).
  placement: 'tabBar' | 'floating';
}

// The banner only exists on the mobile web build (index.web-only.tsx).
export function WebOpenInAppBanner(_props: IWebOpenInAppBannerProps) {
  return null;
}
