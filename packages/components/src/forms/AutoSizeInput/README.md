# Amount editing and paste

## Why the parser treats one separator as a decimal

Clipboard text does not carry the source number format. A German user can copy
`5.125` from a wallet, an explorer or a payment request. Removing the dot as
a thousands separator would multiply that payment by 1,000. The same risk
applies to `5,125` in English. Whole-field replacement and selection edits
therefore use the same interpretation regardless of the current language.

There is a trade-off. A user copying a grouped integer such as `5,125` may
intend 5125. The editor reads it as 5.125. Use an ungrouped, exact decimal
string for copying and exchanging amounts between components. Never parse a
rounded balance or fiat estimate to obtain a transaction amount.

## What an amount field accepts

| Clipboard text                     | Value before field precision                 | Reason                                                              |
| ---------------------------------- | -------------------------------------------- | ------------------------------------------------------------------- |
| `5.125`, `5,125`, `5.125。`        | `5.125`                                      | One separator is decimal, including before a sentence ending.       |
| `5125`                             | `5125`                                       | No grouping.                                                        |
| `1,234.56`, `1.234,56`, `1 234,56` | `1234.56`                                    | The entire grouping and fractional part must match.                 |
| `1,234,567`, `1.234.567`           | `1234567`                                    | Multiple valid groups establish the integer.                        |
| `12,34,567.89`                     | `1234567.89` in locales with Indian grouping | Locale enables this additional grouping pattern.                    |
| `.` or `,` after `5`               | `5.`                                         | A decimal key can edit an amount. It is not a standalone payment.   |
| `-5`, `1.2.3`, `5 USDC ≈ $5`       | Rejected                                     | Stripping signs or joining numeric fragments can change the amount. |

The keypad sends a decimal action even where the key label is localized.
The editor uses ungrouped dot decimals. Localized balances and estimates keep
their existing format. The parser does not guess from the asset precision,
available balance or order size.

## Editing boundaries

- `amountEditor.ts` validates the clipboard before removing any grouping.
  Whole-field Send and Buy use `parseAmountText` with their existing precision
  policy. For example, a two-place Buy field rounds 5.125 down to 5.12.
  `editAmount` keeps zeros and leading decimals in a fragment, splices the
  selection, then checks precision. It rejects excess nonzero digits. An
  explicitly rejected edit keeps the original value and selection.
- Bulk Send and system-keyboard fields receive the entire TextInput value.
  These fields opt into raw separators in `Input`. Its default first-comma
  substitution would already turn both `1,234.56` and `1.234,56` into `1.234.56`. An empty string deletes the
  value. Invalid input leaves it alone. Map the caret using the complete
  validated number because a prefix can have a different interpretation.
- Web uses the controlled result when restoring the selection. Even if the
  rounded value stays the same, an accepted replacement consumes the selected
  range and creates no extra undo step.
- Native callbacks expire on lock or unmount. A change of Perps input unit or
  instrument also starts a new session, even for an empty amount. Normal value
  echoes keep the same session so fast consecutive keys are preserved.

## Order prices are a separate contract

A lower limit or trigger price can change when an order executes. Do not
apply wallet amount parsing or rounding to prices. Simple limit orders use
`SimpleOrderTypeDialog` and check the formatted price against the entered value.
`PriceInput`, `TpSlFormInput` and `TpslInput` use the trading price validators.
They check a single ungrouped price against instrument precision. Existing
decimal-pad fields can convert a single comma to a dot before validation.
Grouped prices containing both marks fail the single-decimal check.
Simple Web limit entry only accepts a dot. No price path infers grouping
from three trailing digits.

## Regression tests

Run from the repository root.

```sh
yarn jest --runTestsByPath \
  packages/components/src/forms/AutoSizeInput/{amountEditor.test.ts,amountInputTextUtils.test.ts,AutoSizeInput.native.test.tsx,FixedAmountInput.native.test.tsx,useWebAmountEditing.test.tsx} \
  packages/components/src/forms/Input/decimalInput.test.tsx \
  packages/kit/src/components/AmountInput/AmountInput.selection.test.tsx \
  packages/kit/src/components/AmountKeypad/amountKeypadRules.test.ts \
  packages/kit/src/views/BulkSend/components/BulkSendAmountKeypad/bulkSendAmountKeypadStore.test.ts \
  packages/kit/src/views/Perp/pages/PerpSimpleOrder.test.tsx \
  packages/kit/src/views/Perp/components/Simple/SimpleOrderTypeDialog.test.tsx \
  packages/shared/src/utils/perpsUtils.test.ts
```

For a device check, switch the app between German and English and paste the
table values into an editable amount. Check the quote and transaction preview
without broadcasting. Repeat with a selected range, then lock or switch the
field before a pending input arrives. No previous callback should change the
new draft. Check the actual price field separately without placing an order.
