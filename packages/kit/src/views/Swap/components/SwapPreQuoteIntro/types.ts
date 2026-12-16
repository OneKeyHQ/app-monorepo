export interface IPreQuoteIntroProps {
  // Whether the demo plays as the card opens. Off when the card takes over
  // from a quote, as the user is then in the middle of the form.
  autoPlay: boolean;
}

export interface ITwapPreQuoteIntroProps extends IPreQuoteIntroProps {
  intervalSeconds: number;
  numberOfParts: number;
  priceProtectionPercent: number;
}
