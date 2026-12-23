import Policy

open OTA Lean

def quoteStatus (s : Status) := (toJson s).compress
def name (s : Status) := (quoteStatus s).replace "\"" ""
def ts (s : Status) := "EAppUpdateStatus." ++ name s
def join (f : Status → String) (xs : List Status) := String.intercalate ", " (xs.map f)
def rows (f : Status → String) := String.intercalate "\n" (states.map f)
def onlyVerified := states.flatMap fun s =>
  (states.filter fun t => canCommit s t true && !canCommit s t false).map (s, ·)

def classes := [
  ("IN_FLIGHT", "InFlightStatuses", states.filter inFlight),
  ("FAILED", "FailedStatuses", failures),
  ("TERMINAL", "TerminalStatuses", terminal),
  ("RECOVERY", "RecoveryDestinations", recoveryDestinations),
  ("DOWNLOAD_ENTRY", "DownloadEntryStatuses", downloadEntries)]

def tsMap (label : String) (f : Status → Option Status) :=
  "export const " ++ label ++ ": Readonly<Partial<Record<EAppUpdateStatus,EAppUpdateStatus>>> = {\n" ++
    String.join (states.map fun s => match f s with
      | some t => "[" ++ ts s ++ "]: " ++ ts t ++ ",\n"
      | none => "") ++ "};\n"

def typescript :=
  "// Generated from formal/Policy.lean. Run formal/generate.sh --write.\n" ++
  "export enum EAppUpdateStatus {\n" ++
  rows (fun s => name s ++ " = " ++ quoteStatus s ++ ",") ++ "\n}\n" ++
  String.join (classes.map fun (label, _, xs) =>
    "export const APP_UPDATE_" ++ label ++ "_STATUSES: ReadonlySet<EAppUpdateStatus> = new Set([" ++ join ts xs ++ "]);\n") ++
  "export const APP_UPDATE_ALLOWED_TRANSITIONS: Readonly<Record<EAppUpdateStatus, ReadonlySet<EAppUpdateStatus>>> = {\n" ++
  rows (fun s => "[" ++ ts s ++ "]: new Set([" ++ join ts (targets s) ++ "]),") ++ "\n};\n" ++
  tsMap "APP_UPDATE_TIMEOUT" timeouts ++ tsMap "APP_UPDATE_CANCEL" cancel ++
  "export const MAX_FAILED_RECOVERY_RETRY = " ++ toString retryLimit ++ ";\n" ++
  "export function canRetryAppUpdate(used: number) {return used < MAX_FAILED_RECOVERY_RETRY;}\n" ++
  "export function isLegalAppUpdateTransition(from:EAppUpdateStatus,to:EAppUpdateStatus) {return APP_UPDATE_ALLOWED_TRANSITIONS[from]?.has(to) ?? false;}\n" ++
  "export function canCommitAppUpdate(from:EAppUpdateStatus,to:EAppUpdateStatus,verified:boolean) {\n" ++
  String.join (onlyVerified.map fun (s,t) => "if(from === " ++ ts s ++ " && to === " ++ ts t ++ ") return verified;\n") ++
  "return isLegalAppUpdateTransition(from,to);}\n"

def tlaMap (label : String) (f : Status → Option Status) :=
  label ++ "(s) == CASE " ++ String.intercalate "\n    [] " (states.filterMap fun s =>
    (f s).map fun t => "s = " ++ quoteStatus s ++ " -> " ++ quoteStatus t) ++
  "\n    [] OTHER -> \"invalid\"\n"

def tla :=
  "---- MODULE UpdatePolicy ----\n\\* Generated from Policy.lean. Run generate.sh --write.\nEXTENDS Naturals\n" ++
  "UpdateStatuses == {" ++ join quoteStatus states ++ "}\n" ++
  String.join (classes.map fun (_, label, xs) => label ++ " == {" ++ join quoteStatus xs ++ "}\n") ++
  "Targets(s) == CASE " ++ String.intercalate "\n    [] " (states.map fun s =>
    "s = " ++ quoteStatus s ++ " -> {" ++ join quoteStatus (targets s) ++ "}") ++
  "\n    [] OTHER -> {}\n" ++ tlaMap "TimeoutTarget" timeouts ++ tlaMap "CancelTarget" cancel ++
  "RetryLimit == " ++ toString retryLimit ++ "\nCanRetry(n) == n < RetryLimit\n" ++
  "Commit(s, t, verified) ==\n    IF t \\in Targets(s)" ++
  String.join (onlyVerified.map fun (s,t) => "\n       /\\ (verified \\/ s /= " ++ quoteStatus s ++ " \\/ t /= " ++ quoteStatus t ++ ")") ++
  "\n    THEN t ELSE \"invalid\"\n====\n"

-- Evaluate the policy directly for both values of the verification fact.
def oracle := Json.mkObj [
  ("states", toJson states),
  ("groups", toJson classes),
  ("rows", toJson (states.map fun s => Json.mkObj [
    ("from", toJson s), ("timeout", toJson (timeouts s)), ("cancel", toJson (cancel s)),
    ("unverified", toJson (states.filter fun t => canCommit s t false)),
    ("verified", toJson (states.filter fun t => canCommit s t true))])),
  ("retry", toJson ((List.range (retryLimit + 2)).map canRetry))]

def main (args : List String) : IO Unit := do
  let [out] := args | throw (IO.userError "Expected output directory")
  let dir := System.FilePath.mk out
  IO.FS.writeFile (dir / "stateMachine.generated.ts") typescript
  IO.FS.writeFile (dir / "UpdatePolicy.tla") tla
  IO.FS.writeFile (dir / "oracle.json") oracle.compress
