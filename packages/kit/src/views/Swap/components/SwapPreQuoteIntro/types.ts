export interface IPreQuoteIntroProps {
  // Whether the demo plays as the card opens. Off when the card takes over
  // from a quote, as the user is then in the middle of the form.
  autoPlay: boolean;
}

export interface ISwapPreQuoteIntroProps extends IPreQuoteIntroProps {
  // The quotes are coming in: the card gives way to them, and calls onLeft
  // once it is out of sight.
  leaving: boolean;
  onLeft: () => void;
}

export interface ITwapPreQuoteIntroProps extends IPreQuoteIntroProps {
  intervalSeconds: number;
  numberOfParts: number;
  priceProtectionPercent: number;
}
