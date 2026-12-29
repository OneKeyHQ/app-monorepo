export const simplePerpsCardStyle = {
  bg: '$bg',
  '$theme-dark': { bg: '$bgSubdued' },
} as const;

export const simplePerpsDividerStyle = {
  bg: '$bgSubdued',
  '$theme-dark': { bg: '$bgApp' },
} as const;

export const simplePerpsEditableRowStyle = {
  hoverStyle: { opacity: 0.8 },
  pressStyle: { opacity: 0.6 },
} as const;
