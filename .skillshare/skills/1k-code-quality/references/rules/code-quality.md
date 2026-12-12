# Code Quality

See [validation and diagnostics](../../SKILL.md) before running checks.
Write comments in English for non-obvious constraints and remove commented-out code.

## Common lint fixes

Remove unused bindings or prefix intentionally unused parameters with `_`.
See [promise handling](../../../1k-coding-patterns/references/rules/promise-handling.md)
for floating promises.

## Spellcheck

If a technical term triggers spellcheck errors, add it to the skip list:

```bash
# Check if word exists
grep -i "yourword" development/spellCheckerSkipWords.txt

# Add if not present (ask team lead first)
echo "yourword" >> development/spellCheckerSkipWords.txt
```
