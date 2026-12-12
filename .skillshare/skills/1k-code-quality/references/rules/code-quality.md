# Code Quality

Linting, documentation, and general code quality standards for OneKey.

## Linting

### Lint Commands

```bash
# Implementation gate (includes worktree auto-fixes)
yarn agent:check --profile commit

# PR readiness (local auto-fixes + GitHub CI/review summary)
yarn agent:check --profile pr

# Remote status without source edits (writes local logs)
yarn agent:check --profile ci --pr <number>

# Full project check (CI)
yarn lint
```

**Side effects:** The `commit` and `pr` profiles run worktree `oxlint --fix`
and `oxfmt` in addition to staged checks. Inspect modified and untracked files
first and preserve unrelated user work. Do not use them for read-only reviews.

Use `agent:check` for implementation gates and its logs to diagnose failures.
Run targeted behavioral tests separately when needed. Reserve `yarn lint`
for CI. Diagnose individual failures with the reported lower-level checks.

### Pre-Commit Workflow

For fast pre-commit validation:
```bash
yarn agent:check --profile commit
```

### Common Lint Fixes

```typescript
// Unused variable - prefix with underscore
const { used, unused } = obj;     // ❌ Error: 'unused' is defined but never used
const { used, unused: _unused } = obj;  // ✅ OK

// Unused parameter - prefix with underscore
function foo(used: string, unused: number) {}     // ❌ Error
function foo(used: string, _unused: number) {}    // ✅ OK

// Floating promise - add void or await
someAsyncFunction();        // ❌ Error: Promises must be awaited
void someAsyncFunction();   // ✅ OK (fire-and-forget)
await someAsyncFunction();  // ✅ OK (wait for result)
```

### Spellcheck

If a technical term triggers spellcheck errors, add it to the skip list:

```bash
# Check if word exists
grep -i "yourword" development/spellCheckerSkipWords.txt

# Add if not present (ask team lead first)
echo "yourword" >> development/spellCheckerSkipWords.txt
```

## Comments and Documentation

### Language Requirements

- **All comments must be written in English**
- Use clear and concise English for inline comments, function documentation, and code explanations
- Avoid using non-English languages in comments
- Do not use Chinese comments; always use English comments only

### Comment Examples

```typescript
// ✅ GOOD: English comment
// Calculate the total balance including pending transactions

// ❌ BAD: Chinese comment
// 计算总余额，包括待处理的交易

// ✅ GOOD: JSDoc in English
/**
 * Fetches user balance from the blockchain.
 * @param address - The wallet address to query
 * @returns The balance in native token units
 */
async function fetchBalance(address: string): Promise<bigint> {
  // ...
}
```

### When to Comment

```typescript
// ✅ GOOD: Explain non-obvious logic
// Use 1.5x gas limit to account for estimation variance on this chain
const gasLimit = estimatedGas * 1.5n;

// ✅ GOOD: Explain business logic
// Premium users get 50% discount on transaction fees
const fee = isPremium ? baseFee * 0.5 : baseFee;

// ❌ BAD: Obvious comment
// Set the value to 5
const value = 5;

// ❌ BAD: Comment that could be code
// Check if user is logged in
if (user !== null) { ... }
// Better:
if (isLoggedIn(user)) { ... }
```

## General Development Principles

### Single Responsibility

Develop functions with a test-driven development mindset, ensuring each low-level function or method intended for reuse performs a single, atomic task.

```typescript
// ✅ GOOD: Single responsibility
async function fetchUserBalance(userId: string): Promise<Balance> {
  const user = await getUser(userId);
  return await getBalanceForAddress(user.address);
}

// ❌ BAD: Multiple responsibilities
async function fetchUserBalanceAndUpdateUI(userId: string) {
  const user = await getUser(userId);
  const balance = await getBalanceForAddress(user.address);
  setBalanceState(balance);
  showNotification('Balance updated');
  logAnalytics('balance_fetched');
}
```

### Avoid Over-Abstraction

Avoid adding unnecessary abstraction layers. Don't create helpers for one-time operations.

```typescript
// ❌ BAD: Over-abstracted
const createUserFetcher = (config: Config) => {
  return (userId: string) => {
    return fetchWithConfig(config, `/users/${userId}`);
  };
};
const fetchUser = createUserFetcher(defaultConfig);
const user = await fetchUser(userId);

// ✅ GOOD: Simple and direct
const user = await fetch(`/api/users/${userId}`).then(r => r.json());
```

### Consistent Naming

```typescript
// Boolean variables: use is/has/should prefix
const isLoading = true;
const hasPermission = false;
const shouldRefresh = true;

// Event handlers: use handle prefix
const handlePress = () => {};
const handleSubmit = () => {};

// Async functions: use verb describing action
async function fetchUser() {}
async function submitForm() {}
async function validateInput() {}
```

## Checklist

### Pre-commit
- [ ] `yarn agent:check --profile commit` passes

### CI (automated)
- [ ] `yarn lint` passes (~1 minute)

### Code Quality
- [ ] All comments are in English
- [ ] No commented-out code committed
- [ ] Functions have single responsibility
- [ ] No unnecessary abstractions
- [ ] Consistent naming conventions
