# Localized amount editing

## Whole quantities

With `keyboardType="number-pad"`, only ASCII digits can be entered or pasted.
Check the original text before removing grouping marks. Otherwise an English
`1,5` or a German `1.5` could silently become `15`. Paste `1000` without
grouping. Deletion is allowed. This applies to ERC-1155 quantities and
Lightning SATS. Setting decimal precision to zero alone cannot catch a
separator that was already removed.

## Why the locale determines the number for decimal fields

OneKey follows the separator behavior observed in Hyperliquid's
[BTC spot](https://app.hyperliquid.xyz/trade/BTC/USDC) and
[perpetual](https://app.hyperliquid.xyz/trade/BTC) web order forms.
This convention applies to pasted text.
The reference uses the browser region. OneKey uses the active app locale
for its keyboard, editable text and number formatting on every platform.
The shared separator table avoids differences in native ICU support.

Remove every occurrence of the locale's grouping mark, even in irregular
positions. Accept at most one local decimal mark and ASCII digits. Never
infer a different locale from the number of digits, token precision or
currency. Reject unsupported characters instead of extracting a number
from prose. This matters for payment requests containing a token name or
an estimate.

The table shows internal values before asset precision. The editor displays
the local decimal with no grouping. Rejected input leaves the old amount.

| Pasted text                          | English   | German    | French    |
| ------------------------------------ | --------- | --------- | --------- |
| `1,250`                              | `1250`    | `1.250`   | `1.250`   |
| `5.125`                              | `5.125`   | `5125`    | Reject    |
| `5.12`                               | `5.12`    | `512`     | Reject    |
| `5,12`                               | `512`     | `5.12`    | `5.12`    |
| `1,234.56`                           | `1234.56` | `1.23456` | Reject    |
| `1.234,56`                           | `1.23456` | `1234.56` | Reject    |
| `1 234,56` (U+202F)                  | Reject    | Reject    | `1234.56` |
| `1,234,567`                          | `1234567` | Reject    | Reject    |
| `0.125`                              | `0.125`   | Reject    | Reject    |
| `5.125。`, `1,250 USDC`, `-5`, `1e3` | Reject    | Reject    | Reject    |

**Cross-locale risk.** Copying an English decimal into a German field
can increase the amount by a factor of 1,000. The inverse can reduce it
by the same factor. The clipboard does not tell us the source locale.
Review the amount and quote before confirmation. For an integer, use
ungrouped digits such as `1250`. For a fraction, use the visible decimal key.
French narrow non-breaking space (U+202F) and Russian non-breaking space
(U+00A0) are distinct. An ordinary space is neither.

## Where the rules apply

Only `AutoSizeInput` and its in-app keypads opt in. The base `Input`, ordinary
`AmountInput` fields, Bulk Send's desktop table and Perps fields outside
a keypad provider keep their existing editing behavior. This also preserves
the system keyboard on iPad where Bulk Send has no in-app keypad.

Bulk Send and Perps use fixed font sizes and instant edits on their in-app
keypads. Each field supplies one editor for the visible keys, hardware keys
and paste. Nitro owns the live selection. Its focus callback carries no
layout information, so the surrounding React Native view supplies the
measurement for scrolling. Dismissal blurs the editor's native field.

- Only parse external text. The model, keypad actions, asset conversions,
  presets, quotes and transaction code use canonical dot decimals. A canonical
  string must never re-enter the localized parser. For example, repeatedly
  parsing `5,125` in German would change `5.125` to `5125`.
- `parseKeypadAmount` handles a fragment. Validate leading zeros after
  joining the selection. Replacing the 2 in `123` with `05` produces `1053`.
  Replacing the entire field with `05` fails. A leading local decimal is
  displayed with a zero. A standalone decimal is a key, not a payment.
- Send, Headless Buy, Bulk Send and Perps use `applyPaste` at the caret or selected
  range. Pasting `9` into `1|23` produces `1923`, over the middle digit
  produces `193`, and over all digits produces `9`. Check precision on the
  joined value. Buy accepts `1.2300` as `1.23` but rejects `1.239` at two
  decimals. Only redundant trailing zeros may be removed. Do not round an
  edit with the standalone `parseAmountText` helper or use floating point.
- On Web and on a hardware keyboard attached to a native keypad field,
  typing either `.` or `,` enters the local decimal mark. The keyboard
  region can differ from the app locale.
  For example, typing `5.12` in German displays `5,12` and sends `5.12` to
  the form. Pasting `5.12` still gives `512` under the locale rule above.
  Native keypad fields receive the original paste
  directly from the SDK. Perps quantity,
  limit and take-profit/stop-loss prices share the separator convention.
  Keep instrument precision, significant digits, price validation and
  trigger checks separate. Signed return percentages and integer fields
  retain their own rules.
- Native system-keyboard fields receive the entire new text without an
  edit type. Normalize exposed zeros only if removing one contiguous range
  from the previous display gives that exact text. For example, deleting
  the first digit of `102` gives `2`. The SDK cannot distinguish an identical
  replacement paste of `02` over `102` from that deletion.
- Native selection offsets stay valid because the rendered decimal replaces
  one character. Expire queued edits on context changes. Clear localized
  browser undo history when the locale changes. Ordinary controlled echoes
  preserve rapid keys. A rounded replacement still consumes the selection.

## Regression tests

Run from the repository root.

```sh
yarn jest --runTestsByPath \
  packages/components/src/forms/AutoSizeInput/{amountEditor.test.ts,amountInputTextUtils.test.ts,AutoSizeInput.native.test.tsx,FixedAmountInput.native.test.tsx,useWebAmountEditing.test.tsx} \
  packages/kit/src/components/AmountInput/AmountInput.selection.test.tsx \
  packages/kit/src/components/AmountKeypad/amountKeypadRules.test.ts \
  packages/kit/src/views/BulkSend/components/BulkSendAmountKeypad/bulkSendAmountKeypadStore.test.ts \
  packages/kit/src/views/Perp/pages/PerpSimpleOrder.test.tsx \
  packages/kit/src/views/Perp/components/Simple/SimpleOrderTypeDialog.test.tsx \
  packages/kit/src/views/Perp/components/TradingPanel/inputs/SizeInput.test.tsx \
  packages/kit/src/views/Perp/layouts/PerpMobilePagerLayout.test.tsx \
  packages/shared/src/utils/perpsUtils.test.ts
```

For a device check, switch the app between German, English and French and paste the
table values into an editable amount. Check the quote and transaction preview
without broadcasting. Repeat with a selected range, then lock or switch the
field before a pending input arrives. No previous callback should change the
new draft. Check the actual price field separately without placing an order.
