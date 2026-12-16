export interface ITwapPreQuoteIntroProps {
  intervalSeconds: number;
  numberOfParts: number;
  priceProtectionPercent: number;
}

export interface ISwapPreQuoteIntroProps {
  // Whether the card is collapsed to its demo, for the panel around it.
  onCollapsedChange?: (collapsed: boolean) => void;
}
