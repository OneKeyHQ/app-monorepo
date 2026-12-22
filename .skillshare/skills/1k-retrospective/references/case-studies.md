# Bug Fix Case Studies

Record only bug fixes with non-obvious, reusable lessons that help diagnose or prevent similar failures. Ordinary fixes do not require an entry; follow the selection criteria in [self-testing.md](self-testing.md). Do NOT reorder or delete entries — the `1k-retrospective` skill reads this file to analyze patterns and propose rule updates.

---

<!-- New cases are appended below this line -->

## Case: Mobile Home market recommendation cards retained table header spacing
**Date**: 2026-11-10 | **Platforms**: iOS, Android (native)
**Symptom**: The mobile Home market recommendation card grid left an extra 32px blank area before the next Home block.
**Root Cause**: The content minimum-height fix applied the desktop table header allowance to mobile favorites state, while the regression test only exercised a category list and never rendered recommendation cards.
**Fix**: Applied the 32px header allowance only to table layout, kept the mobile favorites list reservation to its row and action-band height, and added a test that renders mobile recommendation cards and the Add button.
**Catchable by**: Section 3: UI changes verified on mobile recommendation-card layout; Section 5: Test state must exercise the changed rendering branch

## Case: iOS OneKey ID logout dialog stuck with loading spinner
**Date**: 2026-02-26 | **Platforms**: iOS (native)
**Symptom**: After clicking logout in OneKey ID page, the confirmation dialog showed a permanent loading spinner and never closed, even after the modal behind it was dismissed.
**Root Cause**: Race condition between explicit logout (Dialog onConfirm) and automatic `handleLoggedOutWhileFocused` effect. When `apiLogout()` updated `primePersistAtom`, the effect fired and called `popModalPagesOnNative()` while the dialog's `onConfirm` was still executing, orphaning the dialog.
**Fix**: Added `isExplicitLogoutRef` flag set via `onBeforeLogout` callback before `logout()` starts, preventing `handleLoggedOutWhileFocused` from interfering with user-initiated logout.
**Catchable by**: Section 5: No race conditions in async operations

## Case: Web header settings dropdown overlap
**Date**: 2026-02-26 | **Platforms**: Web
**Symptom**: In the web header settings dropdown, clicking currency then language (or vice versa) caused both Select floating panels to appear simultaneously, overlapping.
**Root Cause**: Two `Select` components inside a `Popover` managed their own `isOpen` state independently. Opening one did not close the other.
**Fix**: Extracted popover content into `MoreDappActionContent` with key-based mutual exclusion. When one Select opens, the other is force-remounted (closed) by incrementing its key.
**Catchable by**: NEW — not covered (UI component interaction within shared container)

## Case: Perps history tab title highlighted when share dialog opens
**Date**: 2026-02-26 | **Platforms**: iOS, Android (native)
**Symptom**: When opening the share position dialog from the history page, the tab header text got visually highlighted/selected.
**Root Cause**: Tab header `SizableText` and `XStack` elements lacked `userSelect="none"`, allowing text selection when focus shifted to the dialog.
**Fix**: Added `userSelect="none"` to `XStack` and `SizableText` in both `PerpTradersHistoryListModal` TabHeader and `PerpOrderInfoPanel` TabBarItem.
**Catchable by**: Section 1: Code Quality — UI interactive elements should have userSelect="none"

## Case: Web language dropdown stays open when clicking Settings
**Date**: 2026-02-28 | **Platforms**: Web
**Symptom**: In the DappHeader MoreDappAction popover, opening the language Select dropdown then clicking "Settings" left the dropdown visible while the Settings modal opened.
**Root Cause**: `SettingListItem` only called `closePopover()` to close the parent Popover, but due to `keepChildrenMounted`, the child `LanguageListItem`'s Select stayed mounted with `isOpen=true`.
**Fix**: Added `closeAllDropdowns` callback in `MoreDappActionContent` that bumps keys for both Language and Currency Selects (forcing remount and state reset), called via `onBeforeNavigate` prop before `closePopover()`.
**Catchable by**: Section 5: No stale state after parent container dismissal (related to existing case "Web header settings dropdown overlap")

## Case: Keyless avatar provider fallback
**Date**: 2026-03-12 | **Platforms**: mobile, desktop, web, extension
**Symptom**: Keyless wallet avatar badge could show the original login provider instead of the provider parsed for avatar display.
**Root Cause**: Wallet avatar rendering only read `keylessProvider`, while the refreshed avatar-specific provider was not persisted or prioritized.
**Fix**: Stored `avatarProvider` in `keylessDetails` during avatar repair and updated avatar rendering to prefer `avatarProvider` before falling back to `keylessProvider`.
**Catchable by**: Section 4: Type definitions changed -> all consumers updated

## Case: Swap invitee reward counted undistributed bonus twice
**Date**: 2026-08-13 | **Platforms**: mobile, desktop, web, extension
**Symptom**: The Swap invitee reward summary showed the cumulative total as distributed and then added the undistributed reward again, so a fully undistributed reward appeared as already distributed.
**Root Cause**: The client treated `totalBonus`, which already includes `undistributed`, as the distributed amount instead of deriving the distributed portion.
**Fix**: Derived `distributedBonus` with BigNumber as `totalBonus - undistributed` and passed it explicitly to the summary card, with regression coverage for partially, fully, and zero undistributed rewards.
**Catchable by**: Section 4: Data flow end-to-end: API -> state -> UI
## Case: Perps stuck on "Loading tokens..." after IndexedDB blob corruption
**Date**: 2026-08-11 | **Platforms**: desktop (Electron/Chromium storage; web/ext share the code path)
**Symptom**: Desktop 6.5.0 user's Perps chart and token selector permanently stuck on "Loading tokens..." across restarts; realtime prices kept updating; mobile unaffected (OK-59997).
**Root Cause**: All Perps caches live in one `simple_db_v5:perp` record. Chromium stores large IndexedDB values as external blob files; a crash corrupted the blob so every read rejected with `UnknownError: Failed to read large IndexedDB value`. `setRawData(builder)` reads the old record before writing, so all writes failed too — the record could never be repaired by normal usage.
**Fix**: Opt-in self-heal in `SimpleDbEntityBase` (perp only): on the exact corruption signature, retry once, then remove the record with write-overlap vetoes (writeSeq + pendingWrites snapshot); read generation prevents in-flight reads from resurrecting cleared/overwritten cache; Settings → Clear cache gained a "Perps" item backed by a runtime clear epoch in ServiceWebviewPerp.
**Catchable by**: NEW — storage-layer read errors need a recovery path for caches that can be rebuilt; read-before-write persistence cannot self-repair a corrupted record

## Case: Mobile Market Detail TradingView height flicker
**Date**: 2026-08-17 | **Platforms**: iOS, Android (native main runtime)
**Symptom**: The Market Detail TradingView flashed and resized when its async indicator quick bar loaded; an earlier fix also left a permanent 31px blank strip when indicators were explicitly disabled.
**Root Cause**: The parent treated a null quick bar during configuration loading and a null quick bar after `indicatorsEnabled: false` as the same state, so it could not reserve or release chart height at the correct lifecycle point.
**Fix**: Added explicit loading, visible, and hidden quick bar states; reserve the slot only while loading or visible, and restore the chart height when the quick bar is hidden.
**Catchable by**: Section 5: "Not loaded" versus intentionally unavailable state must be distinguished

## Case: WalletConnect Pay expiry popStack dropped in-flight txid
**Date**: 2026-08-18 | **Platforms**: mobile, desktop, web (hardware wallets especially)
**Symptom**: If a WalletConnect Pay payment expired while an eth_sendTransaction confirmation was already submitting, the broadcast could succeed while the executor treated the wait as failed, so the txid was neither confirmed to the server nor stored for retry.
**Root Cause**: confirmWithinDeadline closed the SignatureConfirm modal on expiry. TxConfirm only sets isSubmitted after broadcast returns, so unmount fired onCancel and rejected waitForConfirm. The late-persist `.then` on that promise never ran; onSuccess's resolve was a no-op.
**Fix**: Persist the txid inside onSuccess, decoupled from waitForConfirm settling. The happy path still awaits that persist promise before the next action; expiry-during-broadcast relies on the fire-and-forget persist from onSuccess.
**Catchable by**: Section 5: No race conditions in async operations — do not persist irreversible results through a promise that modal unmount can reject

## Case: WalletConnect Pay KYC collected before platform broadcast refusal
**Date**: 2026-08-18 | **Platforms**: web, desktop without safeStorage
**Symptom**: Users on platforms without durable progress filled the hosted compliance form, submitted personal data to the merchant's KYC provider, then were told on-chain payments are not supported.
**Root Cause**: supportsDurableProgress was checked only in getRequiredPaymentActions, which runs after handlePay's collectData step.
**Fix**: Shared shouldRefuseWcPayWithoutDurableProgress helper; options page disables broadcast options and preflights before the form; getRequiredPaymentActions remains the backstop. Tests cover broadcast×durable combinations.
**Catchable by**: Section 4: Data flow end-to-end — platform gates that abort a flow must run before side-effecting steps such as KYC submission

## Case: Swap invite history showed invite-code remarks unlike other rebate modules
**Date**: 2026-08-18 | **Platforms**: mobile, desktop, web, extension
**Symptom**: Rebate Swap invite history rendered the invite-code remark under the code badge; Perps and hardware invite/list rows only showed the invite code.
**Root Cause**: Swap invite rows had a dedicated remark renderer that other rebate invite histories never used.
**Fix**: Removed the remark from Swap invite history and kept only the invite-code badge, matching Perps and other rebate lists.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers (cross-module UI consistency)

## Case: Rebate module order was inconsistent across invite reward surfaces
**Date**: 2026-08-18 | **Platforms**: mobile, desktop, web, extension
**Symptom**: Commission rates, share links, and reward cards listed Hardware / Perps / Swap / DeFi in different orders.
**Root Cause**: Commission-rate sorting put DeFi before Swap, and share-link items were hardcoded as Hardware / DeFi / Perps / Swap.
**Fix**: Used one Hardware → Perps → Swap → DeFi subject order for commission rates, share links, and remaining rebate lists.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers

## Case: DeFi referral bonus entry unreachable on mobile
**Date**: 2026-08-18 | **Platforms**: iOS, Android (Earn tab)
**Symptom**: The Earn "Referral Bonus" trigger was invisible on mobile; desktop showed it only because the overview reserved `paddingRight="$24"` for it.
**Root Cause**: The trigger was absolutely positioned at the top-right of the Earn overview, so on narrow layouts it landed under the tab header and its slot depended on hardcoded padding.
**Fix**: Removed the absolutely positioned trigger and moved invitee reward details into a dialog/sheet opened from the shared Activity Hub gift entry, dropping the reserved padding.
**Catchable by**: Section 3: UI changes verified on mobile (narrowest) and desktop (widest)

## Case: Canonical rebate order table gave two DeFi subjects the same rank
**Date**: 2026-08-18 | **Platforms**: mobile, desktop, web, extension
**Symptom**: Commission rate lists could still order DeFi subjects differently per surface even after the "one canonical order" fix; the unit test only passed because the fixture happened to list `Earn` before `Onchain`.
**Root Cause**: `COMMISSION_RATE_SUBJECT_ORDER` assigned rank 3 to both `Earn` and `Onchain`, so a stable sort fell back to API response order for that pair.
**Fix**: Gave the two DeFi subjects distinct adjacent ranks and added tests asserting the same output for two different input orders.
**Catchable by**: NEW — an ordering/priority map must be a total order over its keys; equal ranks silently defer to input order

## Case: Reward history opened behind the still-open rewards dialog
**Date**: 2026-08-18 | **Platforms**: iOS, Android (Earn tab)
**Symptom**: Tapping the history icon inside the DeFi invitee reward sheet pushed the history screen while the sheet overlay stayed up.
**Root Cause**: The original popover called `setOpen(false)` before navigating; when the content moved into a dialog the close step was not carried over.
**Fix**: `EarnInviteeRewardContent` now awaits `useDialogInstance().close()` before `pushModal`.
**Catchable by**: Section 4: Logic moved between files carries its surrounding guard/condition and scope

## Case: Activity Hub popover ignored half of its own layout contract
**Date**: 2026-08-19 | **Platforms**: desktop, web, extension (Earn, Swap, Perps gift menus)
**Symptom**: The gift menu on Earn and Swap rendered its two shortcut tiles at a quarter of the row each inside a panel with no width driver; Perps also lost the fixed 384px panel it had before the refactor.
**Root Cause**: `getActivityHubLayout` pairs a panel width with a tile basis, but the paired values were passed in as props: the dialog host set both while the popover host set neither, so the content fell back to a hardcoded `'25%'`.
**Fix**: The content derives the basis from its own campaign list and each host only supplies the matching panel width, so the pair can no longer be split.
**Catchable by**: NEW — values that must change together should be derived from one source, not passed as independent props to every call site

## Case: Swap settings gated the Activity Hub on stale store state
**Date**: 2026-08-19 | **Platforms**: iOS, Android, web, extension (medium/mobile Swap layouts)
**Symptom**: On layouts where Swap settings is the only hub entry, the Activity Hub row could briefly appear on Limit/Stock or be missing on Swap right after a route-driven tab switch.
**Root Cause**: The header used the route-aware placement hook while `SwapHeaderRightActionContainer` called the pure placement helper straight from the swap store, which lags the route by the delayed mount-time tab switch.
**Fix**: Extracted the route/store reconciliation into `useSwapActivityHubPendingRouteSwapType` and fed the route tab into the settings surface so both entries converge on the same value.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers

## Case: Activity Hub tiles grew to half the screen on the md sheet
**Date**: 2026-08-19 | **Platforms**: iOS, Android, web (Earn, Swap gift entries below md)
**Symptom**: The two shortcut tiles filled a whole phone row (~180pt each) in Earn and Swap, while Perps kept ~89pt tiles because its campaign cards force the 4-column grid.
**Root Cause**: The tile basis was chosen by "does the panel have campaign cards", which is only a proxy for panel width on desktop. Below md the hub is a screen-wide sheet no host sizes, so the grown basis meant for the 208px desktop panel was applied to the full screen.
**Fix**: The basis is now chosen by "does the panel have the wide 4-column room", which the md sheet always does; only the desktop shortcut-only panel narrows and grows the basis.
**Catchable by**: Section 3: UI changes verified on mobile (narrowest) and desktop (widest)

## Case: Activity Hub inferred compact layout from gtMd
**Date**: 2026-08-19 | **Platforms**: iPad, Android tablet, desktop web (Perps account/settings embeds)
**Symptom**: Shortcut tiles doubled in size inside native tablet sheets (~400–480px) and inside the Perps account/settings panels whenever campaigns were empty.
**Root Cause**: `gtMd` was used as a stand-in for "this is the 208px desktop floating panel". Native popovers always Adapt to a Sheet, and `ActivityHubContent` is also inlined into wider hosts that never set that width.
**Fix**: Compact layout is an explicit `isCompactPanel` host flag. Only `ActivityHubAction` / `useShowActivityHub` set it for the desktop floating surface with no campaigns; native `floatingPanelProps.width` is left unset.
**Catchable by**: Section 3: Cross-platform impact — platform-specific overlay (Popover Sheet vs floating panel) plus every inlined consumer of a shared layout

## Case: Popover's native-sheet rule was copied onto a Dialog host
**Date**: 2026-08-19 | **Platforms**: iPad, Android tablet (Swap settings → Activity Hub)
**Symptom**: On native tablets the Swap settings Activity Hub opened at the Dialog default 400px with two ~92px tiles and ~184px of dead space, instead of the 208px panel filled by two tiles.
**Root Cause**: `gtMd && !platformEnv.isNative` was reused for the Dialog host. That exclusion only holds for Popover, which always Adapts to a Sheet on native; Dialog degrades to a sheet solely below the md breakpoint and renders `TMDialog.Content` (honouring `floatingPanelProps`) on native tablets.
**Fix**: The Dialog host sizes its panel by `gtMd` alone, so width and tile basis stay paired on every platform above md.
**Catchable by**: Section 4: Logic moved between files carries its surrounding guard/condition — an overlay-specific guard is not transferable to a different overlay primitive

## Case: Swap and Perps reward overlays stayed above the onboarding screen
**Date**: 2026-08-19 | **Platforms**: web dapp mode (wide layout), Swap and Perps reward dialogs
**Symptom**: Tapping create/connect wallet in the reward dialog pushed the onboarding modal behind the still-open dialog.
**Root Cause**: The shared `InviteeRewardNoWallet` gained an optional `onBeforeNavigate` dismiss step, but only the Earn host supplied it. Where onboarding resets the navigation root the overlay unmounts anyway, which hid the gap everywhere except web dapp mode, where onboarding is pushed as a modal and the in-tab dialog portal survives.
**Fix**: Both dialog hosts pass a close callback through their content; the pushed modal-page hosts still pass nothing since they have no overlay to dismiss.
**Catchable by**: Section 4: Type definitions changed → all consumers updated (a new optional prop on a shared component needs every host audited)

## Case: Awaiting the overlay close cost the tap's user activation
**Date**: 2026-08-19 | **Platforms**: web (Perps Activity Hub campaign cards)
**Symptom**: Tapping a campaign card in the gift menu did nothing on web — no new tab, no error.
**Root Cause**: A shared `closeThenRun` helper was introduced so navigation would not land behind a dismissing native sheet, and every hub action was routed through it. The host resolves its close promise from a timer, so `window.open` ran in a later task than the tap and popup blockers dropped it as unsolicited. Only web is affected: the extension uses `chrome.tabs.create` and native uses Linking / an in-app browser.
**Fix**: Campaign links fire the close without awaiting it, keeping `openUrlExternal` in the tap's own task. Native still awaits, because iOS drops an in-app browser presented over a sheet that is still dismissing.
**Catchable by**: NEW — not covered. Section 5 asks about race conditions but not about capability-gated browser APIs (`window.open`, clipboard, fullscreen, autoplay) that silently require the caller to still hold user activation. Awaiting anything before them forfeits it.

## Case: Private Send dropped the Gas Account quote when the server preferred Megafuel
**Date**: 2026-08-19 | **Platforms**: mobile, desktop, web, extension
**Symptom**: On BNB-chain Private Send, when the fee service returned `payer='megafuel'` together with an eligible Gas Account quote, the confirm flow suppressed Megafuel for display but kept `selectedPayer='user'`, so the sponsored quote was silently dropped and the tx broadcast user-paid (OK-59993 follow-up, PR #12916).
**Root Cause**: The display payer (`effectiveFeePayer`) and the submit wiring (`selectedPayer`) were derived in separate places from different inputs — display from the post-filtered sponsor state, submit from the raw backend `payer` — so scenario suppression (Private Send disables Megafuel) could update one without the other. Review also caught that the extracted eligibility check (`gasAccountEligible && gasAccountQuote`) omitted the non-empty `quoteId` guard every downstream consumer requires, which would have shown a sponsored UI while broadcasting user-paid.
**Fix**: Extracted `resolveSponsorPayerState()` to derive `effectiveFeePayer` and `selectedPayer` together from the post-filtered sponsor state, with the megafuel-suppressed preference falling through to an eligible Gas Account quote; hardened eligibility via `isGasAccountQuoteEligible()` requiring a non-empty `quoteId`; locked both invariants with unit tests.
**Catchable by**: Section 4: Data flow end-to-end: API -> state -> UI (display state and submit wiring must derive from the same filtered source); Section 5: runtime-validate network-response fields even when typed as required

## Case: Swap account network stayed on the pre-switch FromToken after Pro remapped the pair
**Date**: 2026-08-21 | **Platforms**: iOS, Android (native main runtime; persisted account selection is a shared native resource)
**Symptom**: Leaving native Swap Pro after a cross-chain ordinary pair whose source matched the Pro target remapped the pair (BNB→UNI became UNI→BNB) but the account network was still written as the old source (BSC). Cold-start context validation could then block later corrections.
**Root Cause**: `swapTypeSwitchAction` remapped From/To when the Pro target equaled the restored FromToken, but `SwapHeaderContainer` synced the account from the pre-switch `fromToken.networkId` captured in the React closure.
**Fix**: Return the settled FromToken from `swapTypeSwitchAction` and sync the account network from that value after the type switch leaves the Pro owner.
**Catchable by**: Section 4: Logic moved between files carries its surrounding guard/condition and scope; Section 4: Data flow end-to-end after a state remapping
## Case: BLE pairing dialog shown while device already paired and communicating
**Date**: 2026-08-13 | **Platforms**: Desktop (macOS/Windows desktop BLE)
**Symptom**: Creating a wallet over Bluetooth showed the "Pairing with your device" dialog mid-flow (OK-60091) even though the device was OS-paired and actively communicating on a live Noble session; the dialog's repair then re-scanned and "discovered" the very connectId the caller passed in.
**Root Cause**: `getCompatibleConnectId` triggered the USB→BLE pairing repair purely from DB bookkeeping (device record missing `bleConnectId` — recreated that way by a USB wallet creation after wallet removal deleted the record), never recognizing the caller's incoming connectId as the live BLE endpoint. DB binding state is neither necessary nor sufficient evidence of OS pairing state.
**Fix**: Before the dialog fallback, silently verify and persist the caller-held connectId, gated by runtime evidence: id differs from the record's USB identifiers, carried real device traffic within 60s (stamped by DEVICE.STATE/DEVICE.CONNECT, invalidated on DEVICE.DISCONNECT), probed with silentMode (no global error dialog from error constructors), a bounded 10s timeout, and the session's remembered protocol pinned (forced re-detection sends a V2 Ping into an active V1 session, which the device may not answer — SDK error 713); the probed deviceId must match before persisting.
**Catchable by**: NEW — not covered (interactive dialog triggered from persistence bookkeeping instead of live transport evidence)

## Case: Daily backup advanced its throttle while agent-secret scrub failed
**Date**: 2026-08-25 | **Platforms**: desktop, web, extension (bg runtime; canBackup() targets only)
**Symptom**: Review finding on PR #12990 — stale (possibly plaintext |HLP|) HyperLiquid agent credential rows could stay in the backupAccount bucket forever: scrub failures were logged and swallowed, then the put-by-id daily snapshot completed and advanced lastDBBackupTime.
**Root Cause**: `removeBackupHyperLiquidAgentCredentials` reported nothing, so `_backupDatabaseDaily` could not distinguish a clean scrub from a failed one, and the snapshot itself never deletes stale rows (put-by-id).
**Fix**: Stale agent rows are deleted inside the same IndexedDB transaction as the daily snapshot, so a successful backup can never leave stale rows while a scrub problem can never block the backup (backup availability outranks agent-row hygiene: wallet credentials are unrecoverable, agent keys are re-approvable). The standalone scrub returns a boolean and remains best-effort cleanup on credential removal.
**Catchable by**: Section 4: Data flow end-to-end (a best-effort cleanup feeding a state-advancing step must report its outcome)

## Case: One undecryptable agent credential aborted the whole Perps status batch
**Date**: 2026-08-25 | **Platforms**: desktop, web, extension (bg runtime)
**Symptom**: Review finding on PR #12990 — after agent credentials moved to session-encrypted storage, a single unreadable credential (locked session or transient LSE layer outage) made the `checkAgentStatus` Promise.all reject, skipped remaining status checks, and popped one error toast per failing agent during Perps polling.
**Root Cause**: `getHyperLiquidAgentCredentialInfo` propagated new throw paths (session getKeyOrThrow, LocalSecretEnvelopeUnavailable, durable-upgrade write) that the legacy decrypt path had surfaced as `undefined`, while the caller and its `@toastIfError` decorator were built around the never-throw contract.
**Fix**: The info getter catches read errors, logs, and returns `undefined` (restoring the graceful re-approval flow); `@toastIfError` was removed from this polled getter. The signing path stays fail-closed.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers (an error-contract change must be audited at every call site)

## Case: Proxy signer advertised one agent address while signing with another key
**Date**: 2026-08-25 | **Platforms**: desktop, web, extension (bg runtime; Perps agent signing)
**Symptom**: Review finding on PR #12990 — `WalletHyperliquidProxy.getAddress()` returned the setup-time agentAddress while `signTypedData()` signed with whatever private key the per-signature localDb fetch returned, so a re-approval race (record swapped to a new key while an exchange client held an old proxy) or an inconsistent record could silently sign under a different agent identity than advertised.
**Root Cause**: Moving from a captured-key wallet to per-signature key fetching removed the implicit key↔address binding that constructing `ethers.Wallet` at setup time used to provide; no explicit check replaced it.
**Fix**: `signTypedData` derives the address from the fetched key (already computed by ethers) and fails closed with a re-enable-trading error when it does not match the advertised agentAddress, case-insensitively.
**Catchable by**: Section 5: No stale closures capturing outdated state (identity captured at setup must be re-validated against data fetched later)

## Case: onekeyIdLogout analytics flood with user IDs embedded in server-bound reason text
**Date**: 2026-08-25 | **Platforms**: iOS, Android, desktop, web, extension (bg runtime emits; analytics is a shared server-side resource)
**Symptom**: PostHog showed 1.76M `onekeyIdLogout` events in 30 days across ~70k persons — the highest-volume Prime event — drowning genuine logout signals and inflating analytics cost. Several `reason` strings carried Privy DIDs (`did:privy:…` = onekeyUserId), leaking account identifiers into server-bound free text; single users emitted 1000+ events in loops.
**Root Cause**: `onekeyIdLogout` is decorated `@LogToServer`, but state-maintenance code paths (`setPrimePersistAtomNotLoggedIn` before/after clears on hot startup paths, `updatePrimeAtomByServerUserInfo` before/after every user-info refresh, discarded-response diagnostics) reused it as a general trace channel, interpolating atom values including `onekeyUserId` into `reason`.
**Fix**: Added local-only `onekeyIdStateTrace` (`@LogToLocal`) and demoted 11 state-maintenance call sites; removed user ids from reason templates; reserved server `onekeyIdLogout` for genuine logout actions; also scrubbed `onekeyIdInvalidToken` (url query/hash + message) and `fetchPackagesFailed` free text at the scene level so every call site inherits the sanitization.
**Catchable by**: Section 1: no sensitive/identifier interpolation into server-bound free text (scrub at the scene method, not call sites); NEW — @LogToServer methods called from hot/state-maintenance paths need a volume review (dedup or LogToLocal)

## Case: PrimeLoginInvalidToken still counted as onekeyIdLogout
**Date**: 2026-08-25 | **Platforms**: iOS, Android, desktop, web, extension
**Symptom**: After demoting hot-path `onekeyIdLogout` traces, invalid-token bus handling still emitted a server `onekeyIdLogout` before the stale-generation gate, so retries and superseded clears kept polluting the genuine logout event.
**Root Cause**: `PrimeGlobalEffectView` logged logout at handler entry, then separately local-traced stale events. Background already emits `onekeyIdInvalidToken` for the server signal.
**Fix**: Remove the server logout emit; log a local `onekeyIdStateTrace` only after the stale gate when the handler actually proceeds.
**Catchable by**: Section 4: Logic moved between files carries its surrounding guard/condition and scope (a reserved server event must stay behind the same skip gate as the handler body)

## Case: Prime profile/identity TTL written before analytics delivery
**Date**: 2026-08-26 | **Platforms**: iOS, Android, desktop, web, extension (bg runtime)
**Symptom**: Review on PR #13008 — a failed or out-of-order `updateUserProfile` POST left membership attributes missing for up to 7 days, and `onekeyIdIdentityLinked` could skip after a fire-and-forget emit.
**Root Cause**: `markPrimeProfileReported` / `markIdentityLinkReported` persisted the TTL before the network send, and `updateUserProfile` / `@LogToServer()` did not await delivery. `lastHandledPrimeProfileKey` was also set before persist, so the same session would not retry.
**Fix**: Peek due without writing; await `updateUserProfileAsync` / `@LogToServer({ waitForServer: true })`; record the TTL only after success; set `lastHandledPrimeProfileKey` after the cycle completes.
**Catchable by**: Section 4: Data flow end-to-end (a best-effort cleanup or send feeding a state-advancing step must report its outcome); Section 5: No race conditions in async operations

## Case: Native restore success rewritten as failed by user-info refresh
**Date**: 2026-08-26 | **Platforms**: iOS, Android (native main runtime)
**Symptom**: Review on PR #13008 — RevenueCat restore already had an active Prime entitlement, but a later `apiFetchPrimeUserInfo()` throw reported `primeRestorePurchaseResult({ result: 'failed' })` and skipped the success toast.
**Root Cause**: Success tracking sat after the user-info refresh inside one try/catch, so a transient server/network error rewrote a real store restore as failed.
**Fix**: Emit success and show the success toast after the local entitlement check; wrap the user-info refresh in its own try and keep the failure as a local state trace.
**Catchable by**: Section 4: Logic moved between files carries its surrounding guard/condition and scope (a success signal must stay behind the same store-outcome gate, not a later refresh)

## Case: Bind/restore login committed without identity or profile analytics
**Date**: 2026-08-26 | **Platforms**: iOS, Android, desktop, web, extension (bg runtime)
**Symptom**: Review on PR #13008 — `apiBindLegacyOneKeyIdOAuth` and auth-state restore wrote `isLoggedIn: true` through `updatePrimeAtomByOneKeyIdAccount` but never emitted `onekeyIdIdentityLinked` or membership profile attributes when the later user-info refresh failed or was skipped.
**Root Cause**: Identity/profile reporting was only attached to `updatePrimeAtomByServerUserInfo` / `updatePrimeAtomByOAuthLoginResponse`, not the shared OneKey-account commit path.
**Fix**: After `primePersistAtom.set`, the account commit path also tracks the identity link and enqueues the membership profile report.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers (every login-commit writer needs the same analytics pair)

## Case: Identity-link races and unbounded analytics init wait
**Date**: 2026-08-26 | **Platforms**: iOS, Android, desktop, web, extension (bg runtime)
**Symptom**: Review on PR #13008 after the reporter extract — one login emitted `onekeyIdIdentityLinked` twice (atom commit + user-info refresh); cold-start `waitForServer` identity throws before `analytics.init`; a hung `whenInitialized()` blocked every later profile report.
**Root Cause**: Persist-after-send deleted the session Set without an in-flight replacement; identity used `trackEventAsync` (no `cacheEvents`) without waiting for init; `whenInitialized()` has no timeout and sat on the serial profile chain.
**Fix**: Module-level in-flight Map plus session Set (clear in-flight only); `waitForAnalyticsInitialized()` (30s) before identity and profile send; timeout logs, skips TTL, and lets the chain continue.
**Catchable by**: Section 5: No race conditions in async operations; Section 4: Logic moved between files carries its surrounding guard/condition and scope; NEW — `waitForServer` / `trackEventAsync` callers must wait for analytics init with a bounded timeout

## Case: Session Set written on not-due blocked 7-day identity re-assert
**Date**: 2026-08-26 | **Platforms**: desktop, web (single-runtime, long-lived); iOS/Android/extension less exposed because bg restarts
**Symptom**: Review on PR #13008 — a desktop session that started while `onekeyIdIdentityLinked` TTL was still valid never re-emitted after the 7-day mark, even though Dashboard / user-info refresh kept calling the reporter.
**Root Cause**: The not-due branch wrote `onekeyUserId` into `identityLinkReportedThisSession`, and the entry gate returned before reading simpleDb again. Profile `lastHandledPrimeProfileKey` had the same not-due write.
**Fix**: Write the session guard only after confirmed delivery. Not-due returns without touching the Set / lastHandled key so a later TTL expiry can report.
**Catchable by**: Section 4: Data flow end-to-end (a persisted TTL meant to re-assert must not be shadowed by a never-expiring in-memory guard)

## Case: Site-scan usage event only remembered the last OneKey account
**Date**: 2026-08-26 | **Platforms**: iOS, Android, desktop, web, extension (main runtime)
**Symptom**: Review on PR #13008 — `siteScanRiskWarned` used a single `reportedUserId`. A → B → A in one JS session re-emitted A and broke the once-per-account-per-session volume bound.
**Root Cause**: The session guard stored one ID instead of the set of accounts already reported.
**Fix**: Session-scoped Set of OneKey user IDs; add before emit. Account switch still reports the new account; switching back does not.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers (a per-user session guard must keep every seen user, not only the last)

## Case: iOS Infini subscription management opened a OneKey invite page
**Date**: 2026-08-30 | **Platforms**: iOS, Android Google Play, desktop, web
**Symptom**: Tapping Prime 订阅管理 on iOS opened Safari to a OneKey Perps invite/marketing page instead of Infini or store subscription management (OK-61464).
**Root Cause**: Infini has no web portal. The router fell through to `subscriptions[].managementUrl`, which was a OneKey marketing page.
**Fix**: Infini channel always opens the in-app Infini cancel-renewal page and never uses that marketing URL. Redemption-only still shows 管理订阅 and toasts that the activation method cannot be managed.
**Catchable by**: Section 4: Edge cases — a channel without a real management portal must not fall through to another destination

## Case: Channel-less Prime managementUrl opened a marketing page
**Date**: 2026-08-30 | **Platforms**: iOS, Android, desktop, web, extension
**Symptom**: A Prime row with no `channel` but a leftover `managementUrl` (often the OneKey invite page) would open that URL and skip the legacy Infini probe.
**Root Cause**: Router treated any non-empty nested `managementUrl` as a real portal, including records that never declared a payment channel.
**Fix**: Only trust a nested management URL when the same row declares a non-Infini, non-redemption channel. Channel-less rows stay on the Infini probe / unsupported toast path.
**Catchable by**: Section 4: Edge cases — a URL without a declared channel is not a management portal

## Case: Settings dApp Connection opened a second Bottom Sheet
**Date**: 2026-08-31 | **Platforms**: iOS, Android
**Symptom**: Tapping dApp 连接 from Settings stacked a second Bottom Sheet on top of the settings sheet (OK-61439).
**Root Cause**: The settings entry used `pushModal(DAppConnectionModal)` instead of in-stack `push()` like sibling pages.
**Fix**: Added `SettingDAppConnectionList` to the SettingModal stack and changed the entry to `navigation.push`.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers (settings entries that open a page should use the same stack as siblings)

## Case: Protection Prime badge misaligned on mobile
**Date**: 2026-08-31 | **Platforms**: iOS, Android
**Symptom**: The Prime badge on 收款风险监控 sat between subtitle and switch, aligned with neither (OK-61456).
**Root Cause**: Badge was a `ListItem` child next to the switch instead of inline in the title.
**Fix**: Render the badge in `ListItem.Text` primary via an `XStack` with the title.
**Catchable by**: Section 3: UI changes verified on mobile — trailing children of a two-line ListItem do not vertically align with the title

## Case: Union-build ownership promotion dropped runtime-divergent modules from every bundle
**Date**: 2026-08-26 | **Platforms**: iOS, Android (split-bundle union build)
**Symptom**: CI "Native startup graph budget" failed: 38 `react-native-mmkv/src/*` modules were reachable via sync edges in the background graph but landed in no eager bundle and no segment, which would crash the bg runtime with "Requiring unknown module".
**Root Cause**: `buildRuntimeOwnership` promoted every sync dep of a shared-startup module into the common-bundle set, but the common bundle is serialized from the MAIN graph only. A dep that resolves differently per runtime (react-native-mmkv → real package in bg, guard shim in main) exists only in the bg graph, so promotion removed it from bg-only ownership while the common bundle could never emit it.
**Fix**: The shared-startup expansion only promotes deps that are shared-equivalent (present in both graphs with identical signatures); runtime-divergent deps stay runtime-owned so each eager bundle ships its own variant under the same stable module id.
**Catchable by**: NEW — not covered (build allocator invariants need a cross-runtime completeness gate; the union build's assertBundleCompleteness caught it only in CI)

## Case: Jest suite mocking platformEnv as native crashed the whole shard via WebStorage
**Date**: 2026-08-26 | **Platforms**: CI unit tests (all shards at risk)
**Symptom**: Unit Tests shard crashed the Node process: `IndexedDBPromised.open` threw "Cannot read properties of undefined (reading 'open')" inside `new WebStorage()`'s async promise executor, killing jest before any suite result was reported.
**Root Cause**: A test mocked `platformEnv` with `isNative: true` but without `isJest: true`; after a base-branch merge extended ServiceApp's import graph to `webStorageInstance.ts`, the falsy `isJest` made the module construct real IndexedDB-backed WebStorage singletons in Node, and the unhandled rejection killed the worker process.
**Fix**: The test mock keeps `isJest: true`; platform-file seams (`nativeSyncStorageParts`, `jotaiStorageNativeMMKV`) are mapped to their `.native` implementations via jest `moduleNameMapper` so native-mocked suites construct jest-safe storage.
**Catchable by**: Section 6: Tests cover happy path AND edge cases (platformEnv mocks must preserve `isJest`); NEW — a platformEnv test mock omitting `isJest` is a systemic hazard worth a lint/setup guard

## Case: Shared stock balance atom loop and stale restore
**Date**: 2026-09-01 | **Platforms**: iOS, Android, desktop, web, extension
**Symptom**: Navigating from a stock Market detail page to a Trending/Top Coins token caused `Maximum update depth exceeded` (white screen, OK-61600). After breaking the loop, returning to the retained stock page left trading disabled until its balance changed.
**Root Cause**: Two retained Market detail screens share `marketSwap`. Each `useSwapStockSelectedBalanceSync` instance wrote the same atom and listed `storedBalance` as an effect dep, so write → rerender → write ping-ponged. Removing that dep stopped the loop, but the retained stock instance no longer republished on return, and an unfocused stock instance could still overwrite the current screen when its fetch completed.
**Fix**: Keep the functional atom update (skip unchanged values) and publish only while `useRouteIsFocused()` is true, so blur stops overwrites and focus restores the current screen's balance.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers; Section 5: "Not loaded" vs later async updates on a retained screen; NEW — shared context atoms plus retained navigation screens need an active-owner or focus write lock, not only a skip-if-equal setter

## Case: Desktop More menu always scrolled
**Date**: 2026-09-01 | **Platforms**: desktop
**Symptom**: Default zh/en More popover needed vertical scroll even though content almost fit (OK-61457).
**Root Cause**: Popover used a fixed `height: 600`. Content was slightly over 600, so it always scrolled.
**Fix**: Use `maxHeight: 680` and hug content. Desktop skips the inner flex `ScrollView` (it collapsed height); outer `overflow: scroll` scrolls only when over the cap.
**Catchable by**: Section 1: a fixed height that almost matches content will always overflow; express as maxHeight so short locales hug.

## Case: Desktop More menu dark tiles used `$theme-dark` which never matched
**Date**: 2026-09-01 | **Platforms**: desktop, web
**Symptom**: Grid icon tiles and Prime badges looked like the popover background in dark mode. Pink debug color also did not show.
**Root Cause**: Tamagui 2.7 compiles `$theme-dark` to `:root.t_dark` (`<html>`), but `t_dark` is stamped on `<body>`. Pinning the class to html re-enabled overrides app-wide and washed out Home.
**Fix**: Set rest/hover/press colors from `useThemeVariant()` instead of `$theme-dark`. Do not change `addThemeClassName`.
**Catchable by**: NEW — web `$theme-*` CSS must match where Tamagui puts the theme class; a global class move is not a local widget fix.

## Case: Notifications row leaked into More → Preferences
**Date**: 2026-09-01 | **Platforms**: desktop
**Symptom**: Opening Preferences from the More menu showed a Notifications row even though Notifications is its own settings tab.
**Root Cause**: Promoted `desktopTab` items were hidden only when `insideTabNavigator` was true. `SettingListSubModal` has no sidebar, so the source item stayed visible.
**Fix**: Hide any item with `desktopTab` on every category host. Mobile home still shows it via `mobileHome`.
**Catchable by**: Section 4: a hide rule gated on "has sidebar" will re-show the item on standalone hosts.

## Case: Desktop More overflow scrolled Menu header and About
**Date**: 2026-09-01 | **Platforms**: desktop, wide web
**Symptom**: When the popover exceeded `maxHeight`, Menu title and About scrolled away with the body.
**Root Cause**: `overflow: scroll` was on the outer stack that also owns header and the pinned footer. Inner `ScrollView` + `flex={1}` had collapsed, so the whole panel became the scroller.
**Fix**: Clip the outer stack. Scroll only the body with `flexGrow` / `flexShrink` / `flexBasis: auto` so short menus still hug and chrome stays pinned when content overflows.
**Catchable by**: Section 3: header/footer that look pinned must live outside the scrollport, not just sit at the ends of an overflowing column

## Case: Hiding every desktopTab item removed extension Notifications
**Date**: 2026-09-01 | **Platforms**: extension, narrow web
**Symptom**: Preferences / Security category pages lost Notifications and Connections. Search could still open them; the list could not.
**Root Cause**: `desktopTab` means "also a sidebar tab", but the sidebar only exists when `useIsTabNavigator()` is true. Always hiding the source row deleted the only entry on extension popup and narrow web.
**Fix**: Hide `desktopTab` items only on tab-navigator hosts. Phone still hides them via `mobileHome`.
**Catchable by**: Section 4: a hide rule must keep the host that still needs the list entry; Section 6: layout-visibility helpers need a host-matrix test

## Case: More menu source growth failed web startup graph budget
**Date**: 2026-09-01 | **Platforms**: web (startup graph)
**Symptom**: CI `Web startup graph budget` failed: `sourceSizeBytes` 13173627 / 13172736 (+891 B).
**Root Cause**: `HeaderRight`, `MDHeader`, and `BottomMenu` statically imported `MoreActionButton/index.tsx` (~56 KiB). Layout and theme work in that file entered the first-visit graph.
**Fix**: Load the trigger through `LazyMoreActionButton` so the popover module is a separate chunk. Desktop body uses `overflow-y: auto`.
**Catchable by**: Section 3: header-mounted widgets that grow must stay behind a lazy import; NEW — do not add first-screen source to a file already in the web startup graph

## Case: New lazy native module missing module-id registry
**Date**: 2026-09-01 | **Platforms**: iOS/Android (native union build)
**Symptom**: Native startup graph CI failed: `LazyMoreActionButton.tsx` is not registered in `module-id-registry.json`.
**Root Cause**: Native three-bundle allocation requires every module path in the graph to have a stable ID. Adding a new file under `packages/kit` without `module-id:update` breaks unionBuild.
**Fix**: Run `yarn workspace @onekeyhq/mobile module-id:update --map` for the new path and commit the registry row (`7931`).
**Catchable by**: NEW — new files that enter the native graph must be added to `apps/mobile/bundle-registry/module-id-registry.json` before push

## Case: localTokens/localHistory IndexedDB blob self-heal
**Date**: 2026-09-03 | **Platforms**: desktop (Electron/Chromium storage; web/ext share the code path)
**Symptom**: Desktop users hit permanent SimpleDB read failures on `simple_db_v5:localTokens` / `localHistory` with `UnknownError: Failed to read large IndexedDB value` (OK-61648), blocking builder-based writes the same way as OK-59997 perp.
**Root Cause**: Large Chromium IndexedDB values are external blobs; corruption leaves the record forever unreadable. Self-heal was opt-in and only enabled for `perp`.
**Fix**: Default-on self-heal for the exact Chromium unreadable-blob signature (`UnknownError` + message `includes`); backoff retries (50/500/1000ms) + write-overlap veto before delete; `defaultLogger.app.storage.simpleDbUnreadableSelfHeal` local trail for export. The dead record is already unrecoverable — leaving it blocks builder writes and the app.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers; NEW — durable unreadable storage errors need a default recovery path, not per-entity opt-in

## Case: Prime logout tombstone is not equivalent to a missing SimpleDB record
**Date**: 2026-09-03 | **Platforms**: desktop / web / extension (IndexedDB self-heal path)
**Symptom**: Default-on SimpleDB self-heal would delete an unreadable `simple_db_v5:prime` record; a leftover Supabase session then rebuilt `oneKeyIdAuthState: loggedIn` (silent re-login after logout).
**Root Cause**: `markOneKeyIdLoggedOutPreservingSessions` writes a tombstone in SimpleDB while keeping credentials in `supabaseStorageInstance`. After delete, `getRawData()` is `null`, so `persistMigratedLegacyAuthSessionSourceIfUnset` treats "empty" as "never logged out" and commits LegacyEmailSupabase + `loggedIn`. Unreadable ≠ empty.
**Fix**: `SimpleDbEntityPrime` opts out of unreadable-record self-heal so the Chromium blob error stays loud-fail; other SimpleDB entities remain default-on.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers; NEW — tombstone / monotonic-epoch records must not treat self-heal `null` as "never written"

## Case: Prime web redeem URL rewritten off `/prime/redeem`
**Date**: 2026-09-06 | **Platforms**: Web
**Symptom**: Email link `https://app.onekey.so/prime/redeem?code=` would not stay in the address bar after navigation sync; refresh landed on Home (or Market in dapp mode).
**Root Cause**: `buildAllowList` `pagePath()` runs `removeExtraSlash` (`path.replace(/\/+/g, '')`) then prepends `/`. The rewrite `/prime/redeem` became allowlist key `/primeredeem`, which never matched `getPathFromState`'s real URL, so the path was rewritten to `/`.
**Fix**: Register the public path as literal `PRIME_REDEEM_LANDING_PATH` (`/prime/redeem`) instead of a `pagePath()` key. Regression test calls real `buildAllowList()` and asserts `/primeredeem` is absent.
**Catchable by**: NEW — web public URLs with an inner slash cannot use `pagePath()`; allowlist tests must call `buildAllowList()`, not a handwritten path

## Case: Browser search submits on Chinese IME Enter when typing English
**Date**: 2026-09-08 | **Platforms**: desktop, web, extension
**Symptom**: In Discovery search, using a Chinese IME to type English and pressing Enter once committed the letters and immediately started a Google search (e.g. query `fou r`).
**Root Cause**: `useSearchPopover` treated every Enter as submit. IME confirmation Enter was not ignored, and Chromium fires that keydown after `compositionend` with `isComposing` already false.
**Fix**: Shared IME composition lock ignores composing / keyCode 229 events and holds the lock until after the confirming Enter. Input forwards React composition props through the repository's existing RN-web ESM patch. Discovery inputs disable submit auto-blur; non-native SearchBar defaults to retaining focus while honoring an explicit blurOnSubmit setting.
**Catchable by**: NEW — web/desktop inputs that submit on Enter must ignore IME composition (including the post-compositionend confirming Enter), retain focus, and test the patched production ESM entry rather than the unpatched CJS entry

## Case: Cached banner quotes mask same-identity CMS logo updates
**Date**: 2026-09-15 | **Platforms**: desktop, web, iOS, Android, extension (Market Home banners)
**Symptom**: After keeping hydrated quote rows across 30s list polls (anti-flash), a CMS logo change on the same banner `_id` never appeared until remount or identity change.
**Root Cause**: `mergeBannerQuotes` replaced the fresh list `tokens` with cached quote rows, then that merged list was passed into `hydrateMarketBannerQuotes`, so `previewLogos` was built from stale cached logos.
**Fix**: Hydrate from the raw banner list; overlay latest preview logos onto cached quote rows for display and hydrate-failure fallback. Quote membership still only changes after a completed hydrate.
**Catchable by**: Section 4: Data flow end-to-end; NEW — an anti-flash cache must not become the source of truth for poll fields that are allowed to update

## Case: Stock list defaulted to 24h volume instead of market cap
**Date**: 2026-09-15 | **Platforms**: all Market stock lists
**Symptom**: Opening the Stocks tab sorted by 24h volume on first load (OK-63392).
**Root Cause**: `DEFAULT_MARKET_STOCK_SORT_BY` was `'volume24h'`.
**Fix**: Default sort is `'marketCap'` descending; list hook tests assert the first request and the cleared-column restore.
**Catchable by**: Section 4: Implementation matches original requirement; Section 6: default sort covered by tests

## Case: Favoriting AAPL listing starred chain aapl in search
**Date**: 2026-09-15 | **Platforms**: all (universal search)
**Symptom**: Starring the AAPL collection made other-network aapl tokens appear favorited (OK-63400).
**Root Cause**: Search rows used nested/inferred `stock.stockId` for `MarketStarV2`, so chain tokens shared the `stock:AAPL` watchlist key with the listing.
**Fix**: Only listings from `/utility/v1/stocks/search` (top-level `stockId`, no chain identity) pass `stockId` to star/nav; chain tokens keep chain identity even when nested stock metadata is present.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers; NEW — listing identity and chain-token identity must not share watchlist keys

## Case: Tokens without API stock ID opened stock detail
**Date**: 2026-09-15 | **Platforms**: all Market/search navigation
**Symptom**: xStock / ticker-named tokens without a server stock ID opened MarketStockDetail (OK-63401).
**Root Cause**: `resolveMarketStockId` inferred IDs from `underlyingAssetTicker` and xStock naming.
**Fix**: Resolve stock routes only from explicit `stockId` / `stock.stockId`. Search navigation additionally requires a top-level listing `stockId`.
**Catchable by**: Section 4: identity heuristics; NEW — do not infer product identity from display names or related tickers

## Case: Global search omitted `/utility/v1/stocks/search`
**Date**: 2026-09-15 | **Platforms**: all (universal search)
**Symptom**: Searching a ticker in global search returned tokenized chain tokens only, not the stock listing.
**Root Cause**: `universalSearchOfV2MarketToken` only called `searchV2Token`.
**Fix**: Universal search also calls `searchMarketStocks` and prepends mapped listings. Swap Pro keeps token-only search via `includeStockListings`.
**Catchable by**: Section 4: Data flow end-to-end API → state → UI; NEW — new identity APIs must be wired into every search surface that presents that product

## Case: K-line last-value badge used mid-amount ellipsis
**Date**: 2026-09-15 | **Platforms**: desktop, mobile, web, extension
**Symptom**: Chart last-value labels showed `$77,250...K` instead of OKX-style `$77.25K`.
**Root Cause**: `formatChartPrice` truncated the numeric body at 8 characters and inserted `...` before the K/M/B unit, so compact units still dumped extra decimals.
**Fix**: Round compact and >=$1 amounts to 2 decimals; drop extra decimals instead of mid-amount ellipsis; keep trailing `...` only when integer+unit still cannot fit.
**Catchable by**: Section 6: visual/format bugs need a regression test of the exact display string; NEW — compact-unit labels must not insert ellipsis before the unit

## Case: Wallet-home Stocks tab reused tokenized stock list
**Date**: 2026-09-15 | **Platforms**: desktop, mobile, web, extension
**Symptom**: Wallet Home PopularTrading Stocks showed tokenized tickers like `AAPLon` instead of public stocks (TCENT, IWM).
**Root Cause**: Stocks category reused `fetchMarketTokenList` (`/utility/v2/market/tokens?type=stocks`) instead of the public stocks API used by Market Stocks.
**Fix**: Detect the stocks category and load `fetchMarketStockList`; map `stockId` / `stockListingName` for display and hide network icons.
**Catchable by**: Section 4: shared hook/utility modified → check all category consumers; NEW — a Market category named like another product surface must use that surface's list API, not the generic token list

## Case: Universal search mixed stock listings into the Market tab
**Date**: 2026-09-16 | **Platforms**: Desktop, Web, Extension, iOS, Android
**Symptom**: Searching AAPL put the real stock next to AAPLon / xStock under Market, and the Liquidity column showed `--` because listings have no liquidity.
**Root Cause**: `V2MarketToken` search prepended stock listings into the same result bucket and reused the token table columns.
**Fix**: Split stock listings into `MarketStock` with their own tab/section and show Name / Price / Market cap / Volume.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — mixed asset types in one search tab need their own columns and empty-tab hiding

## Case: Native union build failed on unregistered search helpers
**Date**: 2026-09-16 | **Platforms**: iOS, Android (native union build)
**Symptom**: CI Native startup graph budget failed; Codex/Devin flagged `universalSearchTabs.ts` and `marketSearchMetric.ts`.
**Root Cause**: New files entered the native Metro graph via sync imports but were missing from `module-id-registry.json`.
**Fix**: Register both paths with `updateRegistryFromModulePaths` and commit IDs `13357` / `23019`.
**Catchable by**: NEW — new `packages/kit` files on the native startup graph must be registered before push

## Case: Market search preset hid the new Stocks section
**Date**: 2026-09-16 | **Platforms**: iOS, Android, extension (Discovery market header)
**Symptom**: Searching AAPL from Discovery Market showed only AAPLon / AAPLx under Market; the real listing appeared only after tapping Stocks.
**Root Cause**: `initialTab="market"` landed on the Market tab, which filters sections by title. Stocks is a different title, and native Discovery does not focus `ETabRoutes.Market`, so All-tab prioritization never ran.
**Fix**: Open the All tab for the market preset and treat `initialTab="market"` as market-focused so Stocks / Market / Perp stay first.
**Catchable by**: Section 3: Cross-platform Impact — a tab-route focus gate must also cover hosts that pass `initialTab`; Section 4: shared filter after splitting a section title

## Case: Market detail back walked leftover token pages
**Date**: 2026-09-16 | **Platforms**: iOS, Android, Desktop, Web
**Symptom**: Switching tokens in a Market detail, or opening multiple details from Wallet Home, made the top-left back button pass through previous detail pages instead of returning to the Market list.
**Root Cause**: Home and the token selector used nested `navigate`, which stacked `MarketDetailV2` / `MarketStockDetail`. The custom back handler only `pop()`ped one screen, and native empty history reset to `TabMarket` which does not exist on Discovery.
**Fix**: Collapse the Market/Discovery stack to `[list, one detail]` when opening or switching a detail, and `popToTop` when the previous route is still a leftover detail.
**Catchable by**: Section 4: Logic moved between files carries its surrounding guard/condition; NEW — custom back handlers must collapse stacked same-feature screens, not assume one-to-one push/pop

## Case: Market detail collapse treated banner and SwapPro as leftover token pages
**Date**: 2026-09-17 | **Platforms**: iOS, Android, Desktop, Web
**Symptom**: Home banner → banner list → token detail back skipped the banner list; switching tokens from that path reset away the banner page. SwapPro modal token changes rewrote the background Market stack. Native empty-history back could land on Browser instead of Market.
**Root Cause**: `MarketBannerDetail` was counted as a leftover detail, so back used `popToTop` and switch used `reset` to `[list, detail]`. `openOrReplaceMarketDetailRoute` rewrote any unfocused Main Market stack, including when SwapPro owned the focused detail. Native `CommonActions.reset` to `TabDiscovery` omitted `defaultTab`.
**Fix**: Treat only token/stock/native pages as leftover details and keep banner hosts when collapsing. Skip rewriting Main only when the focused route is a market detail the found stack does not own. Pass `defaultTab: global_market` on native list reset.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — a collapse/reset of stacked feature screens must preserve legitimate intermediate hosts and must not rewrite an unfocused background stack

## Case: SwapPro setParams cleared disableTrade and from
**Date**: 2026-09-17 | **Platforms**: iOS, Android, Desktop, Web
**Symptom**: Switching tokens inside SwapPro market detail could re-enable Buy/Sell and break Back, resetting a TabDiscovery route onto SwapModal.
**Root Cause**: `replaceFocusedMarketDetailRoute` wrote every identity key including `undefined` for `from` / `disableTrade` / `showFavoriteButton`. SET_PARAMS merges those undefineds over the SwapPro-owned route params.
**Fix**: Omit SwapPro-owned keys when updating `SwapProMarketDetail` in place so the modal keeps disableTrade and from.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — SET_PARAMS that writes explicit undefined must not clobber host-owned route flags the caller does not re-supply

## Case: Market Simple chart last price lagged the title quote
**Date**: 2026-09-17 | **Platforms**: Desktop, Web (Market detail Simple chart; same component on stock/token desktop layouts)
**Symptom**: AAPL Simple 1H showed title `$332.41` while the chart's last price label stayed at `$334.76`.
**Root Cause**: Simple fetched 5m historical buckets once and never merged the live title quote. The last point was a 5m cutoff (often the still-open bucket's stale close). Pro already pushed websocket last-close into the title; Simple did the opposite and froze the line.
**Fix**: Drop a still-open bucket, keep closed 5m cutoffs, and append a single `[now, titlePrice]` point so the line tail tracks the title without rewriting a closed cutoff.
**Catchable by**: Section 4: Data flow end-to-end; NEW — a Simple/line chart that uses coarse buckets must overlay the same live quote the header reads, not wait for the next bucket close

## Case: Market Simple chart live merge skipped stale/future bars and compact labels
**Date**: 2026-09-17 | **Platforms**: Desktop, Web (Market detail Simple chart)
**Symptom**: 1H title `$0.0000653` while hover and the last-value tag showed `$0.0006459` / `$0.000645`; pre-market share 1H stayed on the last session close.
**Root Cause**: Merge skipped when the last closed bar was outside `rangeSeconds` or `t > now`, so the line never received the title quote. Hover used `numberFormat` string flattening and the axis used an 8-character `$0.0₄…` compact form, so even a matching value looked like a different price.
**Fix**: Always append `[now, titlePrice]` after dropping open/future tail bars; render hover with `NumberSizeableText` `price` (same as the title) and give the axis a 10-character budget so `$0.0000653` stays in full.
**Catchable by**: Section 4: Data flow end-to-end; Section 6: hover vs last-value vs title must share one formatter; NEW — do not skip a live overlay because the last historical bar sits outside the visible window

## Case: Chart axis and header rounded the same quote with two different algorithms
**Date**: 2026-09-17 | **Platforms**: Desktop, Web, iOS, Android (Market Simple chart, Swap stock chart)
**Symptom**: Header showed `$0.001235` while the axis last-value tag showed `$0.0012345`; at five leading zeros the header used `$0.0₅653` and the axis used `$0.00000653`. Widening the axis character budget to 10 only moved the mismatch to a different price band.
**Root Cause**: Two independent formatters. `formatPrice` rounds the decimal string half-up to `4 + leadingZeros` places via BigNumber and switches to subscript above 4 zeros. `formatChartPrice` truncated a double's full decimal expansion to a character budget and switched to subscript above 5 zeros. Matching them by tuning the budget only widens the band where they happen to agree.
**Fix**: Give `formatChartPrice` the same sub-$1 rule — 4 significant digits, subscript above 4 leading zeros. Round the `toExponential()` digit string rather than calling `toFixed` on the double, because the double behind `0.0012345` is `0.00123449…` and would round down. Locked in with a test that compares both formatters over a price sweep, plus one that pins the deliberate divergences (axis drops trailing zeros and compacts K/M/B).
**Catchable by**: NEW — when two components must display the same number, assert equality against the other formatter; matching the rendered width or digit budget is not the same as sharing the rounding rule

## Case: Pro K-line chart rounded sub-$1 prices away from the header
**Date**: 2026-09-17 | **Platforms**: iOS, Android (Market detail Pro chart — mobile has no Simple chart)
**Symptom**: The header and the chart could print different digits for one quote, e.g. `$0.001235` above `0.001234`. Reported from a mobile screenshot where the axis also mixed `0.0₄9463` with `0.0002756`.
**Root Cause**: `formatTradingViewNativePriceTick` in `chartLayout.ts` is a third price formatter, independent of `formatPrice` and `formatChartPrice`. It called `toFixed` on the binary double, so `0.0012345` (stored as `0.00123449…`) rounded down while the header's BigNumber `ROUND_HALF_UP` on the decimal string rounded up.
**Fix**: Round the `toExponential()` digit string half-up inside the worklet. Left `PRICE_LEADING_ZERO_SUBSCRIPT_THRESHOLD = 3` untouched: subscript versus plain is notation, and the chart legitimately compacts harder than the header. Test compares both formatters after expanding subscripts and normalizing trailing zeros, so it asserts the value and ignores the notation.
**Catchable by**: NEW — when two components show the same number, the parity test must compare the value after normalizing notation; and a repo can hold more than two formatters for one concept, so grep for every implementation before declaring a display bug fixed

## Case: Watchlist stock rows rendered NaN prices while their quote batch was still in flight
**Date**: 2026-09-17 | **Platforms**: Desktop, Web (Market detail token selector; Market Home watchlist shared the same hook)
**Symptom**: OK-63638. Switching the detail-page selector from Favorites to another tab and back flashed four stock rows with placeholder logos, a literal `NaN` price and `--` for every other metric, while the crypto rows in the same list vanished entirely for ~1s.
**Root Cause**: Tab switching swaps `WatchlistTokenSelectorList` for `CategoryTokenSelectorList`, so `useMarketWatchlistTokenList` remounts with every request reset. Its merge step builds listing (stock/asset) rows straight from the local watchlist record — `stockId` alone is enough for a name — and filled the missing quote fields with `NaN`, whereas spot rows require a server match and were dropped. Those synthesized rows made `data.length > 0`, which defeated the list's `isLoading && data.length === 0` spinner guard, and the price cell was the only metric with no empty-value branch.
**Fix**: Hold listing rows back until the quote batch resolves (distinguish "batch unresolved" from "batch returned no entry", so delisted favorites stay removable); cache the resolved batch on `IMarketWatchlistDataCache.listing` and park the ref on the selector shell that outlives the tabs, invalidating it when the watchlist gains an uncovered entry; give the price cell the same `--` fallback the other metrics already had.
**Catchable by**: Section 5: "not loaded" vs "empty" properly distinguished — a row synthesized from local state is not loaded data; NEW — when one list builds rows from two sources with different readiness, the loading guard must key on the slowest source, not on row count

## Case: Same-route detail entry still pushed another page
**Date**: 2026-09-17 | **Platforms**: iOS, Android, Desktop, Web
**Symptom**: Opening a token from a list while already on a detail page of the same route added another detail page, so Back walked through the previous token.
**Root Cause**: `useToDetailPage` derived `shouldReplaceCurrentDetail` from `currentRouteName !== detailRouteName`, so the same-route case fell through to `navigation.push`. The stack collapse added for the token selector never ran on this entry.
**Fix**: Add a `shouldUpdateCurrentDetail` branch that calls `setParams` with `buildReplacedMarketDetailParams`, sharing the identity-clearing list with the selector path.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — a "replace instead of push" option must also cover the same-route case, not only route changes

## Case: Extension preview handle survived a token switch
**Date**: 2026-09-17 | **Platforms**: Browser extension (expand tab)
**Symptom**: Switching assets on an extension market detail could show a retry error instead of the new asset.
**Root Cause**: `bg` writes the preview into `chrome.storage.session` and the expand-tab `main` runtime reads `marketTokenPreviewId` back from the URL hash. `DETAIL_ROUTE_PARAM_KEYS` omitted that key, and SET_PARAMS merges, so the stale handle stayed attached to the new identity.
**Fix**: Add `marketTokenPreviewId` to the cleared identity keys so a switch without a new handle writes `undefined`.
**Catchable by**: Section 4: state atoms modified → verified all readers/writers; NEW — an identity-clearing allowlist must enumerate every route param that carries cross-runtime handles

## Case: Selector keyboard stayed up after picking a searched token
**Date**: 2026-09-17 | **Platforms**: Android
**Symptom**: Searching in the market token selector and tapping a result left the IME on top of the detail page unless the list had been dragged first.
**Root Cause**: The selector list uses persist-taps, so a row tap never blurs the SearchBar. Closing the modal alone does not blur the RN input.
**Fix**: Blur the focused RN input (`blurFocusedInput`) on select. Do not use `dismissKeyboard` here — its Android `hideSoftInputFromWindow` blocks the next programmatic `autoFocus` from showing the IME.
**Catchable by**: Section 5: stale IME / focus state after dismiss; NEW — closing an autoFocused overlay must blur its input, and window-level IME hiding must not be used on a path that later autoFocuses

## Case: Empty stock 24h change rendered as zero in watchlist
**Date**: 2026-09-17 | **Platforms**: iOS, Android, Desktop, Web, Browser extension
**Symptom**: OK-63645. Some stock favorites such as ICBC showed `0.0%` for the 24-hour change when the quote had no change value.
**Root Cause**: The stock batch API represented a missing `priceChange24hPercent` as an empty string, and the shared watchlist hook converted it with `Number('')`, producing a valid zero.
**Fix**: Normalize the raw change before conversion, map missing or invalid values to the existing `-`/`NaN` sentinel, and preserve the valid string `'0'` as zero.
**Catchable by**: Section 4: edge cases covered; Section 6: bug fix includes a regression test — numeric API tests must distinguish an empty string from a real zero

## Case: Metro stale-lock concurrency test reclaimed fresh locks
**Date**: 2026-09-18 | **Platforms**: CI, local development tooling
**Symptom**: PR unit-test shard intermittently failed with `ENOTEMPTY` while two cleaners reclaimed a stale Metro cache lock.
**Root Cause**: The test used `staleMs: 0` to make its fixture stale, which also made a newly created ownerless lock immediately reclaimable before its owner file was written.
**Fix**: Backdate only the initial stale fixture and use a nonzero stale threshold so replacement locks remain fresh during acquisition.
**Catchable by**: Section 6: tests cover race conditions; NEW — concurrency tests must make the intended stale fixture old without making newly created resources instantly stale

## Case: Home Market watchlist View more used a smaller font than other tabs
**Date**: 2026-09-18 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: OK-63673. Wallet Home Market watchlist "View more" rendered at 14px while Trending/Stocks/other category tabs used 16px, so switching tabs jumped the Market block height.
**Root Cause**: Watchlist built a custom Button child (`$bodyMdMedium` + `$5.5` icon) copied from a Perps polish; category tabs kept the standard medium Button (`iconAfter` + `$bodyLgMedium`).
**Fix**: Restore the watchlist footer to the same standard Button API as `MarketCategoryTokenList`. Leave Perps Home View more unchanged.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — duplicated UI across sibling tabs must share one control, not a later one-off restyle

## Case: Home Market stock/top-coin rows were 60px while token rows were 68px
**Date**: 2026-09-18 | **Platforms**: Desktop, Web, Extension
**Symptom**: OK-63673 follow-up. Wallet Home Market rows measured 716×60 for stocks/top coins and 716×68 for trending tokens with an address, so switching tabs still jumped height after the View more font was unified.
**Root Cause**: `Table` defaults `minHeight` to 60. One-line stock/native identity cells stay at that floor; address + copy-button cells grow to 68.
**Fix**: Set home Market table `minHeight` / `estimatedItemSize` to 68 so every tab's rows match the taller token row.
**Catchable by**: Section 3: UI changes verified on desktop; NEW — when a list mixes one-line and two-line cells, lock the row minHeight to the taller variant before declaring tab-switch height stable

## Case: Market detail search stock list loaded from scratch every open
**Date**: 2026-09-18 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: OK-63683. Opening Market detail search showed a 1–2s spinner on Stocks, while Favorites / Trending / Top Coins returned immediately. Re-entering search loaded Stocks again.
**Root Cause**: `useMarketStockSelectorList` cold-fetched `/utility/v1/stocks` on every mount (`undefinedResultIfReRun` + empty init, no SWR). Rows were published only from `listState` after an effect, so even a cached first page still rendered as empty + spinner. Home stocks already persisted under `swrKeys.marketHomeStocks`.
**Fix**: Hydrate the default selector list from the selector SWR slot, falling back to the Home stocks cache; keep cached rows on screen while revalidating; only show the full-page spinner when there are no rows.
**Catchable by**: Section 5: "not loaded" vs "empty"; NEW — a remounted picker that already has a sibling list cache must render that cache instead of treating the next fetch as a first load

## Case: Market selector showed end-of-list while the cached first page was still revalidating
**Date**: 2026-09-18 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: After cache-first hydration, Market detail search Stocks showed `ListEndIndicator` during the silent first-page refresh, so a short cached page looked complete even though `nextCursor` still existed.
**Root Cause**: `canLoadMore` used `!isLoading`. Cached rows made the returned `isLoading` false for the spinner, but `usePromiseResult`'s loading flag still flipped `canLoadMore` off; the footer treated "cannot load more" as end of list. `onEndReached` during that window was dropped.
**Fix**: Track `isRevalidatingFirstPage` until the remote first page for this query settles; hide `ListEndIndicator` in that window; queue `loadMore` and flush it after the first page lands.
**Catchable by**: Section 4: edge cases loading vs empty; NEW — a cache-first list must not render an end sentinel while the first remote page is still in flight

## Case: Desktop Home stocks SWR was skipped so Market search could not hydrate
**Date**: 2026-09-18 | **Platforms**: Desktop, Web, Extension
**Symptom**: OK-63683 remaining P2. Opening Market detail search on desktop still waited on `/utility/v1/stocks` because Home never wrote `swrKeys.marketHomeStocks`.
**Root Cause**: `useMarketStockList` only set `swrKey` when `platformEnv.isNative`, so desktop/web Home visits left the selector with no sibling cache.
**Fix**: Persist Home stocks under `swrKeys.marketHomeStocks` on every platform so the selector can hydrate from the same slot.
**Catchable by**: Section 3: identified which platforms consume modified code; NEW — a native-only SWR write cannot be the cache source for a cross-platform picker

## Case: Queued stock selector load-more used the cached cursor
**Date**: 2026-09-18 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: After cache-first search hydration, scrolling to the bottom during the 1–2s first-page refetch could request page two with the cached `nextCursor` and append it onto a newer first page.
**Root Cause**: `remoteQueryKeyRef` was written in the fetch callback before `listState` applied the remote first page. The queue effect then called `loadMore()` with the cached cursor still in the closure.
**Fix**: Publish the remote first page as `currentListState` on the same render (Home’s pattern) so a flushed `loadMore` uses the remote cursor and items.
**Catchable by**: Section 5: race conditions in async operations; NEW — a queued pagination flush must use the remote first page, not the cache snapshot that is still in React state

## Case: Home Market 68px row minHeight stretched the table header
**Date**: 2026-09-18 | **Platforms**: Desktop, Web, Extension
**Symptom**: OK-63673 follow-up. Desktop Home Market data rows were locked to 68px, but `TableHeaderRow` spreads `rowProps` before `headerRowProps`, so the header also became 68px.
**Root Cause**: `headerRowProps` only set padding/margin and did not override `minHeight`.
**Fix**: Set desktop `headerRowProps.minHeight` to 0 so the header stays content-sized while data rows keep the 68px floor.
**Catchable by**: Section 4: UI changes verified on desktop; NEW — when rowProps set minHeight, headerRowProps must override it or the header grows with the rows

## Case: Weak-network Market home hid Stocks and Robinhood tabs
**Date**: 2026-09-18 | **Platforms**: Desktop, Web, Extension; Native when config cache is cold
**Symptom**: OK-63704. On a weak or offline network, Market home only showed Favorites / Trending / Top coins / Perps. Stocks and Robinhood tabs disappeared.
**Root Cause**: Those two tabs come only from `basic-config` `spotCategories`. The pre-config fallback listed `trending` alone. Desktop/web also skipped SWR for that config, and `memoizee({ promise: true })` reused the rejected fetch.
**Fix**: Persist `basic-config` on every platform, drop failed memoizee entries, keep Stocks / Robinhood tab identities in the cold fallback, and show Retry on token-list empty errors.
**Catchable by**: Section 4: edge cases loading vs empty; NEW — a remote-driven tab strip must not drop tab identities while its config request is pending or failed

## Case: Pinned TradingView release reused pre-pin CacheStorage
**Date**: 2026-09-18 | **Platforms**: Web
**Symptom**: WEB-01 pinned the chart embed trust root in the app build, but a client that had already cached a malicious asset under `onekey-tradingview-embed:${version}` could still execute those bytes after upgrade.
**Root Cause**: The new worker kept the same CacheStorage namespace. `openTradingViewBootstrapCache()` looked for markers at the versioned `embed-manifest.json` URL, missed the old `/embed/latest.json` marker, and did not reset. `cacheTradingViewAssets()` then skipped integrity checks on cache hits.
**Fix**: Move pinned/current caches to `onekey-tradingview-embed-pin-v1:`, delete the legacy `onekey-tradingview-embed:` namespace when adopting a release, and regression-test that a poisoned legacy entry is not served.
**Catchable by**: Section 4: implementation matches original requirement — a trust-root change must also rotate or re-verify the persistent cache that will execute those bytes

## Case: Stale HideTabBar cleanup covered the market trade buttons
**Date**: 2026-09-20 | **Platforms**: iOS, Android
**Symptom**: OK-63513. After switching tokens a couple of times on the market detail page, the bottom tab bar reappeared over the trade buttons, so the buttons looked cut off or missing.
**Root Cause**: `EAppEventBusNames.HideTabBar` carries a bare boolean, so the last writer wins. A leaving market detail instance ran its focus cleanup after the surviving instance had already asked for a hidden tab bar, and its `false` resurrected it. The focus effect does not depend on route params, so an in-place `setParams` switch never re-asserted `true`. The trade footer is a plain flex sibling padded only by `useSafeAreaInsets().bottom`, so a visible tab bar drew straight over it.
**Fix**: Route every writer through a `hideTabBarRequests` registry that resolves the union of live per-instance requests, and pad the trade footer with `usePageFooterSafeAreaBottom() + usePageFooterTabBarHeight()` so a visible tab bar cannot overlap it.
**Catchable by**: Section 4: state atoms modified → verified all readers/writers; NEW — a global boolean owned by several screens needs per-instance request ownership, and a footer outside Page.Footer must claim the tab bar inset itself instead of trusting the hide path

## Case: Market detail footer used a stricter identity than the chart
**Date**: 2026-09-20 | **Platforms**: iOS, Android, Desktop, Web, Extension
**Symptom**: OK-63513 follow-up. After switching tokens on market detail, some tokens (BTC, Solana, ERC-20) lost the bottom trade buttons even when the chart rendered.
**Root Cause**: Footer visibility compared raw `address.toLowerCase()` + `networkId` + `decimalsResolved`. Route/store identity can be a short code (`sol`), a CoinGecko id (`bitcoin`), or an empty native address, while `tokenDetail` uses `btc--0` / `sol--101` and may omit or case-fold the address. Switching also clears `tokenDetail` before the next fetch, so the mobile footer waited on full detail while the chart already accepted a matching preview.
**Fix**: One `isMatchingMarketTokenIdentity` for chart, footer, and preview merge. Footer show/hide is identity-only; decimals stay on quote/stock skeleton. Mobile footer reads the same display token (preview or detail) as the chart.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — two surfaces that represent the same market token must share one identity compare, and decimal readiness must not unmount the trade footer

## Case: Market display preferred stale detail over the new preview
**Date**: 2026-09-20 | **Platforms**: iOS, Android, Desktop, Web, Extension
**Symptom**: OK-63513 follow-up review. Switching tokens could still hide the footer, pass `bitcoin` into Swap, or treat a previous native coin as the current mint.
**Root Cause**: `displayTokenDetail` kept the old full detail whenever it existed, even if a new preview belonged to another token. Native identity treated any contract vs empty address as the same asset. Placeholder networks matched every chain. Discovery hide-tab-bar had no unmount release.
**Fix**: Prefer the new preview when identities differ; native shortcut only for empty/zero/ticker; placeholder nets only match a concrete chain or the same placeholder string; Swap execution blanks non-contract ids; Discovery releases its owner on unmount.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — a display fallback must not keep previous full detail over a newer matching preview

## Case: Swap invitee reward blocked watch-only EVM as unsupported
**Date**: 2026-09-20 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: Opening Swap 奖励 from a watch-only account showed “当前账户不支持。请连接一个 EVM 账户后重试” with no action, while Perps/Earn still allowed viewing.
**Root Cause**: Viewing reused HD/HW invite-code identity (`getReferralCodeWalletInfo`) and `getCurrentEvmAccountAddress` only resolved an ETH sibling via `indexedAccountId`, which Others accounts do not have.
**Fix**: Resolve Others EVM addresses from the stored account; fetch rebate by that address; map no-wallet / no-EVM empty state to Perps `InviteeRewardNoWallet`. Binding stays HD/HW-only.
**Catchable by**: Section 4: shared hook/utility modified → checked all consumers; NEW — a viewing surface must not reuse a bind-only wallet-identity gate

## Case: Market detail search omitted stock listings
**Date**: 2026-09-20 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: Searching AAPL from Market detail returned tokenized chain assets such as AAPLx, but not the aggregated AAPL stock listing shown by universal search.
**Root Cause**: Both detail token selectors only called the V2 market-token search path; the stock selector hook already supported `/utility/v1/stocks/search` but was unmounted whenever a search query was present.
**Fix**: Run stock and market-token search independently, render separate Stocks and Market sections, and preserve `stockId` navigation separately from chain `network + address` navigation.
**Catchable by**: Section 4: Data flow end-to-end API → state → UI; NEW — every product search entry must wire all product identity APIs that its result UI promises

## Case: Reselecting the current stock cleared its chart
**Date**: 2026-09-20 | **Platforms**: Desktop, Web
**Symptom**: OK-63786. Selecting the stock already open in Market detail left the page on the same symbol but removed its K-line.
**Root Cause**: Stock rows do not carry a resolved token variant, so same-stock navigation called `prepareStockTokenDetail` with an empty identity. That cleared the loaded token state, while the unchanged route identity did not restart the detail request.
**Fix**: Preserve the loaded token state when a retained desktop/web stock route reselects the same `stockId` without an explicit variant, while still applying the route parameter update.
**Catchable by**: Section 4: state data flow end-to-end; NEW — idempotent same-identity navigation must not clear state whose refetch key remains unchanged

## Case: Mobile stock selector could not identify the detail behind its modal
**Date**: 2026-09-20 | **Platforms**: Mobile
**Symptom**: OK-63786 follow-up. Reselecting the currently displayed stock from the mobile selector still cleared the K-line.
**Root Cause**: The same-stock guard read `useRoute()` from the selector modal, so it never saw the `MarketStockDetail` route and `stockId` underneath the overlay.
**Fix**: Resolve the active stock identity from the nested Market/Discovery stack in the root navigation state before deciding whether to preserve loaded token detail.
**Catchable by**: Section 4: logic moved between scopes carries its surrounding context; NEW — modal actions that mutate background-page state must derive identity from the owning stack, not the modal route

## Case: Grouped Market stock search stopped after its first page
**Date**: 2026-09-20 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: Market detail search exposed only the first 20 matching stock listings even when the API returned another cursor.
**Root Cause**: The grouped search result components consumed the stock hook's first-page items but ignored `canLoadMore`, `loadMore`, and load-more error state.
**Fix**: Add progressive Show more pagination to expanded Stocks results on desktop and mobile, including loading feedback and retry after a failed page.
**Catchable by**: Section 4: data flow end-to-end API → state → UI; NEW — every paginated hook consumer must wire the cursor, loading, and retry outputs or explicitly document a result cap

## Case: Whitespace Market search showed the default stock list
**Date**: 2026-09-20 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: Typing only spaces in Market detail search hid the category tabs and rendered the unfiltered stock list as search results.
**Root Cause**: Search mode used a truthy debounce string, so `"   "` entered grouped search. The stock hook then trimmed the query to empty and called the default list endpoint.
**Fix**: Gate search mode on the trimmed query, and pass `searchOnly` so grouped search never hydrates the default stock list.
**Catchable by**: Section 4: empty vs loaded data; NEW — a search surface that reuses a list hook must distinguish "no query" from "unfiltered browse"

## Case: Simple mode chart froze because it had no live price source at all
**Date**: 2026-09-20 | **Platforms**: Desktop, Web, Extension (wide layout only; Simple mode never mounts on native)
**Symptom**: OK-63597 reopened. On the market detail page the price and the K-line looked stuck and drifted ~0.6-1% from third-party quotes, minutes at a time. Pro mode on the same token stayed live. The earlier fix had aligned chart and header, so they now looked stale together instead of disagreeing.
**Root Cause**: Simple mode had two dead inputs. `tokenDetail.price`, which the chart pins its last point to, comes from a 6s poll of `/utility/v2/market/token/detail`, and that endpoint answers from a snapshot holding one price for minutes. The `StockSimpleChart` series itself was fetched once with no `pollingInterval`, so the drawn history stopped at mount time. Pro mode looked live for an unrelated reason: TradingView runs its own K-line feed inside the embed and reports the price back through `TRADINGVIEW_PRICE_UPDATE`, a path Simple mode never mounts.
**Fix**: Added `useMarketKlineLivePrice`, which polls the token K-line endpoint (proven live for the same token whose snapshot was frozen) every 6s and writes the newest bucket close back through `applyChartPriceUpdate`, plus range-aware polling for the drawn series. The 6s cadence stays inside `CHART_PRICE_FRESHNESS_MS` so the snapshot poll cannot overwrite the fresh price, and the write timestamp is forced strictly newer because `MarketTokenPrice` silently drops a non-newer `lastUpdated`.
**Catchable by**: NEW — a `usePromiseResult` `pollingInterval` must not vary with UI state: the first attempt derived it from the selected range, and because a changed interval is treated as a timer retune that withholds the dependency-triggered run for the full new duration, every range switch sat on the previous range's line for minutes. Pace per-variant work inside the request instead, keeping one constant interval. NEW — an event stream is not a refresh mechanism: the ohlcv websocket only emits on a trade, so a first attempt that subscribed Simple mode to it was inert on exactly the thin markets whose snapshot sits still. Verify a "live" source actually delivers for the failing asset (not just that the subscription registered), and treat `dataCount` as no evidence at all since consumers clear it on every frame. A new `usePromiseResult` poll on this route also needs `checkIsFocused: false`, or a modal still on the stack gates every tick into a no-op; and when checking any poll by hand, confirm the window is visible first, because a hidden document parks the whole chain.

## Case: Recommend network badge treated only empty contracts as mainstream
**Date**: 2026-09-23 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: ASTER and AAVE still showed a network badge on the recommend grid. After adding them to the watchlist the badge disappeared.
**Root Cause**: The badge hid only when `contractAddress` was blank or the config already had `assetId`. Mainstream coins that are ERC-20s still have a contract, and the top-coin match that assigns `assetId` ran only on add.
**Fix**: Resolve the same top-coin listing before painting the badge, hide it until that match finishes, and reuse the result when the user adds the tokens.
**Catchable by**: Section 4: data flow end-to-end; NEW — a display rule and the later save rule must share one identity, not a cheaper proxy that only covers part of the set

## Case: Mobile simple-chart last price kept raw digits
**Date**: 2026-09-28 | **Platforms**: iOS, Android (main WebView chart)
**Symptom**: The green last-price badge on the mobile simple chart read `$0.184056...` while the axis ticks beside it were `$0.19` / `$0.18`, and desktop/web showed `$0.1841`.
**Root Cause**: Desktop passes `formatChartPrice` as the series formatter, which the price scale uses for both ticks and the last-value badge. The native WebView cannot receive that function. Tick labels went through the embedded compact formatter, but the badge stayed on the scale's default precision and was then cut with an ellipsis.
**Fix**: When compact prices are enabled, install the same embedded `formatChartPrice` as the WebView chart's `localization.priceFormatter`, and remount the WebView when that formatter source changes so a stale document cannot keep the old badge text.
**Catchable by**: Section 3: a shared chart component with a native WebView must check that axis labels and the last-value badge use the same formatter; a function prop dropped by `JSON.stringify` is not applied inside the page.

## Case: Stock overview showed the transactions column header
**Date**: 2026-09-28 | **Platforms**: iOS, Android (main)
**Symptom**: The stock detail Overview tab opened with 类型/时间, 数量, 价值/价格 above the stock summary.
**Root Cause**: The sticky column header treated the first tab as the transactions table. Stock and top-coin overviews are not that table.
**Fix**: Show the column header only for a real table tab. Stock and top-coin overviews, and Financials, render none; My position still shows its columns.
**Catchable by**: Section 4: a shared tab chrome must be gated by the tab's content, not by "first tab".

## Case: Stock trade opened Swap Pro
**Date**: 2026-09-28 | **Platforms**: iOS, Android (main)
**Symptom**: Tapping Trade on a stock token opened the Swap tab with 专业 selected and the order book, instead of 股票.
**Root Cause**: The mobile market footer always called `prepareSwapProEntry`, which sets the swap type to Limit. Stock tokens already carry `isStock`, and the stock tab has its own entry state.
**Fix**: Stock trades call `prepareStockSwapEntry`, which selects the stock tab and the tapped token, and clear any pending pro jump so it cannot switch the tab back to Limit.
**Catchable by**: Section 4: a shared Trade action must branch on the token kind; the destination tab is part of the behavior, not a default of the Swap screen.

## Case: Stock variant picker showed no data before the list
**Date**: 2026-09-28 | **Platforms**: iOS, Android (main)
**Symptom**: Opening the stock token picker first showed 暂无数据 and 重试, then the issuer and chain list replaced it.
**Root Cause**: The variants request did not report loading, so a missing result was treated as an empty response until the request finished.
**Fix**: Keep the picker in a loading skeleton until the response belongs to the current stock. Show 暂无数据 only after that response has no items.
**Catchable by**: Section 4: empty versus not-loaded must stay distinct; a request that has not settled is not an empty result.

## Case: Mainstream coin trade opened Swap Pro
**Date**: 2026-09-28 | **Platforms**: iOS, Android (main)
**Symptom**: Tapping Trade on a mainstream coin such as BTC opened Swap with 专业 selected, instead of 兑换 & 跨链.
**Root Cause**: The mobile market footer sent every non-stock token through `prepareSwapProEntry`, which sets the swap type to Limit.
**Fix**: Mainstream coins call `prepareTopCoinSwapEntry`, which selects 兑换 & 跨链 and puts the coin on the receive side. Trending tokens still open Pro, and stocks still open the stock tab.
**Catchable by**: Section 4: a shared Trade action must branch on the detail kind; the destination tab is part of the behavior.

## Case: Trending and Robinhood trade opened Swap Pro
**Date**: 2026-09-28 | **Platforms**: iOS, Android (main)
**Symptom**: Tapping Trade on a trending token or a Robinhood token opened Swap with 专业 selected.
**Root Cause**: Those details share the trending kind, and that kind still resolved to the Pro destination after mainstream coins were moved to ordinary Swap.
**Fix**: Every non-stock market detail, including trending and Robinhood, opens 兑换 & 跨链. Stocks still open the stock tab.
**Catchable by**: Section 4: a shared Trade action must cover every detail kind, including categories that reuse the trending layout.

## Case: Swap candlestick opened the in-swap chart
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main); desktop, web, and extension share the header
**Symptom**: The swap header candlestick opened an in-swap K-line dialog for 兑换, or the Pro market modal for 股票, instead of the Market detail for the receive token or the stock. Cross-chain 兑换 hid the button.
**Root Cause**: The button was wired to SwapKLine and SwapProMarketDetail, and BRIDGE was excluded from the button visibility check.
**Fix**: 兑换 and 兑换 & 跨链 open the Market detail of the to token, resolving a mainstream coin when the asset matches. 股票 opens the Market stock detail for the selected stock, including the wrapped token when its address is known. 专业 still opens the Pro market detail.
**Catchable by**: Section 4: a header action that leaves the current screen must target the page the user came from, and a visible-tab alias such as BRIDGE must keep the same action.

## Case: Market trade opened Swap with both tokens empty
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: Tapping Trade on a token detail opened 兑换 with both 从 and 到 showing 选择代币.
**Root Cause**: The detail page wrote the pair into the Swap store, then the Swap tab's focus sync cleared that pair before paint. With no connected wallet, the sync also did not install a default pair.
**Fix**: Remember the pair on the market jump atom and write it again after the focus sync, once swap networks exist. If there is no payment token, use the network's default pay token.
**Catchable by**: Section 4: a handoff written before navigation must still be present after the destination screen's focus sync.

## Case: Stock trade kept the previous stock
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: Tapping Trade on an NVIDIA stock token opened the stock swap page still showing AAPL.
**Root Cause**: The stock form keeps the last stock in local state and prefers the last execution pair over the newly selected stock atom. That local AAPL was published again after the trade handoff.
**Fix**: When the selected stock atom changes, the form follows that stock instead of the previous local stock or execution pair.
**Catchable by**: Section 4: a screen that keeps its own copy of a selection must follow the shared selection when another page writes it.

## Case: Stock swap header flashed the issuer icon
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: After Trade opened the stock swap page, the header first showed the stock-token issuer icon, then switched to the company icon.
**Root Cause**: The mobile stock header used the wrapped-token logo until `fetchMarketStockDetail` returned the listing logo.
**Fix**: The large avatar uses only the listing logo for the current stock. Until that request settles, the avatar stays a skeleton.
**Catchable by**: Section 4: a fallback image must be the same kind of asset; an issuer logo is not a stand-in for the company logo while the listing is still loading.

## Case: Stock candlestick opened the detail with the issuer icon
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main); desktop, web, and extension share the header
**Symptom**: The stock swap candlestick opened Market detail showing the wrapped-token symbol and issuer icon before the company listing.
**Root Cause**: The navigation preview copied the wrapped token's symbol and logo, and the detail header used that issuer logo whenever the company logo was still empty. Switching stocks on the swap page also kept the previous listing name.
**Fix**: The preview carries the listing ticker and company name, with no issuer logo. The detail header does not substitute the wrapped-token logo once the listing is known. The swap header ignores a listing response for a different stock.
**Catchable by**: Section 4: a navigation preview must be the same kind of asset as the destination header; an issuer logo is not the company logo.

## Case: Desktop stock detail flashed the issuer icon
**Date**: 2026-09-29 | **Platforms**: desktop, web
**Symptom**: Opening a stock from the swap candlestick showed the wrapped-token or issuer icon in the desktop stock page header until the listing logo arrived.
**Root Cause**: That header used the wrapped-token logo and issuer logo whenever the company logo was still empty, even after the listing ticker was known.
**Fix**: Once a listing ticker or stock id is known, the header uses only the listing logo, symbol, and name.
**Catchable by**: Section 4: a fallback image must be the same kind of asset; an issuer logo is not a stand-in for the company logo.

## Case: Market mobile redesign reached desktop and web
**Date**: 2026-09-29 | **Platforms**: desktop, web, extension
**Symptom**: Shared market and swap code changed the desktop and web stock header, candlestick destination, and narrow-window detail page.
**Root Cause**: The mobile detail layout, stock header identity, and swap candlestick lived in modules also bundled for desktop, web, and extension.
**Fix**: Desktop, web, and extension keep the previous detail layout, stock page header, and in-swap chart. The new detail page, listing header, and market-detail candlestick stay on the native app.
**Catchable by**: Section 3: a shared component change has to say which platforms keep the previous behavior.

## Case: Stock variant row hid the token name
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: The stock swap variant row showed the token icon, chevron, and price, with no token name.
**Root Cause**: The name text used `flexShrink` inside a popover trigger that sizes to its content, so the label width collapsed to zero.
**Fix**: The label keeps its text width, and falls back from the detail symbol to the token symbol or name.
**Catchable by**: Section 2: do not put `flexShrink` on text inside a shrink-wrapped trigger; the label width becomes zero.

## Case: Market review left stock trades and headers wrong
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: A new stock could display while the quote stayed on the previous stock, the old share amount became a USDC amount, the stock detail hid the contract risk result, and the trending overview showed the transactions column header.
**Root Cause**: The follow effect compared the new stock with the already updated display token, stock entry kept the previous amount, the stock header returned before the risk row, and the column header treated the first tab as the transactions table.
**Fix**: Commit the followed stock when local state or the execution pair is still the previous one, clear amounts when the stock changes, show the risk result on the stock header, request variants with the market stock id, and match column headers by tab name.
**Catchable by**: Section 4: a displayed token and the execution pair are different identities; a tab header belongs to that tab's content, not to whichever tab is first.

## Case: Market trade kept the previous sell side and pay amount
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: After selling a stock, the next Market Trade tap still opened Sell. Opening a coin whose receive token stayed the same kept an amount entered for a different pay token.
**Root Cause**: The stock page's local sell/buy state overrides the buy pair written by Market. Amounts were cleared only when the receive token changed.
**Fix**: A market stock entry forces Buy and rewrites the execution pair. Amounts clear when either the receive token or the pay token changes.
**Catchable by**: Section 4: a new trade entry must reset the side and amount that belonged to the previous pair.

## Case: Market detail tests still imported the old module graph
**Date**: 2026-09-29 | **Platforms**: CI unit tests
**Symptom**: Market information tabs failed to load in Jest, and the native chart settings test called a missing callback.
**Root Cause**: The tabs test did not mock the stock detail context that now loads the background API. The chart test still treated the toolbar wrapper as the settings button.
**Fix**: Mock the stock detail context and overview panels. Read the settings callback from the button inside the toolbar wrapper.
**Catchable by**: Section 6: a new import in a rendered component needs a mock, and a wrapped control needs the assertion to follow the element that owns the callback.

## Case: Stock variant kept the previous listing after a failed detail lookup
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: Choosing another stock issuer or chain could still open the previous stock's market page.
**Root Cause**: A failed or empty token-detail response left the previous token's stock metadata on the newly selected variant.
**Fix**: Carry the current stock metadata only when the selected variant is the same token. A different variant starts without it and uses the detail response when one arrives.
**Catchable by**: Section 4: a failed lookup must not keep the previous entity's identity on the new selection.

## Case: Trending market detail hid the position list
**Date**: 2026-09-29 | **Platforms**: iOS, Android (main)
**Symptom**: A trending token detail no longer had a My position tab. The footer showed only that token's value and unrealized PnL.
**Root Cause**: The redesigned trending tabs omitted the portfolio tab and treated the footer summary as its replacement.
**Fix**: Trending tokens keep the portfolio tab next to the footer summary. The tab still lists every position row.
**Catchable by**: Section 4: a summary of one item does not replace the list that item came from.

## Case: A second Market trade was dropped during Swap handoff
**Date**: 2026-10-01 | **Platforms**: iOS, Android, desktop, web, extension (main)
**Symptom**: Tapping Trade on another token while Swap was still applying the previous Market jump left Swap on the first token.
**Root Cause**: The in-flight handoff ignored a newer jump because it was already applying, then cleared the pending intent unconditionally.
**Fix**: Clear the pending intent only when it is still the one this handoff captured. If a newer intent replaced it, apply that intent after the current handoff finishes.
**Catchable by**: Section 5: an async handoff that drops work while a guard is set must not erase a newer request that arrived during the await.

## Case: Market jump intent module missing a native module id
**Date**: 2026-10-01 | **Platforms**: iOS, Android (native union build)
**Symptom**: `release-app-bundles` failed on iOS and Android Build Bundle for `swapMarketJumpIntent.ts`.
**Root Cause**: The new Swap hook module entered the native graph without a row in `module-id-registry.json`.
**Fix**: Register `packages/kit/src/views/Swap/hooks/swapMarketJumpIntent.ts` as module id `21801`.
**Catchable by**: Section 4: a new file that the native bundle imports must be added to `apps/mobile/bundle-registry/module-id-registry.json` before the release bundle runs.


## Case: Removed-account activeAccount clear only worked in E2E/dev perf mode

**Date**: 2026-08-20 | **Platforms**: mobile, desktop, web, extension (production builds)
**Symptom**: On this branch, deleting the selected account in a non-auto-select scene (addressInput/primePayment) cleared `selectedAccount` but production builds kept the deleted account's full `activeAccount` (address included) until manual re-selection; E2E and dev builds cleared it correctly.
**Root Cause**: The guard bypass in `reloadActiveAccountInfo` branched on `transitionMeta?.reason === 'removeAccountSelectionClear'`, but that reason travels through the perfDebug WeakMap attribution channel, which is only populated when `isAccountSelectorPerfDebugEnabled()` (isE2E or dev+logger) — empty in production, so `shouldKeepNetworkOnlySelection` kept the stale active account. This violated the perfDebug contract "Diagnostics only — never branch on these entries", and E2E could not catch it because `isE2E` keeps perf attribution permanently on.
**Fix**: Added a formal `forceIncompleteSelectionReload` payload flag to `reloadActiveAccountInfo`, removed the perf-reason inference, and made the `autoSelectNextAccount` clear branch call the reload directly with the flag after a committed clear; added a regression test asserting perf metadata alone cannot bypass the guard.
**Catchable by**: NEW — control flow must never depend on diagnostics-only channels (perf WeakMaps, trace metadata); test-mode-only wiring needs a perf-off regression path

## Case: Extension OS notifications used a transparent icon
**Date**: 2026-09-20 | **Platforms**: Extension
**Symptom**: Chrome extension system pushes carried no OneKey branding, only the browser's own attribution. Marketing notifications looked unattributed.
**Root Cause**: `chrome.notifications.create` used `BLANK_ICON_BASE64` (1x1 transparent PNG) when `extras.image` was missing or the remote URL failed, so the notification's content icon was invisible. On macOS the app icon is always Chrome's, so `iconUrl` is the only place OneKey can appear.
**Fix**: Resolve `iconUrl` with the packaged `icon-128.png` via `chrome.runtime.getURL` when the payload has no usable icon, including the create-failure retry path.
**Catchable by**: Section 3: identified which platforms consume modified code; NEW — extension OS notifications must not use a transparent placeholder for `iconUrl`


## Case: Web native chart shifted when toggling its drawing toolbar (OK-64893)
**Date**: 2026-10-17 | **Platforms**: Web (single JS runtime)
**Symptom**: Collapsing the drawing toolbar left unused space and briefly stretched the canvas; existing candles moved when the toolbar changed width. At the pan boundary, expanding the toolbar still moved the edge candle. Fractional layouts could also alternate measured widths.
**Root Cause**: ResizeObserver deferred drawing until another animation frame, while percentage right padding, auto scaling, and pan limits used the changing visible width. Measurement mixed integer clientWidth with fractional bounding rectangles. The toggle was anchored to the full chart instead of the main price pane.
**Fix**: Collapse to zero width without animation, redraw resized canvases before paint, anchor padding/scales/pan limits to the combined chart and toolbar width, consistently use bounding rectangles for width measurements, and position the toggle above indicator panes.
**Catchable by**: Compare candle screen coordinates and sizes before and after repeated sidebar toggles at normal and extreme pan offsets, with fractional widths, zoom, and multiple indicator panes; verify bitmap dimensions before paint.

## Case: Native SOL Pro chart showed a flat OBV
**Date**: 2026-10-19 | **Platforms**: iOS, Android, extension (main runtime); desktop, web (single runtime), TradingViewNative charts
**Symptom**: The native SOL Pro chart showed a flat OBV curve while prices changed (OK-64825).
**Root Cause**: Native SOL was missing from the Hyperliquid whitelist, so the chart selected the Market price-sample feed without traded volume. OBV had no volume to accumulate.
**Fix**: Map native Solana to Hyperliquid `SOL` OHLCV candles and realtime updates for Market, Swap, and Wallet. Keep wrapped SOL and other SPL tokens outside that native-token mapping. Add regression coverage for all three branches, SPL exclusion, and Market source resolution before and after transport metadata loads.
**Catchable by**: Section 4: Data flow end-to-end — volume-based indicators need a feed with traded volume. Test native-token source selection and same-network contract-token exclusion whenever a shared chart whitelist changes.

## Case: iOS Home header jumped or disappeared during cold-start overlay handoff
**Date**: 2026-10-19 | **Platforms**: iOS (main UI runtime and its UIKit pager views)
**Symptom**: During cold start, the Home header and list briefly jumped upward by 162 points. Reserving the height alone still left the fixed search/account header blank for two frames during the outer-to-local overlay handoff.
**Root Cause**: Local overlay mode became active before the first `onLayout` and native slot installation, so the effective overlay height temporarily became zero. Separately, the old outer header could unmount before the local overlay was installed on the next main-queue turn. This was a UI/native mounting-order issue, independent of background runtime readiness or shared JS state.
**Fix**: Pass the known `topOverlayHeightHint` from `HomePageView` and use it until the wrapper measures the overlay. The pager SDK reserves the committed local height and installs ready overlay slots synchronously during `didMount` only for smooth Hard mode with nonempty pages, positive local height, complete slots, and no drag, page transition, or recycling; other states retain the deferred fallback.
**Catchable by**: Section 5: verify geometry and view ownership across async layout and mounting boundaries. NativeLogger height/phase traces and frame-by-frame light/dark cold starts must show a stable nonzero overlay height and an uninterrupted fixed header. A native regression must assert overlay attachment before `didMount` returns; final settled screenshots alone miss the gap.

## Case: Perps detail chart toolbar became a white strip in dark mode
**Date**: 2026-10-19 | **Platforms**: iOS (main)
**Symptom**: The native chart's interval and settings toolbar appeared as a blank white strip in dark mode, while the candles and the rest of the Perps detail page were dark.
**Root Cause**: The iOS collapsible tabs header defaults to a white background. The native chart toolbar is transparent, so its dark-theme white text and icons were drawn over that white header.
**Fix**: Set this page's collapsible header background to the current `bgApp` theme color and update it when the theme changes.
**Catchable by**: Section 8: open Perps detail with the native chart in dark and light themes, verify the interval/settings toolbar is visible and usable, and recheck after switching themes and reopening the page.

## Case: Swap keyboard percentage shortcuts disappeared after remount (OK-64938)
**Date**: 2026-10-20 | **Platforms**: iOS (main UI runtime and native input accessory views)
**Symptom**: The percentage shortcuts above the keyboard disappeared after leaving and reopening Swap.
**Root Cause**: Fabric recycling cleared the native input's accessory ID while retaining the previous React props. Reusing the same prop value after remount skipped the native setter, leaving the input unbound to the accessory view.
**Fix**: Derive an accessory ID from `useId` in the mounted input-pair owner and pass the same ID to both inputs and the accessory view. Keep it stable during that mount and distinct after remount.
**Catchable by**: Section 8: focus both amount inputs, use percentage shortcuts, then leave and reopen Swap with the keyboard hidden and shown; verify the shortcuts still render and update the intended amount.

## Case: Swap stock-position hover corners were clipped (OK-64536)
**Date**: 2026-10-20 | **Platforms**: Desktop and web (single-runtime stock panel; associated iOS path checked)
**Symptom**: The stock-position row's rounded hover background was cut off at the sides.
**Root Cause**: The table extended into the card gutter, but the animated reveal's overflow clip remained inside that gutter and cut through the row corners.
**Fix**: Expand the reveal boundary to include the table gutters while keeping the title and token columns aligned. Offset the parent gap on the outer wrapper and include the visible gap in the measured content, preserving zero-height collapse and empty-state spacing.
**Catchable by**: Section 8: inspect the actual hover background and clipping geometry with a position, click the row, and compare the surrounding spacing with no positions; component existence alone does not verify the corners.

## Case: Swap modal action labels wrapped despite available width (OK-64452)
**Date**: 2026-10-20 | **Platforms**: Desktop and web (single-runtime modal action layout; associated iOS path checked)
**Symptom**: Long action labels wrapped because the action button was constrained to the width of the smaller savings badge.
**Root Cause**: The badge measurement supplied both the action's width and minimum width, preventing the label from determining its natural width.
**Fix**: Use the measured badge width only as a minimum and let the action content determine its width. Preserve loading, disabled, and changing-badge states.
**Catchable by**: Section 8: compare long labels against shorter badges and changing badge values, including loading and disabled actions; verify text width and alignment in the real modal.

## Case: Swap account-discovery cache invalidated on network presentation changes
**Date**: 2026-10-20 | **Platforms**: Desktop and web (single runtime); native and extension consumers (main UI runtime)
**Symptom**: Cached token rows could return to a whole-list skeleton when network order or selected-chain derive metadata changed; account-only cached rows could also lack network badges.
**Root Cause**: The wallet-wide discovery key depended on presentation order and selected-chain derive resolution. The account-only fallback also omitted network-logo metadata already available in the network list.
**Fix**: Normalize network-set keys, invalidate discovery on the actual global derive-change generation, and fill missing network logos in the account-only fallback. Existing hook tests cover reorder stability and explicit derive invalidation. These retained changes do not eliminate individual-image placeholder flicker or establish that all token-selector image issues are resolved.
**Catchable by**: Section 5: distinguish cache identity changes from presentation changes; verify populated-list continuity, account switches, explicit invalidation, and late responses separately from individual-image loading.


## Case: Market chart gesture ownership and independent Simple layout (OK-64931, OK-65115, OK-64930)
**Date**: 2026-10-21 | **Platforms**: iOS, mobile layouts
**Symptom**: Chart touches blocked iOS swipe-back, Pro indicators expanded the Simple chart, and the Simple toggle overlapped the TradingView toolbar.
**Root Cause**: Chart and page recognizers owned the navigation edge, Simple reused Pro pane height, and an absolute toggle overlay competed with toolbar controls.
**Fix**: Reserve the logical start edge consistently in header, native chart, price-axis and WebView gestures; preserve a 280pt plot plus 48pt controls; use the toolbar's existing right-control slot. Verify the installed native-stack implementation before interpreting start/end response bounds.
**Catchable by**: Section 4: Update every consumer of shared contracts; Section 7: Verify real navigation and independent chart modes on iOS, including RTL.

## Case: Stock status and trading-hours panel disagreed on holidays
**Date**: 2026-10-21 | **Platforms**: iOS, Android, web, desktop
**Symptom**: Non-Ondo stocks hid valid market status; after enabling all issuers, a holiday's 24/7 badge could open a panel highlighting regular trading.
**Root Cause**: Issuer guards suppressed valid stock signals, while the panel's session resolver received no backend market status and fell back to clock-only session math.
**Fix**: Remove issuer filtering and feed the panel the existing cached US market-status hook, retaining clock fallback when unavailable. Cover status updates and weekday closures for Ondo, xStocks and bstock.
**Catchable by**: Section 4: Trace data from API through every display consumer; Section 7: Compare badge and panel states for holidays and issuer variants.

## Case: Web Market bootstrap seed stopped matching default Trending order
**Date**: 2026-10-21 | **Platforms**: web
**Symptom**: Market cold-start CI reported missing business/list readiness despite injecting a token seed.
**Root Cause**: Trending switched to API default sorting, but seed acquisition and both runtime matching checks still required explicit volume-descending sorting.
**Fix**: Align the build seed query, synchronous first-frame initialization and light API seed matching with the default order; keep explicitly sorted queries isolated. Verify regression tests and the production cold-start budget.
**Catchable by**: Section 4: Update every producer and consumer when query identity changes; Section 7: Verify first-frame rendering with unavailable network requests.

## Case: Market modal root unnecessarily reserved the swipe-back edge
**Date**: 2026-10-21 | **Platforms**: iOS (main UI runtime)
**Symptom**: Chart and header gestures ignored the first 32pt when Swap Pro opened Market detail as a modal root, which had no horizontal back gesture.
**Root Cause**: Edge reservation checked platform and fullscreen state without checking history in the current stack; parent modal dismissal can make `canGoBack()` true even at the inner stack root.
**Fix**: Subscribe to the current stack index and reserve the edge only when it has a previous screen, while retaining the fullscreen exemption.
**Catchable by**: Section 8: compare a modal root with a pushed detail, including a parent that can go back; verify edge interactions, swipe-back and fullscreen separately.

## Case: Dust Sweep default network disagreed with displayed order (OK-65143)
**Date**: 2026-10-21 | **Platforms**: Shared Dust Sweep UI
**Symptom**: Dust Sweep opened on a network below the first displayed network, and a provisional cached choice could remain after fresh data changed the order.
**Root Cause**: The list used total balances for ordering, while automatic selection separately ranked balances below the current dust threshold. A cached automatic choice could also become sticky.
**Fix**: Derive the default from the first displayed network and let provisional defaults follow fresh ordering. Preserve explicit route choices, manual selection, and the executing snapshot.
**Catchable by**: Section 4: use the displayed order as the default-selection source; Section 5: distinguish provisional defaults from user-owned state; Section 8: verify entry, re-entry, cache-to-fresh refresh, and threshold changes.

## Case: Dust Sweep approval handling diverged from ordinary Swap (OK-65087)
**Date**: 2026-10-21 | **Platforms**: Shared EVM/Tron execution and gas adapter; Desktop pre-sign runtime checks
**Symptom**: Valid EVM/Tron quotes without approval metadata stopped with an unknown error before estimation. Review also found that the shared gas adapter dropped the legacy MegaFuel eligibility marker.
**Root Cause**: Dust Sweep treated absent approval instructions as malformed instead of following ordinary Swap's estimation path. The gas adapter preserved newer payer fields but omitted `megafuelEligible`.
**Fix**: Continue quotes with absent approval instructions through actual estimation and prechecks, retain rejection of explicitly malformed instructions, and preserve the legacy sponsorship marker in the shared gas result.
**Catchable by**: Section 4: compare approval and sponsorship contracts across consumers; Section 6: cover absent, valid, malformed and contradictory approval fields plus marker-only sponsorship responses; Section 8: verify real quote/build and prechecks with an explicit stop before signing. These checks do not establish broadcast success or native runtime acceptance.

## Case: Dust Sweep notification suppression waited for post-broadcast work (OK-65087)
**Date**: 2026-10-21 | **Platforms**: Shared Dust Sweep execution
**Symptom**: A same-chain transfer notification could arrive while decoding or history persistence was still running after a successful swap broadcast.
**Root Cause**: Notification suppression started after the shared sender returned, although its broadcast callback already provided the transaction ID before awaited post-processing.
**Fix**: Request suppression from the swap broadcast callback without waiting for the notification service. Use the same path for a recovered hash only after its broadcast is confirmed; keep approval hashes separate.
**Catchable by**: Section 6: defer or reject post-broadcast processing and leave notification suppression pending; assert suppression starts before sender completion, settlement still completes, and recovery does not suppress unconfirmed or approval hashes.

## Case: Dust Sweep rounded tiny nonzero receipts to zero
**Date**: 2026-10-21 | **Platforms**: Shared Dust Sweep preview and result UI
**Symptom**: A completed conversion could show `+0 BNB` while its fiat value was below the minimum display unit.
**Root Cause**: Both receive displays rounded raw decimal strings to six decimal places. The state and receipt retained their precision, but tiny positive amounts disappeared at the presentation boundary.
**Fix**: Pass raw amounts to the shared balance formatter used by Earn client amounts. Reuse its leading-zero subscript rendering for both preview and result while preserving zero and unavailable states.
**Catchable by**: Section 6: render a tiny positive receipt and selection estimate through the real formatter, assert the subscript and significant digits, and retain normal, zero and unavailable cases.

## Case: Dust Sweep custom slippage did not enforce the requested preset floor
**Date**: 2026-10-21 | **Platforms**: Shared Dust Sweep settings and controller
**Symptom**: Although the default and smallest preset were 5%, custom input and the raw controller setter could still select lower values.
**Root Cause**: Validation shared ordinary Swap's positive-value boundary rather than enforcing the newly required Dust Sweep minimum.
**Fix**: Define a Dust Sweep-only 5–50% range, disable confirmation outside it, and reject invalid values at the state setter so snapshots retain the same valid slippage shown in the UI.
**Catchable by**: Section 6: exercise values immediately below and at both bounds, direct setter calls, and the slippage captured by the submission snapshot.

## Case: Dust Sweep loading used status text and an unknown-token fallback
**Date**: 2026-10-21 | **Platforms**: Shared Dust Sweep summary UI
**Symptom**: Initial loading displayed a generic coin fallback and a disabled action labeled as syncing instead of a loading button.
**Root Cause**: The unknown receive token was mounted before its data existed. Asset refresh only changed the action label, and the button never received its loading prop.
**Fix**: Show a token skeleton while assets are loading and the token identity is unknown. Use a spinner-only button for initial loading and cached-asset refresh, retain a known cached token, and preserve error retry and completed actions.
**Catchable by**: Section 6: cover cold load, cache refresh, transition to ready, refresh failure and completed-state background refresh; Section 8: inspect actual spinner and skeleton rendering.

## Case: Dust Sweep selected network remained clipped in the horizontal strip
**Date**: 2026-10-21 | **Platforms**: Horizontal Dust Sweep network selector
**Symptom**: Selecting a partially visible network at the end of the strip left its chip cut off by the viewport.
**Root Cause**: The plain horizontal ScrollView had no selected-item layout registration or scroll behavior.
**Fix**: Reuse Swap's ScrollableFilterBar, pass the selected network ID, and register each chip's layout under that same ID. Preserve the existing chip appearance, execution lock and compact network menu.
**Catchable by**: Section 8: click clipped chips near both edges, verify complete visibility after scrolling, and repeat after viewport resizing; confirm execution cannot change the network.

## Case: Home startup included on-demand NFC dialog animations
**Date**: 2026-10-21 | **Platforms**: Native main UI JS runtime
**Symptom**: The Native startup size gate failed although the module-count budget passed. The CI report exceeded 14 MiB by 477 bytes; local absolute source paths made the same graph larger.
**Root Cause**: Home backup and import hooks synchronously reached two OneKey Lite animation JSON files used only inside NFC dialogs. Keeping require calls inside callbacks did not remove these assets from Metro's synchronous dependency graph.
**Fix**: Load a display-only animation component through the existing LazyLoad boundary. Keep dialog dimensions reserved outside that boundary and retain all NFC event, permission, confirmation and connection callbacks unchanged.
**Catchable by**: Section 6: check Android immediate connection and transfer events, iOS confirmation, both animation sources and dimensions; Section 8: rebuild the Union graph, prove the JSON assets moved out of main startup, and run both runtime budgets plus architecture and stable module-ID checks without relaxing limits.

## Case: Dust Sweep balance formatting invalidated its cache on every render
**Date**: 2026-10-21 | **Platforms**: Shared Dust Sweep preview and result UI
**Symptom**: Unrelated summary renders recomputed balance formatting even when the amount and token symbol were unchanged.
**Root Cause**: Inline formatter options changed object identity on every parent render. The shared numeric component uses that identity as a formatting memo dependency, while its locale is read globally rather than listed in the memo dependencies.
**Fix**: Memoize each options object by token symbol and key the numeric component by the current locale so language changes rebuild the cached numeric output. Keep the shared formatter and amount calculations unchanged.
**Catchable by**: Section 6: trace the shared formatter's memo dependencies and rerender both receipt and estimate with changed token symbols and locale-specific decimal/group separators while the raw amount stays fixed.

## Case: Hardware rebate empty state had no copy link (OK-64959)
**Date**: 2026-10-21 | **Platforms**: desktop, web, extension, iOS, Android
**Symptom**: After filtering hardware sales by date, the empty state asked users to share an invite code but showed no copy button.
**Root Cause**: HardwareSales empty UI rendered title and description only. Swap and Perps already copy a subject-specific link; hardware's share URL is the summary invite URL plus `/shop`.
**Fix**: Show a copy-link button on the empty list and copy that shop invite URL once summary info is ready. Keep the button disabled when the URL is missing.
**Catchable by**: Section 4: shared empty-state copy must include the action it describes; Section 6: cover loading and missing-URL states.

## Case: Hardware empty-state modules missing native module IDs (OK-64959)
**Date**: 2026-10-21 | **Platforms**: iOS, Android (native union and production bundles)
**Symptom**: Strict native bundling throws because HardwareEmptyData.tsx and useHardwareShopInviteUrl.ts are not in the module ID registry.
**Root Cause**: The new production files are imported by the hardware sales page, so they enter the native graph, but no stable IDs were committed.
**Fix**: Register both files in apps/mobile/bundle-registry/module-id-registry.json and pass a strict iOS union build.
**Catchable by**: Section 4: a new file that the native bundle imports must be added to module-id-registry.json before the release bundle runs.

## Case: Invite consent write could land on the account that became active
**Date**: 2026-10-21 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: Toggling invite nickname/avatar consent could update a different OneKey ID if the account changed before the request left the background runtime.
**Root Cause**: `updateInviteProfilePublic` remembered the user id, then sent a PUT with no pinned token. The request interceptor attached whoever was current. The local atom guard ran only after the server accepted the write.
**Fix**: The switch passes the user id visible at tap time. The service captures that account's auth snapshot, sends `X-Onekey-Request-Token`, and refuses success if the session changed before or after the PUT.
**Catchable by**: Section 5: race conditions in async operations; NEW — an account-scoped write must pin the token captured for the initiating user, not only guard the local state write

## Case: A non-user-info payload cleared invite consent
**Date**: 2026-10-21 | **Platforms**: Desktop, Mobile, Web, Extension
**Symptom**: The invite profile switch could show off after a legacy login or a profile-only fallback even though the server still had consent on.
**Root Cause**: `updatePrimeAtomByServerUserInfo` treated a missing `inviteProfilePublic` as off for every caller. Legacy `/prime/v1/user/login` and a complete `/account/profile` fallback omit the field.
**Fix**: Only a successful `GET /prime/v1/user/info` normalizes an omitted field to false, and that value is applied after the profile merge. Other payloads keep the same user's value unless they include a real boolean.
**Catchable by**: Section 4: shared writer checked for every caller; NEW — an omitted optional field is authoritative only for the endpoint that owns it

## Case: Bulk revoke Cancel mid-run restarted the loop and blanked the app
**Date**: 2026-10-23 | **Platforms**: Desktop, Mobile, Web, Extension (reproduced on Desktop)
**Symptom**: After closing the hardware capsule on one tx and pressing the footer Cancel while the bulk approval revoke was still running, the whole app went to a blank ErrorBoundary page reading `Cannot read properties of undefined (reading 'uuid')`, and the device received two sign requests within the same second.
**Root Cause**: `handleOnCancel` picked retry vs. abort from `failedTxCount` / `skippedTxCount` instead of the run state, so a mid-run Cancel replaced `unsignedTxs` and started a second `usePromiseResult` loop next to the live one. The old loop later wrote `currentProcessIndex` past the end of the shorter list, and the Pause/Resume state updater dereferenced `unsignedTxs[currentProcessIndex].uuid` during render. Separately, every `await waitUntilInProgress()` was preceded, not followed, by the abort check, so Cancel while paused right before the sign call still signed one more tx after the page had closed.
**Fix**: Retry is only offered from `Finished`; Cancel always aborts and pops. Retry resets the progress index and the progress ref. `waitUntilInProgress` resolves `false` on abort and every call site breaks on it. The index reads are null-guarded and the signed-tx read is hoisted out of the updater. jsdom tests cover cancel mid-run, cancel while paused (after and before the sign call) and retry after finish.
**Catchable by**: Section 5: race conditions in async operations; NEW — a button that can both abort and restart must branch on the run state, not on derived counts; NEW — an abort flag must be re-checked after every await that can park the loop (pause / poll), not only before it; NEW — a state updater runs during render, so it must not dereference an index owned by an async loop

## Case: Perks empty state read a missing bind status
**Date**: 2026-10-22 | **Platforms**: Desktop, mobile, web, extension
**Symptom**: The Perks empty state could throw while the wallet id and the bind-status result were both still missing.
**Root Cause**: `result?.walletId === walletId` is true when both sides are undefined, and the true branch then read `result.status`.
**Fix**: Require `result` itself before comparing wallet ids.
**Catchable by**: Section 7: type check. A comparison of two optional ids does not prove the object exists.

## Case: Perks Enter Code hidden when wallet lookup fails
**Date**: 2026-10-23 | **Platforms**: iOS, Android, extension main, desktop, web
**Symptom**: When the wallet or first account could not be read yet, the Perks empty state treated the wallet as not applicable and hid Enter Code, with no refresh.
**Root Cause**: Wallet lookup returned null for both ineligible wallets and transient getWallet/getAccount failures. Bind display status mapped every null to unsupported.
**Fix**: Return unavailable for a failed or unfinished lookup and unsupported only for wallets that can never take a code. Display status stays unknown when the lookup is unavailable.
**Catchable by**: Section 4: distinguish not loaded from ineligible; Section 6: lookup failure stays unknown, and an ineligible wallet stays unsupported.

## Case: Priced Earn token dropped when a sibling has no USD
**Date**: 2026-10-23 | **Platforms**: desktop, web, extension, iOS, Android
**Symptom**: A server-priced WETH reward counted as $0 in Perks totals when another reward in the same group had no usdValue.
**Root Cause**: getEarnValue required every item to have usdValue. One gap switched the whole group to title parsing, which only counts stablecoins.
**Fix**: Price each item with server USD first, then a stablecoin amount or title. Return a dollar amount only when every item has one; otherwise keep the token text and sum the known dollars.
**Catchable by**: Section 6: priced WETH plus unpriced ARB keeps the WETH dollars in usdPart.

## Case: Android hardware send built from already-spent UTXOs after a previous send (OK-63999)
**Date**: 2026-10-26 | **Platforms**: Android (native `bg` runtime); BTC-family vaults on all platforms for the broadcast-time cache clear
**Symptom**: After sending BTC/LTC/BCH/DOGE on Android, the next max-amount send on the same account showed 2.7 in the app but 2.8 (total 2.9) on the hardware wallet, and the broadcast failed with server error 40001. iOS and desktop were fine.
**Root Cause**: On the Android background runtime `process.nextTick` came from the npm `process` polyfill, whose cached `setTimeout` is the React Native TimerManager timer that never fires on the never-resumed background ReactHost. `next-tick` (used by memoizee's promise/max-age extensions) captured that dead function by reference while `@onekeyhq/shared/src/polyfills` loaded the request stack, before `background.ts` replaced `process.nextTick`. Every `memoizee({ promise: true, maxAge })` cache in kit-bg therefore never expired, including the BTC vault UTXO list (30s) and `VaultFactory.getVault` (15 min), so the next send reused spent inputs.
**Fix**: Install a working `process.nextTick` (setImmediate/queueMicrotask) right after the `process` shim in `polyfillsPlatform.js`, gated to Android background, with a bootstrap-order contract test; clear the BTC vault UTXO caches in `finally` after both `broadcastTransaction` and `broadcastTransactionFromCustomRpc`.
**Catchable by**: Section 5: No stale closures capturing outdated state (module-load capture of `process.nextTick` by a dependency); the split-runtime timer availability itself is NEW — not covered

## Case: Native chart crosshair froze under the price action "+" button and its menu
**Date**: 2026-10-27 | **Platforms**: Desktop, Web (native chart web renderer)
**Symptom**: Hovering the "+" button next to the price axis froze the crosshair and the button until the pointer left it. With the limit menu open, the crosshair stayed pinned at the selected price, even while the pointer was on the menu.
**Root Cause**: Elements above the canvas swallow its pointer events: the absolutely positioned button and the anchored Popover's full-screen transparent backdrop. `useChartPriceSelection` also pinned the crosshair while the menu was open.
**Fix**: The button forwards hover moves to the canvas, only with no buttons pressed (a pressed move hits the canvas handler's hide and swallows the click). While the menu is open, a document `pointermove` listener re-dispatches plot hovers on the backdrop to the canvas and runs the chart's mouse-leave handler elsewhere. Removed the pinned crosshair; the visible button is realigned with the price axis on every redraw.
**Catchable by**: NEW — not covered (an overlay or transparent backdrop above a canvas blocks its hover events)

## Case: Native chart "+" price action button lingered over the axes
**Date**: 2026-10-27 | **Platforms**: Desktop, Web (native chart web renderer)
**Symptom**: Moving the pointer from the plot onto the price axis, the time axis or a pane handle hid the crosshair but left the "+" button at its last position.
**Root Cause**: Those overlays are siblings above the canvas. Their pointer-enter handlers hide only the crosshair, and the canvas handler that hides the button stops receiving moves.
**Fix**: The canvas and the button hide the button on pointer leave unless the pointer moves between the two. It reads the native `relatedTarget`, because React's synthetic leave event reports `window` for nodes React does not manage.
**Catchable by**: NEW — not covered (same pattern as the previous case: overlays above a canvas take its pointer events)

## Case: Android Select trigger focused as a text input instead of opening (OK-65708)
**Date**: 2026-10-27 | **Platforms**: Android (native `main` runtime); the fix is scoped to chart `SettingsSelect` triggers
**Symptom**: In the native TradingView chart settings, tapping the Chart, Chart style or Price change colors select on Android put a text caret and selection handle in the trigger instead of opening the options.
**Root Cause**: `SettingsSelect` passes an explicit `disabled={false}`. The default Select trigger renders a read-only `Input`, whose Tamagui `Group` forwards `disabled: false` to the inner TextInput, and `useInputProps` mapped it to `readOnly: false`. The native TextInput prefers a defined `readOnly` over `editable`, so Android's read-only `editable={false}` was overridden. RN Android hit testing only lets touches pass through disabled views, so the enabled EditText took the tap and the trigger never got `onPress`. Selects that omit `disabled` kept `readOnly` undefined and worked.
**Fix**: On Android, `SettingsSelect` passes `disabled` only as `true` or `undefined`, preserving the default trigger's `editable={false}` when enabled. Disabled controls still receive `true`; other platforms keep their original props. Shared `Input` and `TextArea` behavior is unchanged. Verified all three chart selects and ordinary search input on an Android API 36 emulator.
**Catchable by**: Section 8: Manual Verification (tap every Select on Android native); an explicit `false` overriding an omitted-prop default (`readOnly: false` beating `editable={false}`) is NEW — not covered

## Case: Mobile browser top chrome missed gradient pages and copied a button color (OK-65819)
**Date**: 2026-10-28 | **Platforms**: iOS, Android (in-app browser; Android/iPad bottom bar follows the top color)
**Symptom**: On Tinyman the header stayed white, and after scroll it turned the yellow of the "Go to Tinyman v2" button. Android's bottom bar copied that color.
**Root Cause**: The top sample was one point at the viewport center, then an ancestor walk for opaque background-color. The green is a full-width linear-gradient behind the content (not an ancestor, and background-color is transparent). A narrow button at that point won after it stuck.
**Fix**: Sample the top edge at 25/50/75% width, ignore layers narrower than 80% of the viewport, and read a wide linear-gradient at the sample point. body/html and theme-color stay fallbacks. Bottom-edge sampling is unchanged.
**Catchable by**: Section 6: jsdom script tests for gradient, narrow button, and disagreeing points. Device check that WebView elementsFromPoint includes z-index -1 is NEW — not covered.

## Case: Inner scroll cancelled the mobile browser late top-color read (OK-65819)
**Date**: 2026-10-28 | **Platforms**: iOS, Android (in-app browser)
**Symptom**: A page with an auto-scrolling panel could keep the first-frame header color. The 800ms correction never ran.
**Root Cause**: The scroll listener is on window in the capture phase so inner containers update the bottom color. That same handler cancelled the one late top read for every scroll event, including a panel that does not move the viewport.
**Fix**: Cancel the late top read only when the scroll target is the document, documentElement, body, or window.
**Catchable by**: Section 6: lifecycle test dispatches scroll on an inner element and still expects the late top color.

## Case: Opaque body was skipped and a hidden negative-z color painted the header (OK-65819)
**Date**: 2026-10-28 | **Platforms**: iOS, Android (in-app browser)
**Symptom**: With an opaque html background and an opaque body, the header could take the color of a z-index -1 layer the body covers.
**Root Cause**: The top walk skipped body whenever it had no background-image, then accepted the next wide layer. That is right only when the body background has propagated to the canvas, which requires html to paint nothing. Once html paints, the body background is drawn above negative z-index descendants.
**Fix**: Stop at an opaque body when html paints any background. Keep looking through body when html is transparent, when body is transparent, or when body itself is a stacking context.
**Catchable by**: Section 6: top-color tests for opaque html plus opaque body, translucent html, and a transformed body.

## Case: Native Market search and recommendations did not share Top Coins favorites (OK-64236)
**Date**: 2026-10-28 | **Platforms**: Desktop/Web single JS runtime; iOS/Android/extension background services and UI consumers, with separate JS heaps on those targets
**Symptom**: A native coin favorited in Top Coins appeared unfavorited in search or recommendations, allowing another favorite for the same asset.
**Root Cause**: Native results missing the backend asset ID used a chain/address favorite key while Top Coins used an asset key. A stalled metadata candidate could also leave the memoized identity lookup pending and prevent matching later candidates.
**Fix**: Resolve missing native asset IDs using verified network variants, preserve backend identities, bound metadata and candidate requests, and share the result across search, trending, and fallback recommendations. Existing duplicate favorites are not migrated.
**Catchable by**: Section 4: Data flow end-to-end: API → state → UI; Section 5: No race conditions in async operations

## Case: Universal search hid the Market background and reset its scroll position (OK-65811)
**Date**: 2026-10-28 | **Platforms**: Desktop/Web single JS runtime; native Market rendering is unchanged
**Symptom**: Opening universal search blanked the Market page beneath the backdrop and reset its scroll position.
**Root Cause**: The Market freeze guard treated modal coverage as leaving the page. React Freeze suspended to an empty fallback and hid the DOM. Comparing root depth alone also thawed an already inactive Market when another tab opened a modal.
**Fix**: Retain the Market background only while it owns modal coverage, clear that ownership when leaving at the same root depth, and continue freezing genuinely inactive pages. Regression tests cover search coverage, returning from modals, and another tab opening a modal.
**Catchable by**: Section 2: React Check; Section 4: Business Logic & Regression

## Case: Desktop tray popover blank in production builds (OK-65749)
**Date**: 2026-10-28 | **Platforms**: Desktop (macOS menu-bar tray renderer; production builds only)
**Symptom**: On App 6.7.0 the menu-bar tray popover rendered as an empty white panel. 6.6.1 on the same machine worked, and the bug never reproduced in a dev session. Logs showed the tray renderer alive at ~0% CPU with no `did-fail-load`, `render-process-gone`, or Sentry events.
**Root Cause**: The preload hardening in #13770 stopped exposing `$mmkvSync` to the tray window, but the tray shares the main renderer bundle. `dbPerfMonitor` reads `syncStorage.getBoolean()` at module evaluation time behind `platformEnv.isDev ||`, so only production builds reached `ipc()` in `syncStorageInstance.desktop.ts`, which called `globalThis.$mmkvSync(...)` unguarded. The resulting `TypeError` fired before React mounted and left the transparent window showing the white `index.html` body.
**Fix**: The desktop syncStorage adapter looks up the bridge per call and degrades to an empty store when it is absent: reads return `undefined`, `getAllKeys` returns `[]`, writes are no-ops, and a single warning is logged. Unit tests cover the bridged and bridge-less paths; the bridge-less cases failed with the original TypeError before the fix.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers (the #13770 preload change removed a bridge without checking every renderer that loads the shared bundle); Section 1: Error cases handled (an unguarded global bridge call); NEW — a dev-only short-circuit (`isDev ||`) hides a production-only code path, so bridge/global access gated behind it must be verified with a production build or with the flag forced off

## Case: Android crash when popping a screen with a mounted CollapsiblePagerView / ViewPager2
**Date**: 2026-10-29 | **Platforms**: Android (main UI runtime and native `Screen` / `RecyclerView` / `ViewPager2` views)
**Symptom**: Navigating back on Android from a screen containing a `CollapsiblePagerView` (such as DeFi Protocol Detail) crashed with `java.lang.IllegalArgumentException: Tmp detached view should be removed from RecyclerView before it can be recycled` in `RecyclerView$Recycler.recycleViewHolderInternal`.
**Root Cause**: Upgrading `react-native-screens` from `4.26.0` to `4.30.0` regenerated `patches/react-native-screens+4.30.0.patch` from upstream `Screen.kt` and dropped the custom `RecyclerView` removal-transition suppression in `Screen.startRemovalTransition`. Without that suppression, `Screen.startTransitionRecursive` walked into `RecyclerView` (`ViewPager2.mRecyclerView`) and called `startViewTransition(holder.itemView)`, placing the `ViewHolder` root view into `mDisappearingChildren` (`isTmpDetached == true`). When `CollapsiblePagerHost` removed its React page children on unmount (`notifyItemRangeRemoved`) and ran `layoutPagerIfRequested()` on pre-draw, `RecyclerView` laid out against the empty adapter and tried to recycle the `TmpDetached` `ViewHolder`.
**Fix**: Restore `RecyclerView` removal-transition suppression and reference-counted layout/animator restoration in `patches/react-native-screens+4.30.0.patch` (`Screen.kt`) so `startTransitionRecursive` stops at `RecyclerView.childViewHolder` boundaries, suppresses layout, and clears `itemAnimator` during screen removal transitions. Companion `app-modules` fix (`#179`) also disables `DefaultItemAnimator` on `CollapsiblePagerHost`'s internal `ViewPager2` `RecyclerView` and skips unmount-time empty-adapter layout passes.
**Catchable by**: Section 4: Business Logic & Regression — when upgrading a patched third-party dependency (`patch-package`), diff every hunk of the previous `.patch` file against the regenerated patch to verify no custom files or behaviors were silently dropped.


## Case: Desktop home token list header misaligned with NativeList table columns
**Date**: 2026-10-29 | **Platforms**: Desktop, Web (single runtime)
**Symptom**: On the desktop Home token list the "Balance" and "Price" header labels sat about 88px / 114px left of their columns while the rows themselves rendered correctly (OK-65944).
**Root Cause**: #14122 moved Home token rows on every platform to NativeList `dataRow`s (icon slot, three `weight: 1` cells with a fixed 12px gap, trailing swap button, `horizontalPadding: 12`). `TokenListHeader` is a plain `ListItem` rendered through `NativeList.listHeader`; its web branch kept the pre-#14122 four-equal-column layout (`$3` gap, no leading slot, an empty fourth flex column, default `mx="$2"`), so each header cell was narrower and shifted left of the data cells. The native branch already hard-coded the native row geometry, so mobile looked fine.
**Fix**: The header mirrors the row template per engine through `tokenListRowLayout.ts` / `tokenListRowLayout.native.ts` (`getTokenListHeaderLayout`), shares `getTokenRowIconSize` with the row config, reserves the trailing swap footprint from `withSwapAction`, and pins the geometry with `TokenListHeader.test.tsx`.
**Catchable by**: Section 4: Business Logic & Regression — when a list migrates its rows to another rendering engine (NativeList), re-verify every sibling that hand-mirrors row geometry (headers, skeletons, footers) on each platform, not only the rows.

## Case: Native chart previous-close tag drawn half a badge above its price badge
**Date**: 2026-10-30 | **Platforms**: iOS, Android (native Skia chart, main UI runtime)
**Symptom**: On the share 1D simple chart, the `Previous close` tag and the `$213.66` axis badge looked shifted up as a pair: the tag sat entirely above the dashed reference line while the price badge was centered on it.
**Root Cause**: The Skia port in #14075 laid out the two halves of the reference-line label with different vertical anchors. `createPriceAxisLabelPainter` centered the axis badge on its label Y (`y - labelHeight / 2`), but `drawReferenceTitle` placed the tag at `yAtValue(price) - labelHeight`, so its bottom edge touched the line. It also used the raw line position, so the tag did not follow the badge when `getPriceAxisLabels` nudged it away from the last-price badge.
**Fix**: `drawReferenceTitle` takes the computed price-axis labels and centers the tag on `referenceLabelY` (falling back to the clamped line position), matching the axis badge. A unit test pins equal `y` and `height` for the tag and badge, both at rest and when nudged.
**Catchable by**: NEW — when one visual element is drawn as several shapes (tag + axis badge), derive every shape's position from one shared anchor and assert their alignment in a scene test, especially when porting a renderer (web lightweight-charts → native Skia).

## Case: Native chart settings button left fullscreen on mobile
**Date**: 2026-11-02 | **Platforms**: iOS, Android (main UI runtime), mobile web (single runtime)
**Symptom**: With a native chart fullscreen on mobile, the toolbar settings button sat right next to exit fullscreen, so a near miss left fullscreen (OK-65712). On Android and mobile web, pressing settings itself also left fullscreen.
**Root Cause**: `TradingViewNativeContainer` hid only the in-chart settings button with `!isNativeChartFullscreen`. The toolbar placement built in `mobileSettingsControl` had no such check, so it kept rendering in fullscreen. Only iOS can push a modal over its fullscreen page; `pushTradingViewNativeFullscreenModal` returns `false` on Android and web, so those platforms fell through to `onBeforeOpenSettings`, which exited fullscreen before opening settings.
**Fix**: Hide only the button inside the `mobileSettingsControl` wrapper while fullscreen, and remove `onBeforeOpenSettings`. The wrapper stays because a truthy control keeps the chart type and indicator actions out of the toolbar, and `mobileToolbarExtra` stays because it carries the mobile web fullscreen toggle. A `TradingViewNativeContainer` test pins the hidden button and the retained control and extras.
**Catchable by**: NEW — when a control has several placements, apply its visibility rule to every placement, and check what else reads a prop's truthiness before clearing it. A workaround that leaves the current mode (such as exiting fullscreen to open a page) should be checked against the user's flow on each platform.

## Case: Recipient pager selection echoed through native commands and initialPage
**Date**: 2026-11-02 | **Platforms**: iOS, Android (main UI runtime and its per-view native pager instance; no bg state or cross-runtime deserialization)
**Symptom**: On Android, swiping between recipient tabs left the segmented indicator partway between tabs. Removing the echoed page command also exposed an iOS path that reapplied the selected page and detached/rebuilt its scroll observation after each swipe.
**Root Cause**: `onPageSelected` updated `activeTab`, which triggered `setPageWithoutAnimation` during Android settling and prematurely finished the transition. Once selection refs suppressed that command, the render-derived `initialPage` still changed with `activeTab`; iOS reset `_hasAppliedInitialPage` while no page command had been received and reapplied the page during layout. A pager mock checking only imperative calls missed this prop-driven path.
**Fix**: Record native selections to skip echoed commands, and capture `initialPage` once per `RecipientQuickSelect` mount. Keep external tab/index changes on the existing imperative synchronization path. Extend the focus suite to check stable initial props and no echoed commands across repeated iOS/Android selections, external tab changes, visible-tab index changes, and fresh mount initialization.
**Catchable by**: Section 4: Business Logic & Regression — when removing a native synchronization command, trace both imperative commands and changing props through each platform's native implementation; assert mount-only props remain stable and controlled external updates still synchronize.

## Case: Home token rows painted blank balances on first mount while All Networks loaded (OK-66042)
**Date**: 2026-11-02 | **Platforms**: Android, iOS (native `main` UI runtime; NativeList rows; no bg state or cross-runtime copy involved)
**Symptom**: On Android the Home token list showed `--` for balance and value on freshly mounted rows until the All Networks refresh finished, which could take several seconds.
**Root Cause**: `NativeTokenSelectorList` builds its native list snapshot from per-row fiat that `HomeTokenCellMirror` components report through a layout effect. On a row's first mount the snapshot is built in the same render, before the mirror has reported, so the row carries no fiat. The follow-up render that would have filled it was held off by the All Networks load.
**Fix**: When a row's mirror has not reported yet, `NativeTokenSelectorList` reads the row's cells synchronously from the token-list context store (`readHomeCellValue`, same resolution as `useTokenFiat` / `useAggregateSubTokenFiatMap`), so the first snapshot already carries the fiat. A test renders a first-mount row with an empty mirror map and asserts the balance, value, and price columns.
**Catchable by**: Section 4: Data flow end-to-end: API → state → UI — when a list snapshot depends on values reported by child effects, verify the first frame on a slow data path, not only the settled state.

## Case: Home hide-value toggle lagged behind the background round trip (OK-66089)
**Date**: 2026-11-02 | **Platforms**: Android, iOS, extension (split runtimes: `main` UI writes `settingsValuePersistAtom`, `bg` owns it and echoes the accepted value back; desktop/web single runtime unaffected)
**Symptom**: Tapping the eye icon on Home took seconds to mask or unmask balances on Android while All Networks was refreshing.
**Root Cause**: On split runtimes a UI-side atom `set` only proxies the write to bg and the UI repaints when bg's echo returns, so the toggle queued behind every other bg write already in flight. Review of the optimistic replacement found two follow-ups: an echo of an older write could flip the UI back after the user had already toggled again, and a bg rejection (Travel Mode blocks this atom) left the UI showing a value bg never accepted.
**Fix**: `JotaiCrossAtom.setOptimistic` applies the value on the UI runtime first, then forwards it; `settingsValuePersistAtom` uses `deepCompare` so the equal echo is a no-op. `optimisticAtomWrites` tracks pending forwards per atom: while any are in flight, `wrapAtomPro` drops bg echoes that do not carry the newest local value, and a rejected forward restores the last value bg accepted before the error propagates. Tests cover reordered echoes and every mix of resolved and rejected writes.
**Catchable by**: Section 5: No race conditions in async operations — for optimistic UI over a round trip, enumerate reordered echoes and rejected writes, not only the happy path; Section 1: Error cases handled.

## Case: BTC history showed 0 for a transfer between the account's own addresses (OK-66077)
**Date**: 2026-11-02 | **Platforms**: All (bg `VaultBase` history decoding for UTXO chains; the UI renders the decoded value)
**Symptom**: Sending BTC from one of the account's addresses to another of its own fresh receive addresses produced a history row with amount 0.
**Root Cause**: UTXO history rows render the server's `value`, which is the account's net change. When every input and output belongs to the account, the net is 0 even though an amount moved.
**Fix**: `getUtxoHistoryDisplayValue` returns the sum of the owned outputs the server does not explicitly mark as change when the net value is 0 and both legs are the account's own; a change-only spend keeps the net value since it has no recipient. `VaultBase` uses it for `nativeAmount` and the action value. Unit tests cover the self-transfer, a non-zero value, an external leg, change-marked outputs, change-only outputs, and nothing to sum.
**Catchable by**: Section 4: Business Logic & Regression — when displaying a server-aggregated field, test the degenerate input where the aggregation cancels out (self-transfer, round trip).

## Case: Language picker modules missing native module IDs
**Date**: 2026-11-02 | **Platforms**: iOS, Android (native union and production bundles)
**Symptom**: Strict native bundling throws because SelectSearchableList.tsx, filterSelectItems.ts, localeSearch.ts, and translationKeys.ts are not in the module ID registry.
**Root Cause**: The new language-picker files are imported by Select and the locale options, so they enter the native graph, but no stable IDs were committed.
**Fix**: Register the four files in apps/mobile/bundle-registry/module-id-registry.json with the existing module ID allocator.
**Catchable by**: Section 4: a new file that the native bundle imports must be added to module-id-registry.json before the release bundle runs.

## Case: Wide iPad language search used the anchored layout inside a sheet
**Date**: 2026-11-02 | **Platforms**: iPad Settings (native main UI). Phone sheets and triggered wide panels are unchanged.
**Symptom**: On iPad Settings the language picker is a sheet, but the search field autofocused at the small size and the list used a fixed 360-point height, leaving empty sheet space.
**Root Cause**: Search layout followed window width. iPad Settings clamps Tamagui `md`, so Select passes no popover trigger and the native popover stays a sheet even when the window is at least 768 points wide.
**Fix**: Treat the search UI as a sheet unless a popover trigger exists and the window is expanded, matching native anchoring. Include that flag in the open content memo so a web resize does not keep the previous layout.
**Catchable by**: Section 3: a layout mode must follow the presentation the host actually mounts, not only the window width; Section 4: logic moved into a memo must keep the condition that changes while the memo stays mounted.

## Case: Mobile stock sharing used the selected token URL (OK-66105)
**Date**: 2026-11-02 | **Platforms**: iOS/Android main UI runtime and compact Web/Desktop headers; verified on iOS and Desktop
**Symptom**: Sharing a stock detail page produced `/market/token/bsc/<contract>` instead of `/market/stock/AAPL`, including chain parameters and tying the link to one token variant.
**Root Cause**: The native share handler always built a token URL from the network and contract, and the compact header did not pass the listing stock ID to the existing stock-aware ShareButton. Sharing availability also depended on token metadata even when the stock identity was already known.
**Fix**: Build the native stock link from the listing ID with the existing stock URL helper, pass that ID to the compact ShareButton, and allow sharing before token metadata resolves. Preserve ordinary token sharing. Regression tests cover iOS 26, other native headers, and compact Web headers before and after token resolution; real Desktop and iOS clipboard checks confirmed stock URLs.
**Catchable by**: Section 4: Data flow end-to-end: API → state → UI — distinguish a stock listing identity from its selected token variant; Section 6: Verify the actual shared URL before and after asynchronous token metadata resolves, including ordinary-token regression cases.

## Case: Stock detail charts mounted with a temporary Token Price default (OK-66069)
**Date**: 2026-11-02 | **Platforms**: Desktop/Web single JS runtime and iOS/Android main UI runtime; verified on Desktop and iOS; no native resource ownership changes
**Symptom**: On a cold stock detail entry, the page first showed Token Price and then switched to Share Price. On iOS, the price buttons could remain correctly unselected while the Simple chart still loaded token data before redrawing with share data.
**Root Cause**: The shared price-source state temporarily returned token mode while the stock status request was pending and already exposed `isPriceSourceReady`. Desktop price/chart content and mobile Simple/Pro chart owners ignored that readiness flag. Guarding only the mobile price header did not prevent chart children from mounting with the temporary source. On native, this readiness belongs to the main UI runtime while responses arrive asynchronously from the isolated bg runtime.
**Fix**: Wait for price-source readiness before mounting desktop price/chart content or either mobile chart mode, reserve a loading area, and keep mobile token chart price updates inactive during the wait. Preserve the existing resolved market defaults, error fallback, and manual selections. Tests cover open, closed, and failed responses across Simple, native Pro, and WebView Pro paths; delayed real responses on Desktop and iOS confirmed the first mounted chart used Share Price.
**Catchable by**: Section 4: Shared hook/utility modified → checked all consumers; Section 5: Distinguish unresolved asynchronous state from a valid default; Section 6: Assert that dependent charts do not mount before readiness, then mount with the resolved source; Section 8: Verify cold-cache transitions on the real platforms, including both mobile chart modes.

## Case: Referral reward scopes silent on wide native
**Date**: 2026-11-02 | **Platforms**: iOS, Android (main UI runtime; wide layout when `gtMd` is true, including tablets)
**Symptom**: On a wide native device, tapping "Learn more" on the empty referral earnings card and the product-row info icons did nothing. The server-provided reward scope descriptions never appeared.
**Root Cause**: Both entry points render `Tooltip` when `gtMd` is true. Native `Tooltip` returns only `renderTrigger` and never shows `renderContent`, so the descriptions were unreachable on tablets and other wide native layouts. Narrow native already used `Popover`.
**Fix**: Use `Popover` on native at every width for the Learn more hint and for `InfoIcon` (product-row icons and the other info icons that share it). Web and desktop wide layouts still use `Tooltip`. Regression tests cover native and non-native, wide and compact, for both entry points.
**Catchable by**: Section 3: Cross-Platform Impact — a `gtMd` Tooltip branch must be checked against the native Tooltip implementation, which does not display content.

## Case: Language search pulled the translations enum into the web startup graph
**Date**: 2026-11-02 | **Platforms**: Web (single JS runtime, cold startup graph). Desktop, extension, and native bundles do not use this forbidden-module check.
**Symptom**: The Web CI job failed because `packages/shared/src/locale/enum/translations.ts` was in the cold startup graph.
**Root Cause**: Select's search filter imported `localeSearch.ts`, and the web locale barrel re-exported that module plus `isKnownTranslationKey`. `isKnownTranslationKey` calls `Object.values(ETranslations)`, which the web inline-translations transform cannot erase. The error toast container is mounted at startup and was that call's sync importer.
**Fix**: Move text normalization into `normalizeSearchText.ts` and point Select at that file. Stop re-exporting `localeSearch` and `isKnownTranslationKey` from the web locale barrel. The startup toast checks the active catalog instead of the enum. Register `normalizeSearchText.ts` for the native bundle.
**Catchable by**: Section 3: a module imported by startup UI must not import `translations.ts` unless every member access is a static `ETranslations.*` that the web inline transform removes; Section 4: a new shared helper used by Select or the app shell has to be checked against the web startup graph, not only the screen that owns the feature.

## Case: Cancelled biometric backup enrollment could never retry (OK-65971)
**Date**: 2026-11-03 | **Platforms**: iOS, Android (bg owns the cache and mutex; main calls the background proxy from a separate JS runtime; native SecureStore resources are shared)
**Symptom**: Cancelling biometric enrollment during backup or first restore left that record on password-only recovery, even after a later correct-password restore.
**Root Cause**: The cache journals a key reference before authenticated native creation. Cancellation leaves a pending entry without ciphertext; reads ignore it, while the old write path rejected every existing entry. Rotating the service on each retry would also accumulate Android Keystore wrapping aliases because Expo value deletion retains those aliases.
**Fix**: Retry only pending entries after verified backup or manual decryption. Under the existing mutex, reject shared references, remove the old protected value, verify persistence, retain its dedicated authenticated service, and write fresh random recovery-key material. Preserve complete pairings and reset/erasure barriers. Regression tests cover cancellation, cold retries, correct-password boundaries, persistence failures, isolation, concurrency, and bounded service aliases; native device acceptance remains required.
**Catchable by**: Section 4: Business Logic & Regression — distinguish interrupted journals from complete records and trace native resource deletion semantics; Section 5: No race conditions in async operations; Section 6: Cover cancellation, cold retry, persistence failure, and reset ordering.

## Case: Portfolio sync silently stopped after a hardware mnemonic change
**Date**: 2026-11-04 | **Platforms**: iOS, Android, extension (identity state and sync generation belong to bg; main invokes the service across isolated JS heaps); desktop and web use a single JS runtime
**Symptom**: After resetting a hardware wallet and importing a different mnemonic without recreating its App wallet, manual Portfolio sync stopped without an error.
**Root Cause**: The device identity event recorded a target-specific mismatch and invalidated the sync generation before the task could return its mismatch result. The interactive wrapper converted the resulting undefined value to false.
**Fix**: Preserve the target-specific mismatch as DeviceNotSame when the task returns undefined, after honoring explicit user cancellation. Regression tests cover identity changes during unlock, package preparation, and the final identity check; upload remains blocked.
**Catchable by**: Section 5: No race conditions in async operations; Section 6: A bug fix includes regression tests for event-driven cancellation and user-visible errors.

## Case: Perps chart defaults disagreed with the intended native chart mode (OK-66019)
**Date**: 2026-11-04 | **Platforms**: Web/Desktop UI and iOS/Android main UI; no native resource changes
**Symptom**: A fresh or older settings record without a chart mode opened TradingView instead of the native chart. Changing only the initial setting would still leave legacy records and the first toggle inconsistent.
**Root Cause**: The settings atom, chart renderer fallback, mobile chart layout fallback, and missing-value toggle behavior all assumed TradingView as the default.
**Fix**: Default all three owners to native and treat an absent saved mode as native when toggling. Preserve explicit saved choices. Existing PerpCandles tests cover missing settings, explicit overrides, and switching modes.
**Catchable by**: Section 4: Business Logic & Regression — when changing a persisted default, test fresh settings, older records without the field, explicit saved choices, and the first interaction.

## Case: Ordinary orders exposed the position TP/SL order link (OK-66078)
**Date**: 2026-11-04 | **Platforms**: Web/Desktop wide position rows and native main UI where the wide row is rendered
**Symptom**: An ordinary open order for the same coin caused the position TP/SL cell to show an order link even though no partial TP/SL order existed.
**Root Cause**: The row treated every non-position TP/SL order as a partial TP/SL candidate without checking reduce-only status and the recognized TP/SL kind.
**Fix**: Require both reduceOnly and getTpSlKind before setting hasNonPositionTpslOrder. Existing PositionsRow tests distinguish ordinary orders, partial TP/SL orders, and position TP/SL orders.
**Catchable by**: Section 4: Business Logic & Regression — exercise sibling order types sharing the same coin before deriving a feature-specific action from a common order list.

## Case: Reversal trade sharing did not match Hyperliquid (OK-65718)
**Date**: 2026-11-04 | **Platforms**: Shared UI hook on Web/Desktop and iOS/Android main UI; tested with the Web Jest preset, not device acceptance
**Symptom**: Reversal shares showed zero entry price and return. Using only the closed quantity and prorating the fee produced values that differed from Hyperliquid and a net PnL that differed from the trade history row.
**Root Cause**: Entry-price reconstruction did not recognize Long > Short and Short > Long. Splitting the fill into closed and opened legs also introduced a different display convention from Hyperliquid's full-fill trade sharing.
**Fix**: Recognize both reversal directions while retaining the full fill size for entry price and return calculations and deducting the full fill fee. This intentionally follows Hyperliquid's trade-sharing convention, rather than reconstructing the closed position's cost basis. With fill size 5, gross PnL 20, fee 1 and leverage 10, the long-to-short example at price 110 shares net PnL 19, entry price 106 and return 35.85%; the short-to-long example at price 90 shares net PnL 19, entry price 94 and return 40.43%. Ordinary-close tests retain full-fee deductions.
**Catchable by**: Section 4: Business Logic & Regression — verify reference-product formulas and keep trade-history and share amounts consistent before adopting a different accounting convention from review feedback.
**Reference**: Hyperliquid production `config-BUOnMMpI.js` (`l4`, `u4`, `Vse`) and `ShareModal-CdPBXUc8.js`, inspected 2026-11-04 at https://app.hyperliquid.xyz/assets/config-BUOnMMpI.js and https://app.hyperliquid.xyz/assets/ShareModal-CdPBXUc8.js. Synthetic inputs executed against the extracted production row function confirm the values above.

## Case: Mobile stock trade modals showed a redundant K-line button (OK-66221)
**Date**: 2026-11-04 | **Platforms**: iOS and Android (main UI runtime)
**Symptom**: Opening Buy or Sell from Market stock details displayed a K-line button in the Stock trade modal.
**Root Cause**: The shared Swap header hid the button only in Desktop Stock modals, so native Stock modals still showed it.
**Fix**: Extend the existing Stock modal visibility condition to iOS and Android. Regression tests cover hiding the button in native Stock modals and keeping it available in native Swap modals and on the standalone Stock page.
**Catchable by**: Section 3 (Cross-Platform Impact) and Section 6 (Unit Tests). Test shared header actions across platform, modal versus page, and active trade mode.

## Case: Missing Perps account blocked Portfolio sync
**Date**: 2026-11-05 | **Platforms**: iOS, Android, and extension background runtime; desktop and web single runtime. The account lookup runs in the service that builds the Portfolio category payload.
**Symptom**: Manual Portfolio sync never uploaded when the indexed account had no Perps network account. Home treated Perps as unknown instead of zero.
**Root Cause**: `localDb.getAccount` throws `OneKeyLocalError('Account not found')` before `getNetworkAccount` can throw `indexedAccounts not found`. The category fetch only treated the latter message as a confirmed empty Perps balance, so the real missing-account error stayed unknown and blocked upload.
**Fix**: Treat both confirmed local lookup misses as zero Perps equity, and leave other lookup failures unknown. Regression tests cover the uncreated Perps account, the indexed-account miss, and unrelated not-found errors.
**Catchable by**: Section 4: Business Logic & Regression — trace the thrown error from the missing DB record, not only the error the caller expected; Section 6: A bug fix includes a regression test for the confirmed empty case and for nearby errors that must stay unknown.

## Case: Chart settings dialog flashed on Reset (OK-66403)
**Date**: 2026-11-05 | **Platforms**: Shared chart settings dialog (Market / Swap / Perps) on Web/Desktop single runtime and extension/iOS/Android main UI; verified on Web. No native resource changes.
**Symptom**: Pressing Reset in Chart settings made the whole dialog flash: for 2-3 frames every control turned disabled, Confirm showed a spinner and the header close button disappeared.
**Root Cause**: Reset reused Confirm's `commitValue`, which toggles the dialog-wide submitting state. Persisting local defaults resolves within a frame or two, so the state flipped on and straight back off. The first fix kept controls editable during the save, but `commitSettingsValue()` committed the current draft rather than the persisted defaults, so an edit made before the save resolved was marked as saved and then overwritten by the controlled value refresh.
**Fix**: Reset persists through `persistValue` without the submitting state, guarded by a ref against repeat presses. `useSettingsDraftValue` now commits the value that was actually persisted and keeps later edits as a dirty draft. Regression tests cover controls staying enabled during Reset, repeat presses, and an edit made before the Reset promise resolves.
**Catchable by**: Section 5: No race conditions in async operations — when a control stays interactive during an async save, commit the persisted snapshot, not the live draft; Section 8: Manual Verification — record frames after the click when a short-lived busy state could read as a flash.

## Case: Menu bar tray kept showing balances after the client hid values (OK-56225)
**Date**: 2026-11-05 | **Platforms**: Desktop macOS. The main window is a single JS runtime; the menu bar tray panel is a separate Electron renderer with no background API and no jotai hydration, fed only by the payload the main window sends through the main process cache.
**Symptom**: With the home balance switched to `****`, the menu bar panel still showed the total balance and pending transaction amounts.
**Root Cause**: The hide-value setting lives in the main window's jotai store. The tray payload had no field for it, the main-window provider neither read the setting nor re-sent on a toggle, and the tray rendered the amounts unconditionally.
**Fix**: Carry `hideValue` on every tray payload, stamped when the payload is sent, and re-deliver the last payload as soon as the setting flips instead of waiting for a gather that needs the network and may fail. The tray masks the total as `****` and pending amounts as `**** SYMBOL`, the same rules as the home total and history rows; market quotes stay visible. Regression tests cover the sender (stamp at send time, immediate re-delivery, error and locked placeholders, reset) and the rendered tray panel (hidden, visible, live toggle).
**Catchable by**: Section 3: Cross-Platform Impact — list every window and runtime that renders the same data before treating a display setting as global; Section 4: Business Logic & Regression — a privacy toggle must be checked on each surface that shows the value, including ones that receive a copied snapshot.

## Case: Perps indicator reset removed default volume (OK-66449)
**Date**: 2026-11-06 | **Platforms**: Shared chart UI; verified on Web (single runtime).
**Symptom**: Resetting Perps Original chart indicators removed VOL instead of restoring it.
**Root Cause**: Reset used generic inactive indicator defaults without the Perps storage namespace.
**Fix**: Pass the namespace through reset and enable VOL only for Perps defaults. Regression tests and Web reset/refresh verification cover persistence and unchanged market/swap defaults.
**Catchable by**: Section 4: Business Logic & Regression — module defaults must survive shared reset flows.

## Case: Empty desktop order headers could not scroll (OK-65891)
**Date**: 2026-11-06 | **Platforms**: Desktop/Web single runtime; verified in Web.
**Symptom**: Narrow or zoomed empty order tables clipped rightmost columns with no way to reach them.
**Root Cause**: The empty state had no body scroller, and the separate header scroller was disabled.
**Fix**: Enable horizontal header scrolling only for the desktop empty state. Hide the scroll indicator to match the existing table presentation. Web verification covers reaching the final columns while the empty state and fixed actions stay in place.
**Catchable by**: Section 8: Manual Verification — test empty and populated layouts at constrained widths.

## Case: Historical trade shares skipped current-position leverage (OK-65726)
**Date**: 2026-11-06 | **Platforms**: Shared main UI on mobile/extension and single-runtime desktop/Web.
**Symptom**: Share leverage and ROE differed from Hyperliquid when current-position leverage differed from the cached setting.
**Root Cause**: The lookup started with last-used leverage and omitted the matching current position.
**Fix**: Prefer account-scoped same-coin position leverage before last-used and maximum-leverage fallbacks. Regression tests cover precedence and unrelated coins. This aligns the accepted Hyperliquid display convention, not historical execution leverage; fills do not provide that field.
**Catchable by**: Section 4: Data flow end-to-end — verify the reference product's data precedence and distinguish current state from historical facts.

## Case: Perps interval switches remounted the native canvas (OK-65650)
**Date**: 2026-11-06 | **Platforms**: iOS/Android main chart UI and UI worklet; bg is not involved. Direct device verification uses iOS Simulator.
**Symptom**: Switching intervals briefly blanked the full plot. Retaining the canvas then exposed a fullscreen handoff regression: returning after changing interval reset the adopted viewport again.
**Root Cause**: The interval in the React key remounted the canvas. The retained inline canvas later compared stale pre-fullscreen props and overwrote the fullscreen runtime after handoff. Price controls also assumed every interval change meant automatic/linear mode.
**Fix**: Retain the native Perps canvas, reset runtime for a genuinely different interval, and check the actual UI runtime interval after handoff before resetting. Synchronize controls from the runtime's actual scale state. Component lifecycle tests cover candle replacement, ordinary interval reset, and preservation of the fullscreen viewport and price scale. The transient flash has iOS recording evidence; prolonged loading remains unverified. Android jitter (OK-65337) is associated only as a suspected common cause, not a successfully reproduced or verified fix.
**Catchable by**: Section 5: No stale state after parent transitions — test fullscreen interval changes and exit, including queued UI ownership transfer, rather than only mounting or resizing a canvas.

## Case: Perps showed an extra chart selector while TradingView loaded (OK-66555)
**Date**: 2026-11-06 | **Platforms**: iOS/Android main UI; verified on iOS Simulator. No bg or shared native resource changes.
**Symptom**: Switching from Original to TradingView briefly showed a standalone TradingView dropdown above the loading chart.
**Root Cause**: The Perps wrapper passed a loading-only chart selector through `mobileToolbarExtra`, outside the normal toolbar readiness visibility gate.
**Fix**: Remove that extra selector and its import. Keep a settings icon accessible before readiness, with a chart-switch-only menu so stalled or failed TV loading does not trap users. Hide full settings and chart style until readiness. Regression coverage includes a chart that never becomes ready and switching after closing the recovery dialog. iOS verification covers the visible before/after loading state, delayed local chart loading, rendered candles after recovery, and switching back to Original while TV remains stalled; Android device verification remains for QA.
**Catchable by**: Section 8: Manual Verification — inspect loading and ready states separately when moving controls into a settings menu.

## Case: Lite backup completion outlived its owning dialog
**Date**: 2026-11-06 | **Platforms**: iOS/Android main UI runtime and asynchronous bg wallet service. The process-owned native NFC operation can finish after the main UI owner unmounts; the two JS heaps are separate.
**Symptom**: Closing a parent menu cancelled a pending Lite operation. If a native backup then completed, the card could contain the backup while the wallet remained marked unbacked up. Retrying a failed first write could also reuse stale new-card state after PIN initialization.
**Root Cause**: React parent dismissal unmounted the operation owner, UI cancellation discarded the native result, and retries assumed the first card state was still current.
**Fix**: Keep the owning parent mounted until the operation settles, settle UI cancellation once, refresh card state on retry, retain card identity and request overwrite confirmation. Persist backup status inside the native write callback only for an error-free true result with the expected serial and captured wallet ID; gate subsequent UI on the owner still being mounted. Focused hook tests cover successful completion after unmount/cancellation and reject errors, false results and other-card results. Physical-card acceptance remains open.
**Catchable by**: Sections 4-6: Trace native completion through UI cancellation and bg persistence; test an owner unmount before native success and stale card state after a failed first write.

## Case: Closing a lower iOS dialog blurred an independent upper overlay
**Date**: 2026-11-06 | **Platforms**: iOS main UI runtime and process-owned native overlay windows. Android and Web/Desktop keyboard behavior is unchanged.
**Symptom**: Closing a lower dialog dismissed the keyboard and blurred an input in an independent upper overlay window.
**Root Cause**: Both dialog close paths requested a delayed global keyboard dismissal, which could target another native window's first responder after the lower dialog closed.
**Fix**: Skip the two global keyboard dismissals on iOS and let the closing entry release its own input. Add independent overlay, handoff and reopening scenarios to the existing Gallery. Focused dialog tests check both close paths on iOS and retain non-iOS dismissal. Native/device keyboard acceptance remains open.
**Catchable by**: Sections 3, 5 and 8: Check global input side effects against independently owned windows and verify focus while closing a lower overlay with an upper input active.


## Case: Lite PIN changes checked card identity after mutation
**Date**: 2026-11-06 | **Platforms**: iOS/Android main UI runtime and process-owned native NFC operation; no bg heap sharing is assumed.
**Symptom**: Verifying the old PIN on card A and presenting card B with the same PIN could change B's PIN before the App reported a card mismatch.
**Root Cause**: The native changePin call did not receive the verified serial; the App's result handler compared card identity only after the write.
**Fix**: Forward the verified serial to the SDK. On Android, validate the acquired card state and mutate through the same connection. On iOS, refresh card identity before PIN dispatch and claim the pending completion with its identity snapshot so a late connection after cancellation cannot become unguarded. Reuse DeviceMismatch and require native rebuilds. Focused App, wrapper and native host regressions cover forwarding, mismatch rejection, V1/V2 and cancellation; physical-card acceptance remains open.
**Catchable by**: Sections 4-6: A device identity used to authorize mutation must be checked before the mutation on the same native resource; result validation alone cannot undo a wrong-device write.

## Case: Email signup rejection disappeared with the Toast and hid later OTP errors (OK-65956)
**Date**: 2026-11-06 | **Platforms**: Web/Desktop single JS runtime and extension/iOS/Android main UI; the error metadata also survives background bridge serialization. No native resource ownership changes.
**Symptom**: New email users could miss the signup-disabled Toast while checking their inbox. Persisting the existing-account guidance in the verification error slot then hid invalid-code and network errors when users submitted an earlier OTP.
**Root Cause**: The OTP request wrapper discarded the SDK error code, and failed sends reset the inline error state. The initial persistent-guidance implementation prioritized the send rejection over independent verification failures.
**Fix**: Preserve the exact Supabase code in local error metadata, retain the existing Toast, and render the existing localized signup guidance independently from verification errors. Keep the guidance during edits and failed retries; clear it on successful send/login or a new email, configuration, or sign-in method. Regression tests cover structured matching, serialization, both visible errors, editing only the verification error away, recovery, and stale requests. Real-client acceptance remains open.
**Catchable by**: Sections 4-6: Trace structured errors through wrappers to the UI and test sequential failures from different operations; retaining one diagnostic must not hide another operation's actionable error.

## Case: Market tabs jumped when their sticky headers had different heights (OK-63910, OK-65972)
**Date**: 2026-11-09 | **Platforms**: iOS main UI and its native Pager view. Background initialization and data ownership are outside this layout path.
**Symptom**: When switching from Trending to empty Favorites, the outgoing list moved up by 88 pt before the page changed. Switching between Financials and My Positions on a stock detail page shifted the incoming content by 44 pt after it appeared.
**Root Cause**: A shared sticky header height drove the native scroll inset. Its update could precede or follow the native page switch, so one page temporarily used the other page's height.
**Fix**: App-modules #221 lets the iOS Pager apply the destination page's inset before display. The app supplies each tab's height and keeps the home header aligned with the page the Pager is displaying. Focused Jest tests cover the destination height and the source header before selection completes. A local native build verified both transitions on the iOS simulator with empty Favorites and empty positions. Simulator retesting with the published SDK is pending.
**Catchable by**: Sections 5, 6 and 8: Check the ordering of native page selection and header updates, and inspect the first visible frame in both directions when tabs have different heights.

## Case: Market destination empty rows used the source tab height
**Date**: 2026-11-09 | **Platforms**: iOS main UI and its native Pager view. The background runtime is outside this layout path.
**Symptom**: When switching from Favorites to Trending, the destination no-match or retry row was 88 pt taller until the native page-selection callback.
**Root Cause**: The lists shared an available height based on the displayed tab's sticky header even after the Pager received heights for each page.
**Fix**: Derive each iOS list's available height from the same per-page sticky header height as the Pager. The regression checks the rendered row snapshot before and after native selection for both states.
**Catchable by**: Sections 5 and 6: Check destination list geometry independently of the displayed header when switching between tabs with different heights.

## Case: Extracted privacy sync effects blocked strict native bundling
**Date**: 2026-11-06 | **Platforms**: iOS and Android production/union bundles. The effects run in the main UI runtime and report network changes through the background bridge; native wake-lock ownership and separate main/bg JS heaps are unchanged. Web/Desktop single-runtime and extension bundling do not use this native registry.
**Symptom**: The Native CI job failed before producing its startup reports after the floating privacy sync indicator was replaced with a nonvisual effects component.
**Root Cause**: The new PrivacyChainSyncEffects.tsx import entered the native graph without a stable module ID; the registry still contained only the removed PrivacyChainSyncLight.tsx path.
**Fix**: Register the new module through the existing allocator and add a strict-registry regression test that fails without the entry. Split threshold loading, network reporting and wake-lock cleanup into scoped hooks without changing their behavior. Focused tests pass; the local full native graph build remains blocked by external symlinked dependencies, so the remote Native job must confirm full bundling after push.
**Catchable by**: Sections 3, 4 and 6: When extracting a shared component, verify the strict native registry as well as its runtime behavior; add a regression test for the new imported path.

## Case: Removing a floating sync panel removed the chain pause entry
**Date**: 2026-11-09 | **Platforms**: Web/Desktop single JS runtime and extension/iOS/Android main UI through the existing background service bridge. Native resource ownership and separate main/bg heaps are unchanged.
**Symptom**: After the global privacy sync panel was removed, an active chain had no UI action that could pause scanning across page visits. Settings retained only chain Resume and separate account Pause controls.
**Root Cause**: The deleted panel was the only foreground caller of pauseLocalWalletScan. Account pause changes account participation and does not set the persisted network pause flag.
**Fix**: Add Pause beside the existing settings status for active unfinished chains, retain Resume for a paused chain, and reuse the existing background operations. Keep busy state and an immediate re-entry guard; render the resulting state only from background publication. Show the existing localized error Toast when either chain action fails so the unchanged scan state is explained. Tests cover network scoping, account controls, paused/resumed publication, pending and failed requests, retry, and available-state boundaries. Native-device interaction remains unverified.
**Catchable by**: Sections 4-6: Before removing a UI surface, trace every action to its last remaining caller and distinguish account-level controls from network-level controls; test reachable actions as well as rendered status.

## Case: Privacy account management modules were missing from the native registry (OK-66558)
**Date**: 2026-11-06 | **Platforms**: iOS and Android production/union bundles. Account management renders in the main UI runtime; background scan logic, native resources and main/bg heap isolation are unchanged.
**Symptom**: The Native CI job failed while bundling the newly extracted account row and gallery preview.
**Root Cause**: Both new module paths entered the mobile graph without stable IDs in the strict native module registry.
**Fix**: Register both modules with the official allocator and add strict module-lookup regressions. Preserve the existing account-name display, chain identity and account-specific callbacks. Full native bundling requires CI confirmation after push.
**Catchable by**: Sections 3, 4 and 6: Verify strict native module registration when extracting shared components, even when their web preview and component tests pass.

## Case: Privacy account preview ignored the active locale (OK-66558)
**Date**: 2026-11-09 | **Platforms**: Developer gallery on Web/Desktop and mobile main UI. No background or native-resource changes.
**Symptom**: Scenario controls, fixture names, explanatory copy and gallery navigation stayed English when the active language changed.
**Root Cause**: Preview controls used literal English strings and stored rendered fixture names instead of locale-neutral data.
**Fix**: Reuse existing translation keys, add four preview-specific templates through Lokalise, and format fixture names during rendering so language changes preserve the selected scenario and simulated account state.
**Catchable by**: Include developer previews and dynamic fixture labels in localization review; exercise locale changes after interacting with the preview.

## Case: Wallet selector positioned only against its first viewport (OK-64041)
**Date**: 2026-11-09 | **Platforms**: Desktop/Web single JS runtime; mobile selector UI main with a native list instance per view. Background initialization and wallet-data ownership are unchanged.
**Symptom**: The selected last wallet could be outside the visible list after the selector's measured viewport shrank following its first positioning request.
**Root Cause**: A once-only flag suppressed subsequent positioning after layout changed. The SDK's oversized-group alignment calculation is a separate concern and does not replay successful requests on resize.
**Fix**: Track nonzero list dimensions and reissue the existing wallet/group target after layout changes, deduplicating unchanged requests. Cancel queued frames after input, selection changes, blur or unmount. Committed component regressions cover viewport shrink, deduplication and cancellation; latest complete-App visual and native touch/rotation acceptance remain open.
**Catchable by**: Sections 5, 6 and 8: Test layout changes after an initial positioning succeeds, cancellation before its queued frame runs, and user control after resize.

## Case: WalletConnect namespace approval mismatch
**Date**: 2026-10-31 | **Platforms**: iOS (reproduced); Android, Desktop, Web, Extension (shared WalletConnect service)
**Symptom**: OpenRouter/Coinbase connection approval returned to Home with an SDK `Unsupported events` error. Proposals requiring EVM also omitted optional Algorand from the session despite offering its account in the approval UI.
**Root Cause**: Account selection skipped unsupported namespaces, but approval construction retained them with undefined events. When required namespaces were present, another filter removed optional namespaces that were absent from the required set, including supported Algorand.
**Fix**: Filter approval namespaces by the wallet's supported implementation map and process all optional namespaces while retaining unsupported-chain filtering. Required namespace validation remains in place.
**Catchable by**: Section 4: data flow end-to-end; regression tests must cover unsupported optional namespaces and supported optional namespaces alongside a different required namespace, checking both approved accounts and real SDK validation.

## Case: WalletConnect inherited namespace keys
**Date**: 2026-11-02 | **Platforms**: Shared WalletConnect background service; reproduced in unit tests
**Symptom**: Proposals with required EVM and optional `toString`, `constructor`, or `__proto__` passed SDK proposal validation but produced invalid approval namespaces and extra unsupported account selectors.
**Root Cause**: Support checks read ordinary object properties without checking ownership. Inherited functions were treated as supported implementations and methods/events; assigning `__proto__` also changed the approval result object's prototype.
**Fix**: Reuse an own-property-checked implementation lookup for approval account selection and namespace construction. Unsupported required namespaces are rejected and unsupported optional namespaces are omitted before accessing methods/events.
**Catchable by**: Section 4: data flow end-to-end; test inherited property names as external keys, assert account selection and result prototype, and validate the resulting session with the real SDK.

## Case: WalletConnect optional namespace without supported chains
**Date**: 2026-11-02 | **Platforms**: Shared WalletConnect background service; reproduced in unit tests
**Symptom**: Required EVM with optional Algorand on unsupported chains produced an Algorand account selector with no available network IDs and an empty Algorand approval namespace. The account selector's empty network list falls back to all networks.
**Root Cause**: Optional namespace support was checked by implementation alone; neither account selection nor approval construction required a usable supported chain. The SDK validators accept an empty optional namespace, so validator-only assertions missed the issue.
**Fix**: Omit optional account selectors without supported networks and only write optional approval namespaces with at least one merged supported chain and a matching non-empty account address. Preserve required namespace processing and supported optional chains.
**Catchable by**: Section 4: data flow end-to-end; assert UI account-selection inputs and exact namespace keys for all-unsupported, partially supported, and missing-account cases in addition to real SDK validation.

## Case: Invisible browser translation action (OK-66811)
**Date**: 2026-11-10 | **Platforms**: iOS and Android native UI (main runtime); no background or native-resource ownership changes.
**Symptom**: The browser translation sheet had a blank action area, but tapping it still opened the OneKey ID sign-in gate on iOS.
**Root Cause**: The mobile browser capsule supplied GlassHeaderContext to the native popover content. Button removed its primary background for glass chrome while the translation label retained its inverse color on the light sheet.
**Fix**: Reset the glass-header context at the native popover content boundary for both sheet and anchored presentations, retaining the trigger's context and existing action handler. Desktop/Web popover implementations are unchanged.
**Catchable by**: Sections 3, 6 and 8: Test overlay context isolation from glass triggers and verify visible action contrast, not only hit targets or accessibility labels.

## Case: Excess translation sheet title spacing (OK-66811)
**Date**: 2026-11-10 | **Platforms**: iOS and Android native UI (main runtime).
**Symptom**: The mobile translation sheet had excessive space between its title and the target-language row.
**Root Cause**: The content's uniform `$5` padding added another full top inset below the native sheet header's existing bottom padding.
**Fix**: Use `$2` content top padding on native, matching the translation settings view. Preserve `$5` horizontal/bottom padding and all non-native padding.
**Catchable by**: Sections 3 and 8: Inspect combined header/content spacing in the rendered native sheet, not each container in isolation.

## Case: Native popover close lifecycle suite cannot load (OK-66811)
**Date**: 2026-11-10 | **Platforms**: Jest Web preset testing native overlay components; no production runtime changes.
**Symptom**: CI unit-test shard 1 failed before running the native close lifecycle suite, while the focused translation and context-isolation tests passed.
**Root Cause**: Importing GlassHeaderProvider from the native popover also imports navigation and native layout dependencies. The existing close lifecycle suite did not mock them, so Jest attempted to execute the untransformed ESM entry of @react-navigation/elements.
**Fix**: Add the same navigation, safe-area and foldable-device mocks used by the neighboring native popover suites, keeping the real glass context and all lifecycle assertions.
**Catchable by**: Sections 4 and 6: Run existing consumer suites when introducing a transitive dependency, not only the newly added regression tests.

## Case: Universal Search table headers used a different background (OK-66871)
**Date**: 2026-11-10 | **Platforms**: Universal Search UI on desktop/web (single JS runtime) and mobile (main runtime).
**Symptom**: The table headers in All, Tokens, and Stocks appeared against a different surface from the search page.
**Root Cause**: The shared selectors used their own table header backgrounds, while Universal Search used `$bgApp` for the page.
**Fix**: Pass `$bgApp` to the search result headers and keep the stock selector's default `$bg`. Update the existing stock selector test to expect the explicit default background.
**Catchable by**: Check sticky header contrast against the enclosing surface in each results tab, and run the existing tests for shared selectors when adding a default prop.

## Case: Mobile Stocks order history tab was missing (OK-66882)
**Date**: 2026-11-10 | **Platforms**: iOS and Android (main UI and background swap history service).
**Symptom**: Mobile Stocks showed positions and a pending-order preview, with no tab for browsing completed orders.
**Root Cause**: The mobile layout rendered positions directly without mounting the stock history list or providing a way to switch to it.
**Fix**: Restore the Positions and Order History tabs and show the pending preview only on Positions. Use a stock-scoped clear action that also filters queued history writes for the same scope.
**Catchable by**: Verify both tabs on mobile with pending and completed orders, and test clearing stock history while a write is queued and other swap history exists.

## Case: Perps deposit reused Solana payer and amount after switching to ETH (OK-66646)
**Date**: 2026-11-10 | **Platforms**: Desktop/Web single-runtime UI hooks; reproduced and manually regressed on desktop.
**Symptom**: Switching a Perps deposit from Solana USDC to native ETH sent the old Solana payer address and USDC quantity in an Ethereum quote, producing an invalid-address error.
**Root Cause**: The account promise retained its previous result until the new network account resolved. The amount reset ran in a passive effect, while the amount-only debounce retained the previous token's quantity for 800ms.
**Fix**: Bind account results to the selected account/network scope, reset amount state with token identity before effects run, and accept debounced amounts only when both token identity and amount match the current input.
**Catchable by**: Test the real deposit and amount hooks together with delayed account resolution and fake timers. Assert that Solana USDC to ETH, account switches, same-network token switches, and rapid token round trips never quote with a stale payer or quantity.

## Case: Native Buy kept a Processing order after the payment page failed to load (OK-66774)
**Date**: 2026-11-10 | **Platforms**: iOS native Buy (main runtime classifies the checkout failure, background runtime stores the order). Android, desktop, web and extension have no in-app checkout and are unaffected.
**Symptom**: A Paybis checkout whose payment web view failed on an SSL error left an order shown as Processing, and the page sent the user to that order instead of offering a retry.
**Root Cause**: Onramper SDK 1.3.1 reports every failure of the provider's payment surface as `providerFailed` (payment outcome unknown), including a web view that never loaded. The client kept every such order for tracking.
**Fix**: Read a `providerFailed` as a page load failure only when the failure carries a load error (support code `NSURLErrorDomain/<code>` other than cancelled, or the page's own `load_error`) and the web view had not reported ready. That hidden order is dropped and the page offers an in-place retry; a failure without a load error stays tracked as outcome unknown. The first version of the fix inferred the load failure from a missing `providerReady` alone, which review rejected: a provider page is not bound to report readiness.
**Catchable by**: Section 4: Edge cases — error states of a third-party surface. Decide an outcome that drops a payment record on positive evidence from the failure, never on an event that did not arrive.

## Case: Bulk Send random amounts did nothing with only the max entered (OK-66698)
**Date**: 2026-11-10 | **Platforms**: Bulk Send amounts page on desktop/web (single JS runtime), extension and mobile (main UI runtime). No background or native-resource changes.
**Symptom**: In ManyToOne / ManyToMany range mode, entering only the max generated no amounts, showed no error and kept Review disabled.
**Root Cause**: Range validity and generation both required a non-empty min, while these modes start with both inputs empty and the "0" placeholder reads as an already-filled min.
**Fix**: Treat an empty min as the chain minimum transfer amount, or the smallest token unit when the chain defines none, in validation, validity and generation. Review follow-up: an amount that display rounding would drop below a lower bound it met keeps that bound's precision (chain minimum 5.46 with an integer max formatted 5.68 as "5"), and a shared OneToMany balance must cover the chain minimum for every transfer instead of only one. Second review round: that kept precision is capped at the token's decimals (a min of 1.12345678 on a 6-decimal token produced an 8-decimal amount), and a range entered before the vault settings load is revalidated and regenerated once the chain minimum arrives, in both the mobile preview and the desktop table.
**Catchable by**: Sections 4 and 6: When an input becomes optional, test the fallback value through every later step (rounding, balance caps) against chain limits, including a decimal chain minimum with an integer input, a balance below minimum × transfer count, an input finer than the token's decimals, and a fallback read before its async source resolves.

## Case: Native Buy rate and fee popovers doubled the gap under the title (OK-66874)
**Date**: 2026-11-10 | **Platforms**: iOS and Android native UI (main runtime), where the popover presents as a sheet. The anchored panel on expanded windows is unchanged.
**Symptom**: The rate and fee explainer sheets left too much space between the title and the body.
**Root Cause**: The body's uniform `$5` padding added a full top inset below the sheet header's own bottom padding.
**Fix**: Share one `InfoPopoverContent` body that pads its top only in the anchored panel, which has no header, and keeps `$5` horizontal/bottom padding everywhere.
**Catchable by**: Sections 3 and 8: Inspect combined header/content spacing in the rendered sheet, not each container in isolation (same pattern as the OK-66811 translation sheet).


## Case: Cloud sync device names depended on cached hardware labels
**Date**: 2026-11-10 | **Platforms**: Desktop/web (single JS runtime); mobile/extension hardware work stays in bg and the existing persisted-atom bridge updates main UI. SDK and native resource ownership are unchanged.
**Symptom**: Cloud sync could show a custom label such as fido88 instead of the Bluetooth name Neo 1797, and a saved label fallback could become stale after a rename.
**Root Cause**: Cloud copied the label-first device display name from an SDK runtime snapshot, while V2 label reads use the settings scope. Its saved display metadata was not updated by existing wallet label changes.
**Fix**: Prefer the canonical Bluetooth name, retain label/model fallbacks, and read settings only when no Bluetooth name is available. Reuse label updates only after matching the standard wallet identity, and refresh display metadata after a Cloud key reset. A saved Bluetooth name skips label lookups and extra hardware reads.
**Catchable by**: Sections 4 and 6: Exercise both label and Bluetooth name together, all empty Bluetooth-name variants, stale cached labels, unrelated wallet identities, and assertions on hardware-call counts.

## Case: Optional Cloud label refresh blocked hardware signing
**Date**: 2026-11-10 | **Platforms**: Shared hardware Cloud background flow; desktop/web use one JS runtime, while mobile/extension use isolated bg and main runtimes. No native-resource or JS heap ownership changes.
**Symptom**: A device without a Bluetooth name could no longer enable or reset Cloud sync if the new settings read failed, even though its standard-wallet runtime state and cached label were already valid.
**Root Cause**: A display-only enrichment call was awaited as a required prerequisite to signing, and its error escaped the validated standard-wallet flow.
**Fix**: Keep the validated runtime snapshot when a recoverable settings refresh fails, log the sanitized failure, and preserve operation/lease cancellation and explicit hardware or PIN cancellation. The existing live identity checks still gate signing.
**Catchable by**: Sections 4, 5 and 6: Fail optional metadata reads after required validation succeeds; verify signing can proceed with the known name, while cancellation still stops before any signature.


## Case: Cloud key reset reported failure after committing a new key
**Date**: 2026-11-10 | **Platforms**: Shared hardware Cloud background service; desktop/web single runtime, mobile/extension isolated bg with existing UI metadata broadcasts. Native resource ownership is unchanged.
**Symptom**: Saving a refreshed device name could reject after a successful key rotation, report a failed reset, and skip generation recording, session revocation and forced synchronization.
**Root Cause**: The display-name persistence await sat between committing the new key and required reset finalization, allowing an optional storage failure to interrupt security-relevant cleanup.
**Fix**: Finish generation recording, session revocation, synchronization and timestamp updates first. Persist the display name afterward as best effort and log a sanitized failure without rejecting the completed reset.
**Catchable by**: Sections 4, 5 and 6: Inject an optional persistence failure after the irreversible operation and assert the committed key, recorded generation, revoked sessions and completed sync independently of display metadata.

## Case: Privacy account actions interfered with unrelated rows (OK-66891, OK-66892)
**Date**: 2026-11-10 | **Platforms**: iOS, Android and extension main UI runtime; desktop/web single JS runtime. Background scanning, native resource ownership and shared account admission are unchanged.
**Symptom**: An account action disabled unrelated rows, while deleting local data displayed loading on Pause. The first per-account guard also let a duplicate confirmation finish before the original request, allowing the dialog footer to close early.
**Root Cause**: One global busy account controlled the whole list without recording the operation type. The replacement guard prevented duplicate work by returning immediately, but a confirmation callback must stay pending for the full operation. Existing tests checked request count without checking both confirmation results.
**Fix**: Scope loading and disabled state by network/account and action type; keep deletion progress in its dialog and the row visible. Register and reuse the pending promise for each account so duplicate confirmations share completion or rejection, then clear only that account's state.
**Catchable by**: Test independent rows and equal account IDs on different networks. For enable, delete and repair, hold the service request pending, confirm twice, assert both callbacks remain pending and only one request runs, then verify success, rejection and retry.


## Case: Devices sharing a recovery phrase could replace each other's Cloud name
**Date**: 2026-11-10 | **Platforms**: Shared hardware Cloud background service; desktop/web single runtime, mobile/extension isolated bg with existing persisted metadata delivered to main. SDK/native resource ownership is unchanged.
**Symptom**: Renaming another physical device restored from the same recovery phrase could replace the selected Cloud device's name, and an unrelated Bluetooth name could disable future label refreshes.
**Root Cause**: The Cloud credential ID identifies the standard wallet rather than the physical device, so matching only that ID admitted metadata from other devices using the same wallet.
**Fix**: Keep a local hash of the physical device's normalized serial number when Cloud signing reads it. Reuse another flow's label only when both wallet and physical bindings match, and recheck the binding during the atom update. Keep unbound legacy sources unchanged until a Cloud signing operation identifies their device; no extra hardware reads are added.
**Catchable by**: Sections 4, 5 and 6: Test two devices with the same wallet fingerprint but different serial numbers, missing physical identity, legacy metadata and a physical-source change during an async label lookup.


## Case: A failed post-reset sync left the committed Cloud device name stale
**Date**: 2026-11-10 | **Platforms**: Shared hardware Cloud background service; desktop/web single runtime, mobile/extension isolated bg and main. No SDK/native resource ownership changes.
**Symptom**: After the data key was committed, a forced-sync error skipped the device-name refresh. The selected Cloud device kept its previous name and physical binding despite successful hardware signing.
**Root Cause**: Making metadata persistence best effort prevented storage errors from failing the reset, but placing it only after successful synchronization still skipped it on the failure path.
**Fix**: Remember the freshly signed source only after the data-key commit succeeds, then attempt its metadata update in finalization regardless of later synchronization failure. Keep metadata errors non-fatal and preserve the original synchronization error.
**Catchable by**: Sections 4, 5 and 6: Fail the network step after key commit and assert the new key remains stored, the source name and physical binding refresh, and the original network error is still reported.

## Case: Cloud device name helper missing from the native module registry
**Date**: 2026-11-10 | **Platforms**: iOS, Android
**Symptom**: Native startup graph CI failed while allocating the new hardware Cloud device name helper.
**Root Cause**: The helper entered the background bundle graph without a stable module ID registration.
**Fix**: Register the helper with the existing module ID update command and validate the strict registry lookup.
**Catchable by**: Section 4: register new files consumed by native bundles before pushing.

## Case: Lite card backup listed Bot Wallets (OK-66802)
**Date**: 2026-11-10 | **Platforms**: Lite card wallet selection and shared Prime Transfer filtering on supported clients.
**Symptom**: Bot Wallets appeared in the Lite card backup wallet picker.
**Root Cause**: The picker accepted HD wallet IDs and excluded only Keyless IDs. Bot IDs also start with `hd-`, so they passed that predicate. Prime Transfer already excluded Bot Wallets by default, but its helper was local to that service.
**Fix**: Extract the backup filter into `shared` and reuse it in Lite card selection and Prime Transfer. Exclude Keyless wallets by metadata or ID, exclude Bot Wallets by default, and preserve explicit Bot selection for CLI export. Keep the Lite picker restricted to HD wallets and add regression coverage for mixed wallet lists.
**Catchable by**: Sections 4 and 6: Trace all consumers of shared wallet eligibility rules and test ordinary, Keyless, Bot, hardware, QR, imported and watching wallets together.

## Case: Shared backup filter was missing from the native module registry (OK-66802)
**Date**: 2026-11-10 | **Platforms**: iOS CI main/background three-bundle build; the stable registry is also used by Android. Build-time only, with no native-resource or runtime-lifecycle changes.
**Symptom**: Native CI failed during union bundle allocation even though the filtering tests, lint and type checks passed.
**Root Cause**: The new shared source module was not added to the stable module ID registry. The production allocator rejects unregistered paths.
**Fix**: Register `walletBackupUtils.ts` with the repository updater, preserving every existing ID. Verify the original strict allocator failure now passes, check the registry map, run the existing registry suites, and confirm Native CI succeeds.
**Catchable by**: Section 3: Check native bundle integration when adding a shared module, including strict module-ID registration in addition to lint and type checks.

## Case: Chart settings needed an extra step after Reset (OK-66883)
**Date**: 2026-11-10 | **Platforms**: Desktop and Web wide-layout chart settings dialogs (single JS runtime).
**Symptom**: In the full Indicators dialog, Reset changed the draft and required Confirm. Chart Settings saved defaults but left its dialog open.
**Root Cause**: The two Reset handlers followed different save paths. Closing unconditionally after an async save would also discard edits entered while the reset was saving.
**Fix**: Save defaults and close the dialog only when the latest draft still matches the saved reset. Keep any newer edits available for Confirm and leave the dialog open on save failure.
**Catchable by**: Test Reset in both dialogs with a delayed save. Check that an untouched draft closes after success, an edit made during the save remains available, and a failed save can be retried.

## Case: Perps Add Position amount field did not focus on iOS (OK-66886)
**Date**: 2026-11-10 | **Platforms**: iOS main UI runtime (React Native Fabric and UIKit keyboard accessory).
**Symptom**: Tapping the amount field in Perps Add Position could leave it unfocused with the keyboard closed. The issue also covered position TP/SL fields.
**Root Cause**: A Fabric layout update could make a recycled, empty `InputAccessoryView` host visible. Its absolute frame overlapped the text input and intercepted taps.
**Fix**: Backport `pointerEvents: 'box-none'` to the shared host in React Native 0.88.0 so taps reach the input and the UIKit keyboard toolbar keeps its own touch handling. Remove the Perps TWAP `pointerEvents: 'none'` workaround. [Upstream React Native fix](https://github.com/react/react-native/pull/59904)
**Catchable by**: On an iOS simulator, reopen Add Position to exercise view reuse. Tap the middle of the amount field and verify focus, numeric entry, and keyboard toolbar interaction. Repeat in another accessory-backed form such as Swap Limit.

## Case: Prime extension browser actions and pagination spacing (OK-61448)
**Date**: 2026-11-10 | **Platforms**: Browser extension main UI only.
**Symptom**: Subscribed users saw browser-home actions without a usable embedded browser; hiding those actions initially moved the pagination dots by 2px.
**Root Cause**: Shared benefits did not gate browser actions by extension capability. The reserved CTA slot omitted the Button's two transparent borders.
**Fix**: Replace subscribed extension browser CTAs with noninteractive availability text, label only AI translation as app-only, preserve pagination, and reserve button content height plus both border widths. Keep unsubscribed CTAs and other-platform behavior unchanged.
**Catchable by**: Sections 3 and 8: Compare actual pagination positions across CTA/no-CTA transitions in popup, narrow side panel, and full-screen; token height alone is not rendered border-box height.

## Case: Prime extension media letterboxing and resize navigation (OK-61448)
**Date**: 2026-11-10 | **Platforms**: Browser extension main UI only.
**Symptom**: Narrow video introductions placed the title far below the visible media; resizing then selecting another benefit could leave the hero blank.
**Root Cause**: A fixed 400px hero letterboxed 16:10 video on narrow screens. Swiper cached its initial height, and virtualized slide updates after resizing reset the scroll offset despite a successful requested scroll.
**Fix**: Size extension video heroes from measured width, capped at 400px; refresh carousel geometry when dimensions change and retain the short extension carousel window. Keep icon heroes and all non-extension sizing unchanged.
**Catchable by**: Section 8: Inspect rendered media-to-title spacing and test resize followed by pagination, including video/icon transitions, rather than checking only the active slide during resize.

## Case: Bitcoin dependency hardening broke BIP322 message verification
**Date**: 2026-11-11 | **Platforms**: Shared Bitcoin message verification on supported clients.
**Symptom**: Updating the bitcoinjs-lib dependency used by bip322-js from 6.1.7 to 6.1.10 rejected previously valid BIP322 signatures.
**Root Cause**: BIP322 built its virtual `to_spend` transaction through PSBT extraction without UTXO metadata. The security update correctly requires that metadata when accounting for real PSBT inputs, while the BIP322 virtual transaction deliberately has a null prevout.
**Fix**: Keep the parent-scoped 6.1.10 resolution and construct only the virtual transaction with `Transaction`, preserving its serialized bytes. Real PSBT fee accounting and extraction retain the hardened validation.
**Catchable by**: Verify existing mainnet/testnet P2WPKH, P2SH-P2WPKH and P2TR signatures, invalid signatures, legacy ECDSA and exact virtual transaction bytes. Independently assert that inconsistent or missing real PSBT UTXO metadata is still rejected.


## Case: Wallet Home favorites retained space for absent rows (OK-67010)
**Date**: 2026-11-11 | **Platforms**: Wallet Home on mobile, desktop, web and extension.
**Symptom**: One or two favorite tokens left excessive blank space below the Wallet Home Market list.
**Root Cause**: Both the list wrapper and the section reserved three rows, and a missing View More action still left a 50px spacer.
**Fix**: Remove the three-row reservation and unused footer spacer for loaded favorites. Let web tables size to content and bound native virtualized tables by the displayed row count, including the header only in table layout. Keep category and recommendation reservations unchanged.
**Catchable by**: Sections 3, 4 and 6: Exercise one, two, three and more than three favorites in native and web list/table layouts; verify visible rows, trailing space and the View More threshold.

## Case: Removing favorite-list spacing collapsed the native viewport
**Date**: 2026-11-11 | **Platforms**: iOS and Android main UI runtimes. Native-resource ownership and background data flows are unchanged.
**Symptom**: Loaded Wallet Home favorites could be clipped after removing the list wrapper's minimum height.
**Root Cause**: Native RichTable delegates to a flex-based virtualized ListView with a two-point minimum. It needs a bounded parent viewport and cannot derive its height from its rows. The original DOM test mocked RichTable as content-sized text and missed this native constraint.
**Fix**: Give only the native favorites wrapper an explicit height based on the displayed rows and optional table header. Extend regression coverage to native list/table layouts, including the three-row display limit, while preserving content sizing on web.
**Catchable by**: Sections 3 and 6: Check the real platform-specific list implementation when removing height constraints; keep regression coverage for a usable native viewport as well as reduced blank space.

## Case: Non-USD token quotes shifted the mobile chart (OK-67005)
**Date**: 2026-11-11 | **Platforms**: iOS and Android main UI runtimes. Native-resource ownership and background data flows are unchanged.
**Symptom**: The token detail chart moved when the full quote arrived after opening or switching a token with CNY selected.
**Root Cause**: Preview data omitted priceConverted, so the converted-price row appeared only after the full detail response and increased the header height.
**Fix**: Reserve the converted-price row through loading, preview and full-detail states on native clients using a non-USD currency. Preserve USD and non-native visibility behavior and cover the lifecycle and token-switch cases.
**Catchable by**: Sections 4 and 6: Test loading, preview and full-response geometry separately with USD and non-USD currencies, including a token switch.

## Case: First Android position-tab switch reset the collapsed header (OK-67015)
**Date**: 2026-11-11 | **Platforms**: Android main UI runtime. Native-resource ownership and background data flows are unchanged.
**Symptom**: The first switch from a partially scrolled Overview to My position reset the header, while subsequent switches preserved its position.
**Root Cause**: The inactive position tab mounted on first focus, allowing scroll synchronization to run before its incoming list was ready. Warm-switch checks did not exercise this initial mount.
**Fix**: Enable the existing per-tab eager-mount capability only for the Android position tab. Android 35 verification with an ordinary token and no positions preserved the header on the initial visit and a fresh re-entry; populated position lists and iOS manual regression remain unverified.
**Catchable by**: Sections 3 and 8: Verify the first tab switch after a fresh detail mount at partial and full header collapse, then compare subsequent switches and a fresh re-entry.

## Case: Passive support polling bypassed the startup delay
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main runtimes; Web and desktop single runtimes.
**Symptom**: First-screen visibility requested a support JWT and pinged Intercom before Bootstrap's ten-second delay elapsed.
**Root Cause**: Visibility, unlock and push paths could start the unread task independently of Bootstrap.
**Fix**: Add a controller startup gate enabled only by Bootstrap's delayed callback. Keep explicit support opens immediate and test visibility, unlock, push and identity changes before the gate opens.
**Catchable by**: Sections 4 and 5: Trace every entry into a delayed subsystem; a timer in one caller does not constrain independent callers.

## Case: Native support image previews used persistent disk caches
**Date**: 2026-11-12 | **Platforms**: iOS and Android main UI runtimes; image caching is owned by the native image loader.
**Symptom**: Received, pending and selected support images could remain in the native image disk cache after app data reset.
**Root Cause**: Support used the shared Image default caching policy for private attachments and local previews.
**Fix**: Set cachePolicy="none" on all three support image surfaces, mapping to the native NONE policy, and cover all three states in rendering tests.
**Catchable by**: Sections 3 and 6: Review platform-specific storage behavior of shared media components, including pending and draft states.

## Case: Accepted support messages remained failed locally
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main runtimes; Web and desktop single runtimes.
**Symptom**: A lost send response showed a failed pending bubble even after polling returned the accepted message; retry could create another conversation.
**Root Cause**: Pending state trusted request completion without reconciling server client IDs, and new-conversation recovery depended on receiving its creation response.
**Fix**: Reconcile pending messages by client ID, prevent late failures from restoring acknowledged bubbles, and query existing conversations before explicit retries. Recover creation responses through read-only polling.
**Catchable by**: Sections 4 and 5: Test successful server mutation followed by a lost response, including polling before the original promise rejects.

## Case: Support inbox polling dropped loaded page boundaries
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main runtimes; Web and desktop single runtimes.
**Symptom**: A new or updated first-page conversation pushed the previous boundary item out of an already loaded inbox.
**Root Cause**: Polling replaced the first page while retaining only later pages, and could replace the cursor belonging to the loaded range.
**Fix**: Retain the complete loaded range, merge refreshed first-page content by ID, and keep pagination owned by the last loaded page. Test cursor/page pagination and repeated boundary shifts.
**Catchable by**: Sections 4 and 5: Combine pagination with live refreshes; verify the union of loaded IDs and ownership of the next-page cursor.

## Case: Stalled support uploads left the composer pending indefinitely
**Date**: 2026-11-12 | **Platforms**: iOS and Android main runtimes using Expo transport; Web, desktop and extension using browser transport.
**Symptom**: An upload whose connection never settled kept the attachment and composer pending without a recovery deadline.
**Root Cause**: The upload passed the caller's abort signal but had no timeout of its own.
**Fix**: Link caller cancellation to a sixty-second upload deadline and remove listeners/timers on completion. Test stalled native and Web requests, pre-aborted signals and cancellation without automatic mutation retries.
**Catchable by**: Section 5: Every externally awaited upload needs bounded completion and cleanup, separately from its metadata request.

## Case: Creating a support conversation interrupted the composer
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main runtimes; Web and desktop single runtimes.
**Symptom**: Assigning the newly created conversation ID remounted the page; preserving the key alone still temporarily disabled the composer while its first refresh was pending.
**Root Cause**: Route identity used the server ID, and the page discarded the acknowledged creation data before the first GET completed.
**Fix**: Preserve the page instance for its own creation transition and retain the acknowledged conversation as a fallback. Continue resetting drafts on actual conversation changes; test the same input node, focus, draft and editability with the first GET held pending.
**Catchable by**: Sections 4 and 5: Distinguish enrichment of the current route from navigation to another entity, and test the interval before a follow-up read completes.

## Case: A late extension logout observer revoked a fresh support visitor
**Date**: 2026-11-12 | **Platforms**: Extension main windows with separate JS heaps, shared IndexedDB/Web Locks and bg-owned authoritative account state; native main/bg identity checks also covered.
**Symptom**: A second window processing logout later could delete the anonymous visitor already created by the first window.
**Root Cause**: Each runtime treated its local identity transition as permission to clear shared credentials without a shared transition marker or authoritative account check.
**Fix**: Coordinate the persisted identity marker and anonymous boot with the same lock. Check bg identity before transitions and after obtaining a JWT; test independent module registries over shared storage and delayed atom synchronization.
**Catchable by**: Sections 3 and 5: Independent UI runtimes can observe one identity change at different times; shared-resource mutation needs shared ownership and current identity verification.

## Case: Support previews were consumed while hidden and older replies resurfaced
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main runtimes; extension windows coordinate shared notification metadata through IndexedDB/Web Locks. Web and desktop use one app runtime, with separate Web tabs coordinated by storage locks.
**Symptom**: Hiding while notification metadata was being read could permanently consume an unseen preview. A follow-up that recorded only the newest reply caused older replies from the same batch to appear in later polls or after restart.
**Root Cause**: Session validity did not imply visibility, persistence preceded publication, and per-reply bookkeeping lost the existing one-preview-per-batch behavior.
**Fix**: Validate a visibility generation after asynchronous work, publish the newest preview synchronously to the visible host, then persist the observed batch's bounded IDs/timestamps under the shared lock. Keep unread badges and allow genuinely new replies.
**Catchable by**: Sections 5 and 6: Pause lock acquisition, metadata reads and writes around hide/resume and competing windows; also test two unread conversations across another poll and a cold restart.

## Case: Submitted support form values reverted after a failed refresh
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main UI runtimes; Web and desktop single runtimes.
**Symptom**: A successful form POST followed by a failed GET cleared the draft and exposed the old server value. Confirming again could submit that stale value.
**Root Cause**: The form treated a resolved polling refresh as a successful read even though the scheduler absorbs read errors. Reusing a poll started before the POST was also insufficient confirmation.
**Fix**: Add a fresh-read result that waits for an older poll before starting the post-write read. Release a submitted draft only after a valid snapshot; retain it after failed reads and release it when polling recovers, without overwriting newer edits. Test the production POST/failed-GET/reconfirm flow and inactive-screen cancellation.
**Catchable by**: Sections 4 and 5: Separate mutation success, request completion and authoritative read success; cached display data is not confirmation of a write.

## Case: Uncertain support creation recovery searched only the first inbox page
**Date**: 2026-11-12 | **Platforms**: iOS, Android and extension main UI runtimes; Web and desktop single runtimes.
**Symptom**: After a lost creation response, a conversation that had moved beyond the first twenty inbox rows could be missed and an explicit Retry could create a second conversation.
**Root Cause**: Client-ID reconciliation inspected only the first inbox response, treating an incomplete history search as absence of the accepted write.
**Fix**: Follow cursor/page pagination through the relevant timestamp range and inspect candidate conversations for the original client ID. Reject incomplete pagination, repeated cursors and failed page reads instead of authorizing another creation; inspect candidates with unknown timestamps as well.
**Catchable by**: Sections 4 and 5: Move an accepted write to page two before recovery, and interrupt pagination with missing/repeated cursors or read failures; assert that the mutation is not replayed.

## Case: Intercom reply pushes left native unread dots stale (OK-67112)
**Date**: 2026-11-11 | **Platforms**: iOS and Android. Main owns JS unread state; main/bg initialize independently in separate heaps and share the process-native Intercom instance. Attribute deduplication was verified on Android 18.10.0.
**Symptom**: OneKey support-reply pushes could arrive while support entry dots remained off.
**Root Cause**: Polling only read the SDK cache. The initial push-driven refresh treated an unchanged language update's success as evidence of a server request, but Android acknowledged duplicate attributes locally. Its mock forced a cache change and missed that path. Clearing the pending flag before a failed refresh also discarded the retry.
**Fix**: Deliver reply events from bg to main, defer background refreshes, and deduplicate reply IDs. The Android bridge invalidates only SDK attribute dedup before the normal authenticated update; main awaits its callback and reads the cache alongside SDK unread events. Failed refreshes are requeued, and older binaries without the bridge report failure. Pinned-SDK component checks, a bridge harness with framework/transport stubs, regression tests and mutation checks passed; rebuilt Android device verification remains pending.
**Catchable by**: Sections 4 and 6: Verify the remote effect behind SDK success callbacks, model pinned-SDK deduplication, and cover delayed responses, failure retry and missing native capabilities. Remove the native dedup reset or retry flag to confirm the corresponding regression checks fail.

## Case: Hardware gas-price EVM transaction with an access list failed to send (OK-67031)
**Date**: 2026-11-12 | **Platforms**: All clients with OneKey hardware or Trezor. Hardware signing runs in bg on iOS, Android and extension and in the single runtime on desktop and web; the CLI hardware signer shares the builder.
**Symptom**: On a gas-price network, a dApp transaction carrying `accessList` (an empty array included) was signed on the device and then failed to send. Found by code reading and a unit-level simulation; not reproduced on a device.
**Root Cause**: The gas-price hardware sign message has no access-list field, so the device signs a legacy payload. Since the Trezor integration the builder assembled an EIP-2930 transaction locally whenever `accessList` was truthy, attaching the legacy signature to different bytes that recover to another sender. The existing test asserted the type 1 assembly itself and never compared it with what the device signs.
**Fix**: Drop `accessList` and `txType` on the gas-price hardware path so the locally assembled transaction is the legacy one the device signed. Tests compare the serialized bytes with the list-less legacy transaction for non-empty and empty lists.
**Catchable by**: NEW — not covered (when a signer has its own message format, assert that the bytes assembled locally are the bytes it signs, including empty-array and optional-field inputs)

## Case: Market search and sticky headers used inconsistent background materials (OK-67414)
**Date**: 2026-11-17 | **Platforms**: iOS main UI, with page-owned native search and pager views; bg is uninvolved. The shared native layout is also regression-tested on Android.
**Symptom**: Scrolling Market on iOS 26+ exposed a visible background boundary between the search row and the sticky tabs, filters and column headers.
**Root Cause**: Market enabled search glass and native scroll-edge blur with transparent header surfaces alongside opaque app backgrounds. The measured search row also became an absolute external overlay, coupling list and loading-state spacing to native capability and overlay geometry.
**Fix**: Use solid app backgrounds for the search row, native tabs and sticky subheaders; disable the Market search glass and pager scroll-edge effect. Keep the search row in normal layout and remove its external-overlay measurement, prop forwarding and compensating insets.
**Catchable by**: Sections 3, 6 and 8: Verify initial rendering, sticky scrolling and tab switches on iOS. Regression tests assert opaque headers and no overlay/scroll-edge props, retain the search row during banner/category loading, and check empty/retry viewport resizing and Android geometry. The 33 focused tests and iOS 26.5 simulator checks passed for the implementation.

## Case: Address risk top exposure value truncated (OK-67492)
**Date**: 2026-11-17 | **Platforms**: All clients (shared React page); verified on the iOS simulator.
**Symptom**: On the address risk check result, the Top exposure value was cut off, e.g. `Phishing address 41.2…` in English.
**Root Cause**: The three stats split the row equally although Top exposure holds a category plus a percentage while the other two hold single numbers. The first fix widened that column to 1:1:2, which then squeezed the count labels below the German and Spanish label widths on 375-point screens (found in review).
**Fix**: On narrow screens show the two counts side by side and give Top exposure its own full-width row; keep the single 1:1:2 row on wider screens.
**Catchable by**: Section 3: UI changes verified on mobile (narrowest) and desktop (widest) — include the longest translated labels, not only English and Chinese.

## Case: Address risk signal count pushed out of the risk intelligence card (OK-67493)
**Date**: 2026-11-17 | **Platforms**: All clients (shared React component); verified on the iOS simulator in English and Chinese.
**Symptom**: In the address risk check Risk intelligence list, a long category description such as `Fake airdrop claim, Wallet drainer, Approval phishing` left only `3` of `3 signals` / `3 个信号` visible; the rest of the count was outside the card.
**Root Cause**: The left text column had `minWidth={0}` but no flex, so a long description kept its intrinsic width and the right-hand count was the item that got compressed.
**Fix**: Let the left column take the remaining width (`flex={1}`) and wrap, and stop the count from shrinking (`flexShrink={0}`).
**Catchable by**: Section 3: UI changes verified on mobile (narrowest) — use the longest realistic content in each row, not only short sample text.

## Case: Page requests could carry WalletConnect session fields (OK-67092)
**Date**: 2026-11-12 | **Platforms**: All. Page requests reach bg through the bridge entry; the WalletConnect SDK proxy runs in bg and calls the provider directly.
**Symptom**: A security audit found that a dApp page could send the WalletConnect-only request flag and session fields, so its request was handled as part of a WalletConnect session.
**Root Cause**: The bridge overwrites only `origin` and `internal`. #13744 assumed that only the WalletConnect request proxy sets these fields, but the page entry passed them through unchanged.
**Fix**: `BackgroundApiBase._bridgeReceiveHandler` drops the WalletConnect flag and session fields from page requests before dispatch; the SDK proxy path keeps them. The web-embed channel mark on opaque origins is honored only on native, where the WebView host sets it. Entry tests cover a forged request, an ordinary request and the proxy path.
**Catchable by**: NEW — not covered: treat every field of a page bridge payload except `origin` and `internal` as page-controlled; strip host-only fields at the page entry or pass them out of band.

## Case: Prebuilt yttrium binaries were not pinned by content (OK-67096)
**Date**: 2026-11-12 | **Platforms**: iOS and Android builds. The library loads into the app process whenever WalletKit initializes; Mac Catalyst does not link it.
**Symptom**: A security audit found that the YttriumWrapper pod downloads its prebuilt library from a GitHub release asset in `prepare_command`, and that the Android AAR comes from JitPack, with neither checked by content.
**Root Cause**: Podfile.lock pins only podspec text and Gradle verifies no checksums by default, so a replaced asset under the same version would be built in.
**Fix**: The Podfile `post_install` compares a digest of every installed YttriumWrapper file, except on Mac Catalyst; Gradle dependency verification pins the AAR, POM and module. The first version also added a generic pinning script and a JitPack group filter, which review trimmed as more than the risk needed, and it missed that Mac Catalyst excludes the pod.
**Catchable by**: Section 3: check every build configuration that installs or excludes a native dependency (Mac Catalyst). Section 4: every file touched maps to the task.

## Case: Partner referral rates were displayed as standard level rates (OK-65957)
**Date**: 2026-11-16 | **Platforms**: Desktop, web, extension, iOS and Android referral UI. The change reads API responses in the UI and does not change background or native-resource ownership.
**Symptom**: Users with a Partner Plan could see standard level rates instead of their effective rates, and protected or fixed levels showed ordinary upgrade or retention prompts.
**Root Cause**: Referral summaries were derived from standard level configuration without the server-resolved personal rates or independent level policy. The existing summary also filtered out explicit zero rates, which are valid partner overrides.
**Fix**: Read effective personal configs separately from standard level rules, retain explicit zero overrides, display Partner Plan and Floor/Fixed states independently, and refresh Floor expiry in place. Regression coverage includes partial rate responses, stale level detail, cancellation, and expiry; four added runtime modules are registered for native bundles. Device and desktop visual acceptance remain pending.
**Catchable by**: Sections 4 and 6: Trace API fields through every display consumer and test partner rates below standard rates, explicit zeroes, independent configuration removal, and policy expiry.

## Case: Stale featured changelog and blank force-update dialog (OK-54862)
**Date**: 2026-11-19 | **Platforms**: iOS and Android. Main and bg initialize independently with separate JS atom snapshots over shared native MMKV storage. The dialog also runs on single-runtime desktop and web.
**Symptom**: Clearing the update cache could restore withdrawn release cards from the cold-start snapshot. A force-update dialog opened with cached cards could also become blank and stay locked after a refresh removed the cards.
**Root Cause**: Omitted or undefined changelog fields could not overwrite the stale snapshot. Once an explicit clear reached the open dialog, its empty-card branch removed the update and support actions along with the carousel.
**Fix**: Persist null for cleared cards and keep the existing pre-install actions when the carousel disappears. Regression tests exercise the stale snapshot merge and a force update whose cards disappear while its store action remains available.
**Catchable by**: Sections 4 and 6: Check both the persisted clear across runtime boundaries and the live transition to empty optional content while a blocking dialog stays open.

## Case: Perps chart blocked the iOS swipe-back that Market detail allowed (OK-68383)
**Date**: 2026-12-02 | **Platforms**: iOS (main UI runtime), every page hosting the native chart; Android's system back is unaffected.
**Symptom**: On the Perps market page a drag from the left edge over the chart panned the chart instead of going back, on iOS 26 and before. The same drag on Market detail went back.
**Root Cause**: The chart's pan activates after 4pt and wins over both the system edge pan and iOS 26's content pop. Only Market detail provided the 32pt start-edge reservation the chart gestures honor (OK-64931), so any other host page, Perps among them, had none.
**Fix**: `TradingViewNative` derives the reservation itself from the screen it renders on (`useBackSwipeEdgeWidth`: iOS, not the stack root) and provides it to its gestures; Market detail uses the same hook and constant. The fullscreen chart renders outside that provider and keeps the whole width. Before iOS 26 the edge between the system edge and 32pt neither pans the chart nor goes back; Market's `fullScreenGestureEnabled` answer was not reused, because `RNSPanGestureRecognizer` has no direction check and would also claim vertical scrolls that start within its response distance.
**Catchable by**: Section 4: a gesture contract a shared component needs from its hosts belongs to the component, not to each page. Section 8: verify swipe-back over the chart on each host and on iOS 26 and earlier. On iOS 26 simulators synthesized pans reach the content pop from any x; on iOS 18 the system edge pan needs a drag from x=1 held about 200ms (`agent-device gesture pan 1 <y> 300 0 600 --hold-ms 200`), and agent-device's edge back swipe has no touchscreen HID service there.

## Case: Hardware PIN disappears after system dismissal of the overlay
**Date**: 2026-12-17 | **Platforms**: iOS and Android main UI runtimes
**Symptom**: After detaching and reattaching the native host view on both platforms, the stage driver advanced from connecting to PIN but the keypad was missing, including on retry.
**Root Cause**: The overlay controller removes a system-dismissed entry and suppresses reopening while visible stays true. The hardware host is always visible. Its sibling driver can still report a wait ending without a mounted keypad. The original device logs lack window visibility data.
**Fix**: Remount only the system-dismissed native hardware host and ignore stale callbacks. Keep the driver, Android Back handler and background interaction alive.
**Catchable by**: Sections 4 and 6. Drive the real controller through host dismissal while idle and during input. Verify the rendered keys, retry, and a single response to an explicit press. A state transition alone cannot verify presentation.
