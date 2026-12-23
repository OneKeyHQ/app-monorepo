# Keyboard Avoidance for Input Fields

## Overview

The project uses `react-native-keyboard-controller` wrapped in a unified `Keyboard` component (`packages/components/src/content/Keyboard/`). Web falls back to no-op / plain ScrollView.

## Strategy 1: KeyboardAwareScrollView (Auto-scroll)

`PageContainer` automatically wraps children with `KeyboardAwareScrollView` when `scrollEnabled` is true. No extra code needed for standard `Page` usage.

**File**: `packages/components/src/layouts/Page/PageContainer.native.tsx`

```typescript
<KeyboardAwareScrollView
  bottomOffset={KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET} // 90px default
  style={[{ flex: 1 }, style]}
>
  {children}
</KeyboardAwareScrollView>
```

**Constant**: `packages/components/src/content/Keyboard/constant.ts`

```typescript
export const KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET = 90;
```

Custom `bottomOffset` when needed:

```typescript
<Keyboard.AwareScrollView bottomOffset={150}>
  {/* content */}
</Keyboard.AwareScrollView>
```

## Strategy 2: Footer Animated Padding

### Page Footer

**File**: `packages/components/src/layouts/Page/PageFooter.tsx`

Uses `useReanimatedKeyboardAnimation` to animate `paddingBottom` so bottom buttons follow the keyboard.

```typescript
const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
const animatedStyle = useAnimatedStyle(() => ({
  paddingBottom: Math.max(Math.abs(keyboardHeight.value) - tabBarHeight, 0),
}));
```

A tall footer (steps, fee rows) riding the keyboard leaves little of the page in view. Pass `coveredByKeyboard` to keep it at the page's bottom under the keyboard instead, and `keyboardAccessory` for what stays on top of the keyboard. The page still ends at the keyboard's top. The Loans window does this through `EarnFormFooter` (OK-70031).

```typescript
<Page.Footer
  coveredByKeyboard
  keyboardAccessory={<PercentageStageOnKeyboard {...percentageProps} />}
>
  {stepsAndButton}
</Page.Footer>
```

Two things such a form needs, or the keyboard gets in its way:

- **A page that scrolls** (`<Page scrollEnabled scrollProps={{ keyboardShouldPersistTaps: 'handled' }}>`). Without the scroll, a tap beside the form leaves the keyboard over the button. Without `'handled'`, a press on a percentage in an `InputAccessoryView` only closes the keyboard.
- **No empty `InputAccessoryView` on the input.** From the second focus on, iOS counts its safe area as keyboard height (34pt), and `keyboardAccessory` floats above the keys by that much.

An in-app keypad does the same with `AmountKeypadCover` (`packages/kit/src/components/AmountKeypad/`), raised only while the amount has the focus. The Earn and Borrow forms type their amounts on one: a new form takes it from `useEarnAmountKeypad`, and its `onChange` answers `false` to an amount it refuses, or the caret moves on without it.

### Dialog Footer

**File**: `packages/components/src/composite/Dialog/Footer.tsx`

Dialogs live outside NavigationContainer, so they use `useKeyboardEventWithoutNavigation`:

```typescript
useKeyboardEventWithoutNavigation({
  keyboardWillShow: (e) => {
    keyboardHeightValue.value = e.endCoordinates.height - bottom;
  },
  keyboardWillHide: () => {
    keyboardHeightValue.value = 0;
  },
});
```

## Strategy 3: Custom Hooks

**File**: `packages/components/src/hooks/useKeyboard.ts`

| Hook | Usage |
|------|-------|
| `useKeyboardHeight()` | Returns current keyboard height (0 when hidden) |
| `useKeyboardEvent({ keyboardWillShow, keyboardWillHide })` | Fires only when current screen is focused (`useIsFocused`) |
| `useKeyboardEventWithoutNavigation(...)` | Same but no Navigation dependency — for Dialog / Modal |

## Keyboard Dismissal

**File**: `packages/shared/src/keyboard/index.native.ts`

```typescript
import { Keyboard } from '@onekeyhq/components';

Keyboard.dismiss();                  // close immediately
await Keyboard.dismissWithDelay();   // close + wait 80ms (useful before navigation)
```

## Decision Table

| Scenario | Approach | Extra code? |
|----------|----------|-------------|
| Input in a standard `Page` | Automatic via `PageContainer` | No |
| Bottom buttons in `Page` | Automatic via `Page.Footer` | No |
| Bottom block that should stay under the keyboard | `Page.Footer` with `coveredByKeyboard` | Yes |
| Input in `Dialog` | Automatic via Dialog-level keyboard avoidance | No |
| Custom layout (e.g. Onboarding) | `Keyboard.AwareScrollView` + `bottomOffset` | Yes |
| Layout adjusted by keyboard state | `useKeyboardHeight()` / `useKeyboardEvent()` | Yes |
| Dismiss keyboard before action | `Keyboard.dismiss()` / `Keyboard.dismissWithDelay()` | Yes |

## Cross-Platform Behavior

| Platform | AwareScrollView | Footer animation | useKeyboardHeight |
|----------|----------------|-----------------|-------------------|
| iOS | Auto-scroll | Animated padding | Real height |
| Android | Auto-scroll | Animated padding | Real height |
| Web | Falls back to ScrollView | Disabled | Returns 0 |

## Key Files

- `packages/components/src/content/Keyboard/index.native.tsx` — Native Keyboard wrapper
- `packages/components/src/content/Keyboard/index.tsx` — Web fallback
- `packages/components/src/content/Keyboard/constant.ts` — Constants
- `packages/components/src/layouts/Page/PageContainer.native.tsx` — Page keyboard handling
- `packages/components/src/layouts/Page/PageFooter.tsx` — Page Footer animation
- `packages/components/src/composite/Dialog/Footer.tsx` — Dialog Footer animation
- `packages/components/src/hooks/useKeyboard.ts` — Keyboard hooks
- `packages/shared/src/keyboard/index.native.ts` — Dismiss utilities
