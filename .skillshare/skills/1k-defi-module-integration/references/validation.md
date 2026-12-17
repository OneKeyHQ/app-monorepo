# Prove The Changed DeFi Contract

Choose checks for the changed behavior; this is not a checklist to run in full
for every task. Start with the reported transition and one adjacent path that
shares its owner.

## Find Focused Tests

Search beside the actual owner, including lowercase utilities and background
services:

```bash
rg --files packages/kit packages/kit-bg packages/shared | \
  rg -i '(earn|defi|borrow|staking).*(test|spec)\.'
yarn jest <focused-test-files> --runInBand
```

For an uncovered defect, add a test at the identity, merge, operation, or
settlement boundary that could make the proposed fix fail. Follow `AGENTS.md`
for commit/PR checks and the development skills for platform launch commands.

## Match Evidence To The Change

| Changed contract | A useful adversarial check |
| --- | --- |
| Account/product identity | Switch address derivation, account, network, or reserve while a request is pending; only the new scope may publish. |
| Portfolio merge | Compare targeted/full refresh, explicit zero, partial error, and omitted data; unrelated positions remain intact. |
| Approval/setup | Reopen after allowance changes; delay allowance after a successful receipt; separate setup completion from business success. |
| Confirmation lifetime | Transfer from modal to confirmation, cancel, and reopen for another action; old results must not mutate the new action. |
| Pending/replacement | Follow SpeedUp and Cancel through local pending and remote merge; operation locks and displayed action remain correct. |
| Settlement/refresh | Confirm without opening History; observe the matching position settle, including first deposit, exit-to-zero, and delayed indexing. |
| Funding return | Exercise success, failure, cancellation, and missing history. Delay the new position or wrapped balance after a successful supply. Keep the next transaction disabled during that wait and check that the form reports failure only after a failed read. |
| Desktop Loans retries | Fail one public market and count visible retry controls in Home and Loans. Retry from the affected list and check which markets were requested. Separately fail the wallet read, browse public pairs, then select the wallet filter and recover its balances. |
| Desktop market polling | Start with a settled holdings row, keep the same account and market membership, and observe a complete automatic poll. Track the original row and decoded image across reserve responses. Repeat with one failed market and with an account change. A retained price may be displayed while its action awaits fresh data. |
| Desktop cold start with positions | Reload the running renderer, enter DeFi from Wallet in the foreground, and observe the first holdings row through wallet discovery and the last provider response. Track the row and its decoded image as more token symbols arrive. Count full-table fades separately for background updates and for a user changing a filter. |
| Desktop banner | Reload the existing window with the campaign image delayed. Check that a single placeholder covers carousel measurement and image decoding, then artwork, title and action appear in the same frame. Track the dimensions of the same slide through a partial portfolio read and a full rotation. Compare a verified empty account against the empty design. |
| Progressive Home valuation | Record when the first scoped position has a price, when its subtotal becomes visible, and when all reads settle. Keep a first-read subtotal out of the shared net worth and its ticking change. Keep the earnings label in its design position while its own sources load. With delayed public markets, verify that a confirmed wallet balance stays visible and its offer opens only after the quote is current. Check Electron window focus when measuring foreground market requests. |
| Partial net worth | Combine a priced position with a failed source or unpriced principal. On Home and My Portfolio compare the priced subtotal, estimated 24-hour earnings, protocol shares and rewards separately with their owners. A failed airdrop read must leave verified normal-position and lending earnings visible. Compare the visible lines with D100 and D380, including after a previously complete read. Then make every principal source unavailable and verify the unknown state. With positions visible, retry from the refresh icon beside Net Worth. Verify that the page shows its positions without a separate page-level failure row and that retained read-only amounts stay out of the subtotal. |
| Desktop first-deposit guide | In the running Desktop, switch from a funded wallet to a different signable wallet with no positions and back. Verify the selected account, visible guide, net worth and estimated 24-hour earnings at each stop. Inspect the campaign card and pagination during the height change. For a failed Pendle USDe cooldown detail, distinguish a verified on-chain zero from positive principal or an unreadable response. Check the expanded card and its collapsed button, then keep the guide open through a same-account market poll. Verify that the same card stays mounted. Exercise Skip and Undo in the foreground. |
| Partial reads and retry | Fail one category, vault, or provider and delay its retry. Click twice, count requests per failed key, and check the busy state. Verify successful siblings, incomplete totals, recovery to an empty list, and Assets/Rewards actions on retained rows. |
| Swap-funded Earn estimate | Try two quotes that render the same six decimals but differ in the eighth. Check the exact confirmation payload, a one-unit positive amount, and a provider that rejects zero. A real submit or signature is unnecessary for this check. |
| Protocol-executed order receipt | Open an accepted order before broadcast. Verify that its full order ID can be copied. When the provider supplies a transaction hash, check the explorer destination against the same order and network, including a later status response that omits the hash. |
| Desktop swap-funded form | Open a protocol-executed deposit such as Unitas. Check its direct payment and explicitly select a cross-chain payment. Verify the unavailable route never starts a quote or a progress step. On a supported route, compare the amount card, final quote, fees, and details through preparation and a same-input refresh. Measure 12px between a recovery notice and the amount card. |
| First-deposit eligibility | Verify that account discovery, principal reads and lending reserves all succeeded before showing the guide for an empty portfolio. Exercise a rewards-only position and a positive token balance with no fiat price. Check signable and watch-only accounts. In both wide and narrow Desktop, combine a priced vault with an unpriced sibling from the same provider, then recover its price. A failed reward source stays read-only while a healthy source remains actionable. |
| Stacked desktop selectors | From both Loans and Earn, sample the home, parent form and foreground asset selector. The asset selector adds one 50% scrim over the parent. The Pay with selector shares the home scrim. Close each selector and verify the original form, amount and focus. |
| Principal and fee top-ups | Check the owning account, chain, token and available balance. For a missing fee token use the native fee quantity from an authoritative estimate when available. Keep a fiat estimate distinct from a native shortfall, and verify the same draft after returning. |
| Contract address search | Select an address shared by two chains, and different contracts sharing a symbol. Verify the chosen chain and contract reach the offer, reserve and transaction preview, including after leaving and reopening the form. If a market fails to load, check that healthy tokens remain selectable and only a complete network catalog can report an unsupported address. |
| Layout/navigation | Use the real host, first and settled frames, loading sections, repeated entry, and back/modal behavior. |

For changes to a provider policy or shared task, test the affected provider's
plan and its consumer together. Cover step identity, stale attempts, cancellation,
duplicate execution, unknown outcomes and account/network changes where they
affect the action. Include an adjacent provider when changing a shared adapter;
a passing state reducer alone does not prove transaction or settlement behavior.

## Report The Proof Boundary

For behavior involving transactions, capture the relevant request/build
payload, tx/order result, status source, and refreshed position on the owning
platform. Test data or static tracing can prove a branch or merge invariant;
they cannot prove real signing, provider settlement, or native interaction.
State which layers were exercised and which remain unverified.
