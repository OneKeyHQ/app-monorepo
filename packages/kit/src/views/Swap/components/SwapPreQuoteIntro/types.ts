export interface IPreQuoteIntroProps {
  // Whether the demo plays as the card opens. Off when the card takes over
  // from a quote, as the user is then in the middle of the form.
  autoPlay: boolean;
}

// The order the TWAP form is set to.
export interface ITwapOrderShape {
  intervalSeconds: number;
  numberOfParts: number;
  priceProtectionPercent: number;
}

export interface ISwapPreQuoteIntroProps {
  // Off once there is a quote to show. The card then gives way to what takes
  // its place, and comes back the same way.
  shown: boolean;
}

export interface ITwapPreQuoteIntroProps
  extends ISwapPreQuoteIntroProps, ITwapOrderShape {}
