import { createContext } from 'react';

// Set around a page the Earn panel pushes in its own sheet in the phone
// design (the vault page, P490): the page keeps to the sheet, its Back
// returning to the form as it was left, and holds no Deposit of its own
export const EarnSheetPageContext = createContext(false);

// The width of the phone design's centered column on a wide native screen,
// set by EarnPhoneContent: a form's footer, drawn along the page's bottom edge
// outside the column, keeps to it
export const EarnPhoneContentWidthContext = createContext<number | undefined>(
  undefined,
);
