# App update policy

[StartupPolicy.tla](StartupPolicy.tla) owns synchronous local presentation.
The main runtime reads hydrated facts and uses only StartupPolicySync for
entry selection. A pending, failed or absent BG call cannot block the native
entry. Launch events sample the local atom after mount, including the delayed
Web callback. Immediate dismissal is part of the synchronous splash policy.
The separate safety timeout remains in the view.

[UpdatePolicy.tla](UpdatePolicy.tla) owns the update workflow. The BG service
owns the launch receipt, task reconciliation and persisted business state.
Its launch owner joins concurrent startup requests. When a process restarts,
only an interrupted first action can be resumed. Old completed results and
incompatible receipts trigger a new inspection of the real task. Never delete
the native task to repair a receipt.

Foreground commands send a session ID, policy fingerprint and
typed event over the bridge. BG advances the Machine. UI executes the
requested handler and returns an outcome with the same step and method.
BG stores the symbolic command prefix and the pending method and step in
one revisioned journal. No payloads, exceptions or closures cross this boundary.
A live UI can return the same result after a BG restart. The host reconstructs
the pure prefix and returns the committed reply to an exact retransmission.
If a return is lost before commit, the owner reserves its declared Resume
probe at the same step. The caller checks evidence without repeating the
effect. A late original return cannot replace that observation. After a
committed return the client receives the saved reply without probing.
Session IDs are
unique. At most 128 open sessions and 32 completed receipts are retained,
with a 24-hour expiry. A stale policy or unreadable journal requires a new
command. A closed UI must reconcile stored evidence with the live target.
The storage comparison assumes a single BG heap for each journal.
Web and Desktop keep window.open in the click stack in their shared runtime.
A single BG writer serializes atom updates. The synchronous install slot uses
compare-and-set against the entire task. This does not make writes to separate
storage keys atomic or provide a cross-process lock.

Edit the policy sources and regenerate artifacts together.

The queue owner journals a pending write before changing the installation
task. On BG startup or the next enqueue it compares the actual task identity,
revision, status and expiry with that intent. A corrupt or incompatible hint
cannot authorize installation. Cleanup failure leaves a read-only probe for
the next launch and preserves the completed task write.

## Dispatch boundary

Use `runPhase` for a command that hands off to another operation. The
Machine requires a continuation for each result before executing the first
action. The next command records its own trace. A phase does not establish
that every subsequent effect executed.

Use `Machine.flow(rule, facts, handlers)` to dispatch an effect. Bind every
possible outcome, including failure and cancellation. Use `Machine.rules`
for data projections, timing constants and inputs to another generated
decision. Never branch on a returned rule label in a host callback.
`machineDispatch.test.ts` checks direct and aliased conditions at the App
entry points. Action implementations still validate payloads, call the SDK,
acquire locks, write storage and present views.

## Reentry and handoff

Use the generated command map to review waiting states. A command route
identifies the first effect. Storage ownership, revision checks and action
results still determine whether anything may be committed.

- Retry, pause and deferred installation read the revision on refresh.
  A stale reply or a missing target cannot retire an unrelated attempt.
  Restart and CheckLater require a confirmed withdrawal.
- Accept and enabling automatic downloads recheck the persisted release,
  channel and consent. Transfer then selects a stage from receipt evidence.
- Manual installation rechecks admission. A matching installed bundle with
  a failed restart reuses its install promise and retries only the restart.
- The startup worker owns activation while a handoff is awaiting verification.
  Refresh inspects shell and JS handoffs without launching other tasks.
  Cold.Startup classifies the task clock. A missing directory still requires
  an ownership check. A file lost during verification enters package recovery
  without triggering a rollback to the built-in bundle.
  An in-flight handoff goes through Confirm.Refresh on a release check.
  After unlock, the foreground reads the live
  activation again before reporting success or consuming a changelog marker.
- The BG installer slot coordinates foreground and startup work. Running
  and applied tasks block manual handoff. The same pending target, a retired
  startup task and active control limits also fence automatic handoff.
  BG persists the lease. UI revalidates the token and target before native
  handoff and releases the token on failure or restart timeout. A lost UI lease
  expires after two minutes. A pending BG launch waits outside the mutex
  until release or expiry and then rechecks the current lease and task.
  Main never awaits this work to select the startup route.
  The UI restart listener is armed before replying
  to BG. A late reply cannot release a newer installation.
- The completion notice has a 30-second BG lease. Prepare the view, acquire
  the lease, then recheck the current version, lock and extension approval.
  A cancelled window releases the lease without marking the notice as seen.
  Persist the marker only after the presentation callback returns. A crash
  between presentation and acknowledgement can cause a later re-prompt.

- Store handoff returns Unconfirmed when Electron denies window creation
  without reporting whether the external browser launched. Anonymous native
  progress is display-only. A claimed retry can resume a failed download.
- Deferred prompts and download requests carry the release and attempt identity.
  A newer target, changed consent or a different receipt invalidates the intent.
- Pending writes compare the observed revision and phase synchronously in the
  background runtime. This is a single-writer protocol within that runtime.
  When a builtin reset succeeds, a durable checkpoint allows a restart retry
  without another reset. The desktop capsule always checks for busy activity.
- Retry decisions use the transport error code, URL refresh and attempt/deadline
  budgets. The SDK does not signal exhaustion of a single-stream fallback.
  Diff reconstruction and recovery to a full package remain separate paths.

### Command coverage

The policy script runs `verify --strict-commands --strict-bindings` and the App integration
tests. The tests drive the actual transfer bindings with simulated native
and storage responses, including stale attempts, a rejected queue and an
interrupted handoff. A published receipt must still match the current attempt
before install. A rejected queue revokes the prepared desktop installer.
The App and pending-task services load on demand through the background
service proxy. Web has no OTA host and skips automatic installer startup.
Explicit checks and extension startup remain separate.

The script instruments an isolated test copy from the freshly generated table. Only
production entry suites feed the recorder. Synthetic handler suites run
separately. The verifier checks each observed transition and its return
against the independently exported TLA+ table. It rejects unseen commands,
lost entries from [the required host entry list](required-entries.txt) and any unobserved outcome,
including recovery probes. The report directory contains
`bindings.jsonl.coverage.json` with the observed and missing results. A recorded event uses real handler code with
test doubles for external I/O. This does not establish device coverage.

TLC checks each reachable
idle, nonterminal state against every external command. `Rules` supplies
transitions and explicit waits. `CommandBoundaries` groups the remaining cases
as rejected in this state or owned by a named independent entry. For example,
`Accept` at a transfer retry is owned by `Assess:Transfer`. This documents the
independent invocation without forwarding a stale command or resetting a live
machine. Review new states and inputs in the HTML matrix. Unclassified pairs,
conflicting classifications and invalid entry points fail verification.

## Desktop capsule acceptance checks

Use a direct desktop app-shell release with a usable download source.
Run the silent cases with automatic downloads enabled. Check the header
with no other windows covering it first.

| Scenario                     | Expected result                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Silent discovery             | At `notify`, no update button, popover or dialog appears.                                                                                                                     |
| Manual offer becomes silent  | If preflight changes only the strategy, recheck automatic download preference and eligibility. Start once if allowed. A changed package needs fresh consent.                  |
| Transfer and verification    | Once the download starts, the capsule displays progress, then verification. Details stay closed until requested.                                                              |
| Network retries exhausted    | The capsule shows an error. Open details and retry once. The transfer resumes without opening the full-page flow. Integrity failures retain their existing security handling. |
| Ready                        | The capsule offers restart. After installation the completion banner follows its existing lifetime.                                                                           |
| Automatic downloads disabled | The silent offer remains available for manual download. Seamless transfers stay hidden.                                                                                       |
| User starts a download       | Close the preview. If the capsule is usable after the preview exits, leave details closed. If settings still covers the header, show one fallback details dialog.             |
| User requests details        | Open the capsule or use the same fallback if covered. Never present details over a lock screen or protected overlay.                                                          |

`HeaderSurface` controls visibility. The existing `Capsule` rule selects
progress, error and restart controls. These checks do not change the transfer
or installation policy. Force, store and manual-install flows keep their own UI.

## Generate and review

Run from the App root with Node, Java 17, Kotlin, Swift, Git and the normal immutable Yarn
install. The first command downloads and checks the pinned TLC jar, verifies
the committed TypeScript and writes the offline reviews. CI uploads both
reports as `UpdatePolicy-review`.

```sh
formal=packages/shared/src/appUpdate/formal
bash "$formal/verify-tla.sh"
bash "$formal/policy.sh" generate
bash "$formal/policy.sh" check
bash "$formal/policy.sh" verify
```

Commit only the TypeScript sources from `generated/`. The wrapper builds both
JSON tables in a temporary directory and removes them on exit. `check` and
`verify` compare the TypeScript byte for byte without updating it.

The reports are `StartupPolicy.html` and `UpdatePolicy.html` in `node_modules/.cache/update-policy/`.
Set `UPDATE_POLICY_REPORT` to change that directory. For a comparison set
`UPDATE_POLICY_BASELINE` to an older file also named UpdatePolicy.tla, or set
`UPDATE_POLICY_GIT_BASE` to a Git revision such as `HEAD~1`.
Use `policy.sh inspect` to preview changes before generation. The `verify` command
runs the runtime model and replays the same transition traces in TypeScript, Swift and Kotlin. Finite rules, the owner and the RPC bridge run in TypeScript only.
Run `yarn install --immutable` at the repository root to install the pinned
`@onekeyfe/tla-decision-codegen` CLI. Local verification requires Java, Swift
and Kotlin. For offline work, set `TLA2TOOLS_JAR` to the pinned v1.7.4 jar
when running `policy.sh`. No SDK upgrade or native build is needed.

The post-action fault traces for UpdatePolicy exceed the generator's 4 MiB
limit for one TLC output file. Until the CLI supports batching, `verify-replay.mjs`
uses the pinned package's verification functions. It partitions only initial
states and keeps every command, outcome, recovery mapping and fault cut.
The verifier checks the combined traces against the full state and command
domain before comparing the three implementations. Run `policy.sh verify`
when upgrading the generator to check this integration.

The default 全流程图 shows the triggering input on the left and one outgoing
line per allowed result on the right. Each line shows the decision in the
committed state. A terminal state can represent success or failure. Search
by event to highlight its path alongside the other outcomes. Follow a purple
action to its branches, or use 拓扑图 for a global state map.
Open 流转规则 to see the
evaluated decision, allowed action results and recovery behavior. Select
a result to follow it in the committed state. Use 推演 to explore a reachable
history with interruptions. In 命令矩阵, `⊘` identifies a declared wait, `×` a rejected
command and `↗` an independent entry. Select the entry to inspect its starting
rule. Amber cells in `inspect` need a decision before `verify` can pass.
Labels at the end of the TLA+ file are display-only comments.

## Runtime ownership

[policy.ts](../policy.ts) translates persisted wire values and evidence into
pure generated decisions. The background service owns the persisted update
snapshot and pending install task. Foreground and background can inhabit
different JS heaps. UI retains callbacks while BG owns command sessions. Keep the existing
mutex, budgets, cancellation and native admission checks around each effect.

[useDownloadPackage](../../../../kit/src/components/AppUpdate/useDownloadPackage.tsx)
holds the foreground download mutex and sends a single `Transfer` command
to a new BG Machine through the generated command bridge. It runs through publication, pause, recovery or failure. The
background status and receipt remain the checkpoint for the next launch.
The generated command binding requires all reachable transfer handlers
and captures them before any I/O. Publishing Ready ends this transaction.
DispatchReady belongs to a later handoff. UI entry points send a manual
retry intent. ReadTransfer checks the live receipt and reports evidence for
signature fetch, signature verification, package verification or a new download.

Full-only handlers cannot report an incremental receipt or missing diff.
A failed preparation must recheck the package before publication.

The service calls `runFromSnapshot(Recovery, RetryDue)` on foreground resume
and timer expiry. The machine reads the retry budget and uses the same receipt
routes as a manual retry. A timer can offer a verification stage by name
and an opaque ID. The foreground waits for the previous transfer and claims
the offer inside the download mutex. The background rechecks the snapshot,
cooldown and controls under the target mutex before charging once. A rejected
claim leaves the budget intact. A full download reset is charged only after
publishing Notify. Losing an offer on restart leaves the receipt available
for a fresh decision. Recovery and Ready share release identity checks.
`Recovery + PackageLost` decides whether to start again or wait for user
input. The service checks snapshot ownership before cleanup and publication.
If renewal replaces or withdraws a diff, ClearOldDownload must succeed before
the new request runs.

The Transport command bounds each request to six attempts. An expired link
can start one Renew command with up to four attempts. The generated
`subcommand` binding maps each child exit event to a parent result.
`runCommandResult` and `runSnapshotResult` retain the committed state and
the event that led there. A superseded request stops without cancelling its
replacement. Only explicit cancellation triggers CancelAttempt. The host supplies the
request, cancellation, backoff, offline wait and shared budget. A renewal
returns to the original operation, including signature verification.
The host owns scheduling, UI and installation. Outside this transaction the
app continues to use projections.
A numeric generated ordinal must never enter storage or an IPC payload.

### Transfer action results

Transfer actions declare their success results and the four shared failures
in `TransferRow`. RecordFailure and CancelAttempt settle the command without
recursively scheduling more failure handling. `Rejected` covers denied admission or
validation. `ActionFailed` covers host failures without a retry path.
`Cancelled` pauses. `Transient` waits at the corresponding retry boundary.
A changed owner returns `Superseded` where applicable. Only package absence
during verification with an incremental receipt can emit `DiffMissing`.
`DisableDiff` reports `Marked` only after the service checks the attempt,
target and receipt under its mutex, clears once and publishes recovery.
A stale report yields Superseded. A failed cleanup leaves the receipt intact. The SDK adapter
maps exceptions to results. The generated runtime rejects an out-of-contract
return even if the host reports success.

| Decision | Execution and evidence |
| --- | --- |
| Assess → Compare → Channel | ServiceAppUpdate checks freshness, an explicit empty release set with an active custom bundle, shell-first comparison, frozen targets and boot quarantine. An absent or malformed version alone cannot trigger rollback. |
| Mode → Preference → Offer / Forced / Store / OptIn | Both discovery and initial UI use the same release policy. AppUpdateForeground presents a view after unlock. A displayed prompt is not consent. Accept, Cancel and AutoEnabled are later commands. Forced prompts ignore Cancel. Direct downloads exclude stores. |
| Transfer → Artifact / SignatureFile / SignatureCheck / Package | A fresh command reads artifact eligibility. A resume must match the recorded stage or its failure under the background mutex. |
| Artifact → Downloading | The foreground hook calls BundleUpdate.downloadBundle or AppUpdate.downloadPackage. The returned artifact may differ from the requested one. A download receipt is not a verification result. |
| SignatureFile → SignatureCheck → Package | Bundle downloadBundleASC validates inline signature parameters. verifyBundleASC handles verification, reconstruction and host fallback. verifyBundle checks the package. Shell adapters use downloadASC, verifyASC and verifyPackage. The hook keeps its mutex across the chain and waits for native settlement after timeouts. |
| FullOnly / Renew / Recovery | Only PACKAGE_MISSING at a bundle verification stage with diff evidence sets the JS session marker keyed by target and digests. Clear obsolete bytes and consult the retry budget. Remove withdrawn diff fields on URL refresh. Never retry a rejected signature as a missing package. |
| Prepare → Ready / Queue / Cold | Desktop preparation can be unavailable or denied. Manual and forced direct installs require user action. A new seamless task yields. Rollbacks wait for startup. Store handoff opens an external destination. |
| StartupCheck → Missing / Gate | servicePendingInstallTask reconciles prelaunch, build identity, expiry, backoff and missing older bundles. Before handoff it checks durable task identity, revision, running attempt and boot quarantine. UI callbacks independently re-read the live receipt and cannot downgrade. |
| Confirm → Restart / Deferred / Completion | A switch can terminate the process. An installer return, a prepared quit handler and a five-second healthy signal do not prove activation. Inspect the next launch. A failed restart can require only a restart. A confirmed rollback quarantines the failed target. |
| Completion → AwaitUnlock / Completed | Keep an unconsumed receipt while locked. Auto and rollback flows skip the changelog. An eligible desktop shell uses its banner. Serialize competing manual and forced changelog requests. |

## Decisions and actions

The command graph orders effects and consumes their outcomes. MachineRules
takes finite observations for decisions needed between commands and by UI
readers. The generated TypeScript Machine exposes these as typed, synchronous
rules. Pass observations such as the persisted status, receipt validity and
target identity. Keep retry, fallback, checkpoint admission and action selection
in UpdatePolicy.tla. Use Machine.act to bind each selected label to a callback.
Keep the latest attempt and target checks inside the lock that performs the
write. A successful rule evaluation does not reserve a write.

The offline review lists the combinations under 决策条件. Verification replays
each generated rule against its TLC table. This checks translation. Regression
tests in ../policy.test.ts assert independent expectations for high-risk cases.
Only the App TypeScript target uses these rules.

## Host-only work and limits

- The [SDK fallback model](https://github.com/OneKeyHQ/app-modules/blob/88fb3e0df8a5ec2e147b8473ab092bd957325e5a/native-modules/react-native-bundle-update/formal/BundleFallback.tla)
  checks decisions inside an opaque SDK call. Transport failures can use a
  session marker. Reconstruction fallback requires a durable descriptor.
  JS cannot observe every intermediate step or issue a second fallback.
- Mobile native startup and the Electron main process own prelaunch selection,
  validation, repeated boot failure and recovery when JS cannot start. Hosts
  also own trusted verification, writes, locks and OS handoff. APK methods
  are for Android direct distribution only. Desktop package availability
  has more states than mobile. A false installer result cannot distinguish
  busy, cancelled and disallowed.
- TLC models abstract outcomes and finite evidence. It cannot prove host I/O,
  process-wide atomicity, platform-specific retry classification or a successful
  restart. Validate those separately on packaged apps and devices.
