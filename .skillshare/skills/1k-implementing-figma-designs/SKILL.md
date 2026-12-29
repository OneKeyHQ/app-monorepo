---
name: 1k-implementing-figma-designs
description: Implements Figma designs 1:1 using OneKey component library (还原设计稿).
disable-model-invocation: true
allowed-tools: Read, Grep, Glob, Bash, Write, Edit
---

# Implementing Figma Designs

## Scope

Match the supplied Figma frame using OneKey components and tokens. Check the
target platform, theme, layout, text wrapping and interaction states against
the rendered screen. Use [UI verification](../1k-ui-verify/SKILL.md) for
desktop and mobile.

For an explicitly requested visual prototype, use isolated mock data or text
and identify what remains unwired. In production UI preserve real data,
actions, loading and error states. Use [the translation workflow](../1k-i18n/SKILL.md)
for copy. Flag missing product decisions instead of inventing behavior.

## Component lookup

Import from `@onekeyhq/components`. Check the component's props in
`packages/components/src/{category}/{ComponentName}/` and working examples in
`packages/kit/src/views/Developer/pages/Gallery/Components/stories/`.
Use the source and theme definitions to resolve discrepancies.

### Spacing Tokens

- `$1` = 4px, `$2` = 8px, `$3` = 12px, `$4` = 16px
- `$5` = 20px, `$6` = 24px, `$8` = 32px, `$10` = 40px

### Color Tokens

- Text: `$text`, `$textSubdued`, `$textDisabled`
- Background: `$bg`, `$bgSubdued`, `$bgHover`, `$bgActive`
- Border: `$border`, `$borderSubdued`, `$borderActive`
- Icon: `$icon`, `$iconSubdued`, `$iconDisabled`

### Font Size Tokens

Headings (large to small):

- `$headingXxl`, `$headingXl`, `$headingLg`, `$headingMd`, `$headingSm`, `$headingXs`

Body text (large to small):

- `$bodyLg`, `$bodyMd`, `$bodySm`, `$bodyXs`

With medium weight (append `Medium`):

- `$bodyLgMedium`, `$bodyMdMedium`, `$bodySmMedium`, `$bodyXsMedium`

Usage with SizableText:

```tsx
<SizableText size="$bodyMd">Regular text</SizableText>
<SizableText size="$bodyMdMedium">Medium weight text</SizableText>
<SizableText size="$headingSm">Small heading</SizableText>
```
