export interface ISwapAmountKeyboardBarProps {
  // The ID the amount's text field carries as its inputAccessoryViewID.
  nativeID?: string;
  disabled?: boolean;
  onSelectPercentageStage?: (stage: number) => void;
  stageList?: number[];
}

// Only iPhones attach the percentage stages to the amount keyboard itself:
// see the .ios file. Android raises its own bar from the page footer, and
// web, desktop and extension show the stages in the card.
export function useSwapAmountKeyboardBarID(
  _enabled: boolean,
): string | undefined {
  return undefined;
}

export function SwapAmountKeyboardBar(_props: ISwapAmountKeyboardBarProps) {
  return null;
}
