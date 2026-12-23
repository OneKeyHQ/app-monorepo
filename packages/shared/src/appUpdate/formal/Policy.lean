import Lean

namespace OTA

inductive Status where
  | notify | downloadPackage | downloadPackageFailed | downloadASC | downloadASCFailed
  | verifyASC | verifyASCFailed | verifyPackage | verifyPackageFailed | ready
  | failed | done | manualInstall | updateIncomplete
  deriving DecidableEq, Repr, Lean.ToJson

open Status

def states : List Status :=
  [notify, downloadPackage, downloadPackageFailed, downloadASC, downloadASCFailed,
   verifyASC, verifyASCFailed, verifyPackage, verifyPackageFailed, ready, failed,
   done, manualInstall, updateIncomplete]

def timeouts : Status → Option Status
  | downloadPackage => some downloadPackageFailed
  | downloadASC => some downloadASCFailed
  | verifyASC => some verifyASCFailed
  | verifyPackage => some verifyPackageFailed
  | _ => none

def inFlight (s : Status) := (timeouts s).isSome
def failures := [downloadPackageFailed, downloadASCFailed, verifyASCFailed,
                 verifyPackageFailed, failed, updateIncomplete]
def terminal := [done, ready, manualInstall] ++ failures
-- notify releases the worker but can still prompt the user.
def recoveryDestinations := notify :: terminal
def downloadEntries := [notify, done, downloadPackage] ++ failures

def targets (s : Status) : List Status :=
  let common := [s, notify, done, manualInstall, updateIncomplete]
  let start := if downloadEntries.contains s then [downloadPackage] else []
  let forward := match s with
    | downloadPackage | downloadASCFailed => [downloadASC]
    | downloadASC | verifyASCFailed => [verifyASC]
    | verifyASC | verifyPackageFailed => [verifyPackage]
    | verifyPackage => [failed, ready]
    | ready => [verifyPackageFailed, failed]
    | manualInstall => [verifyPackageFailed]
    | _ => []
  (common ++ start ++ (timeouts s).toList ++ forward).eraseDups

def canCommit (s t : Status) (verified : Bool) : Bool :=
  (targets s).contains t && (t != ready || s == ready || verified)

def cancel (s : Status) : Option Status := if inFlight s then some notify else none

def retryLimit : Nat := 3
def canRetry (used : Nat) : Bool := used < retryLimit

theorem complete (s : Status) : s ∈ states := by cases s <;> decide
theorem unique : states.Nodup := by decide
theorem ready_requires_verification (s : Status) (v : Bool)
    (h : canCommit s ready v = true) : s = ready ∨ (s = verifyPackage ∧ v = true) := by
  cases s <;> cases v <;> first | exact (by decide) | contradiction
theorem verified_can_publish : canCommit verifyPackage ready true = true := by decide
theorem classes (s : Status) : inFlight s = !(recoveryDestinations.contains s) := by
  cases s <;> decide
theorem timeout_recovers (s : Status) :
    inFlight s = true → ∃ t ∈ failures, timeouts s = some t ∧ canCommit s t false = true := by
  cases s <;> simp [inFlight, timeouts, failures] <;> decide
theorem cancel_recovers (s : Status) :
    inFlight s = true → cancel s = some notify ∧ canCommit s notify false = true := by
  cases s <;> decide
theorem retry_bounded (n : Nat) (h : canRetry n = true) : n + 1 ≤ retryLimit := by
  simp [canRetry] at h
  omega
end OTA
