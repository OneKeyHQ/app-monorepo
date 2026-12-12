# Date display

For localized UI in kit use [useFormatDate](../../../../packages/kit/src/hooks/useFormatDate.ts)
so formatting follows user locale changes. For non-React callers check the
[shared formatters and option types](../../../../packages/shared/src/utils/dateUtils.ts).
Keep wire timestamps and storage formats independent of presentation.

For incorrect dates, verify input units, timezone and the active
[locale variant](../../../../packages/kit/src/hooks/useLocaleVariant.ts).
Check [locale mapping](../../../../packages/shared/src/locale/dateLocaleMap.ts)
before introducing a custom template. Test a day boundary and a locale switch.
