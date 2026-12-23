# App update state machine

Edit `Policy.lean` for changes to the status vocabulary, class membership,
permitted transitions, ready publication gate, timeout and cancellation targets
or failed-recovery retry budget. With dependencies installed, Java 17, Node 24
and Lean 4.24.0 on PATH, run from this directory:

```sh
bash generate.sh --write
bash verify-tla.sh
```

Commit `../stateMachine.generated.ts` and `UpdatePolicy.tla` with the policy.
Nothing in the App loads Lean or TLC. The two services use `appUpdateState.ts`
for persistence. The ordinary writer checks the transition inside the atom
updater. The verified writer also rechecks the downloaded release identity.
The caller still owns package verification. Both JS heaps use the same
compiled policy. The policy has no mutable retry counters or shared resources.

## What CI checks

- Lean proves properties of the pure policy and generates the two artifacts.
  CI regenerates both and rejects drift. The generator also evaluates Lean
  directly to produce temporary expected results.
- `check-parity.mjs` executes the TypeScript and builds a one-state TLC
  invariant against those results. It checks all 14 × 14 × 2 transitions,
  the status groups, cancellation and timeout mappings, and retry boundaries.
- `UpdateModule.tla` supplies workers, disk, locks, crashes and scheduling.
  Every modeled status assignment calls `Commit`. `PolicyConformance` also
  checks all steps independently, including any future direct assignments.
  Safety uses two workers and two versions. Liveness uses two workers and
  one version under the fairness assumptions in `Spec`.
- `notify` ends in-flight recovery but still invites user action. It belongs
  to `RecoveryDestinations` and is excluded from `TerminalStatuses`.

The model abstracts error classification and per-target automatic recovery.
A restart resets the volatile counter. Manual attempts, pending-install
budgets, quarantine lifetimes, the actual timer durations and platform
verification are separate concerns. Changes to these adapters need tests and
may require a model update even when the generated table is unchanged.
