---------------------------- MODULE UpdatePolicy ----------------------------
EXTENDS TLC, Naturals, Sequences
Start == "Assess"
InitialStates == {Start,"Cold","Gate","Restart","RetryDownload","CheckLater","Launch","Recovery","Store","ForcedStore","Ready","AwaitUnlock","Confirm","OptIn","Offer","Forced","Pending"}
Wait(s) == <<s,"None">>
Stop == Wait("Stopped")
Select == <<"Artifact","ReadArtifact">>
Enqueue == <<"Recovery","RequestTransfer">>
Download == <<"Downloading","DownloadFull">>
Delta == <<"Downloading","DownloadDiff">>
Fetch == <<"SignatureFile","FetchSignature">>
Verify == <<"SignatureCheck","VerifySignature">>
CheckArchive == <<"Package","CheckPackage">>
Recover == Wait("Recovery")
MissingDiff == <<"FullOnly","DisableDiff">>
Builtin == <<"Builtin","QueueBuiltin">>
Gate == <<"Gate","CheckGate">>
StartupCheck == <<"StartupCheck","ReadStartup">>
Inspect == <<"Confirm","InspectActivation">>
Finish == <<"Completion","Finalize">>
Isolate == <<"Stopped","Quarantine">>
Queue == <<"Queue","QueueTarget">>
Row(s, producers, edges) == [at |-> s, from |-> producers, on |-> edges]
Input(s, edges) == Row(s, {}, edges)

\* Read one revision. A fresh explicit zero count and active custom bundle
\* precede the ordinary shell-first comparison. Missing version alone is inert.
Assessment == {
  Input("Recovery", [Check |-> Builtin]),
  Input(Start, [Check |-> <<Start,"ReadRelease">>, Startup |-> StartupCheck]),
  Row(Start, {"ReadRelease"}, [Offline |-> <<"CheckOffline","HandleCheckOffline">>, Compare |-> <<"Compare","AssessTarget">>,
       Stale |-> Stop]),
  Row("CheckOffline", {"HandleCheckOffline"}, [
    WaitRetry |-> Wait("CheckLater"), ShowDetails |-> <<"Stopped","ShowUpdateDetails">>,
    PromptRetry |-> <<"Stopped","ShowCheckRetry">>]),
  Input("CheckLater", [RetryDue |-> <<Start,"ReadRelease">>, Cancel |-> Stop]),
  Row("Compare", {"AssessTarget"}, [
    ShellNewer |-> <<"Channel","ReadChannel">>, BundleNewer |-> <<"Mode","ReadMode">>,
    BundleOlder |-> Enqueue, ActiveTransfer |-> <<"Stopped","ShowUpdateDetails">>,
    UpToDate |-> <<"Stopped","ShowUpToDate">>, NoChange |-> Stop]),
  Row("Channel", {"ReadChannel"}, [
    Direct |-> <<"Mode","ReadMode">>, Store |-> <<"Store","ShowStore">>,
    ForcedStore |-> <<"ForcedStore","ShowForcedStore">>]),
  Row("Mode", {"ReadMode"}, [
    Manual |-> <<"Offer","ShowOffer">>,
    Force |-> <<"Forced","ShowForced">>, Silent |-> <<"Preference","ReadPreference">>,
    Seamless |-> <<"Preference","ReadPreference">>]),
  Row("Preference", {"ReadPreference"}, [
    Offline |-> <<"CheckOffline","HandleCheckOffline">>,
    AutoOff |-> <<"OptIn","ShowOptIn">>, Enabled |-> Enqueue,
    ShowDetails |-> <<"Stopped","ShowUpdateDetails">>, Rejected |-> Stop]),
  Input("OptIn", [Accept |-> Enqueue, AutoEnabled |-> Enqueue, Cancel |-> Stop]),
  Input("Offer", [Accept |-> Enqueue, Cancel |-> <<"Stopped","DismissOffer">>]),
  Input("Forced", [Accept |-> Enqueue, Cancel |-> Wait("Forced")]),
  Input("Store", [Accept |-> <<"Store","OpenStore">>, Cancel |-> <<"Stopped","DismissOffer">>]),
  Input("ForcedStore", [Accept |-> <<"ForcedStore","OpenStore">>, Cancel |-> Wait("ForcedStore")])
} \cup {Row(s, {"OpenStore"}, [
            HandedOff |-> Wait(s), Unconfirmed |-> Wait(s), NotStarted |-> Wait(s), Rejected |-> Stop]) :
         s \in {"Store","ForcedStore"}}
  \cup {Input(s, [Startup |-> <<s,"InspectStore">>]) : s \in {"Store","ForcedStore"}}
  \cup {Row(s, {"InspectStore"}, [Active |-> Wait("AwaitUnlock"), Superseded |-> Stop,
         HandedOff |-> Wait(s), NotStarted |-> Wait(s)]) : s \in {"Store","ForcedStore"}}

\* Never overwrite a running handoff. A new target needs a fresh transaction.
Refreshable == {"Offer","Forced","OptIn","Store","ForcedStore","Ready","ManualInstall","Pending","Cold","Gate","Incomplete"}
Reviewable == Refreshable \cup {"RetryDownload","RetryFetch","RetryVerify","RetryPackage",
                               "Paused","Deferred","RetryTask","Restart","CheckLater","Recovery"}
Reentry == {"Paused","CheckLater","Recovery"}
Refresh == {Input(s, [Refresh |-> <<s,"ReadRevision">>]) : s \in Reviewable \ {"Offer"}}
  \cup {Input("Offer",[Refresh |-> <<"Offer","ReadPrompt">>]),
         Row("Offer",{"ReadPrompt"},[Unchanged |-> <<"Offer","ShowOffer">>, Replaced |-> Stop])}
  \cup {Input(s, [Withdraw |-> <<"Stopped","Retire">>]) : s \in Refreshable}
  \* A withdrawal without current evidence must not remove an installed target.
  \cup {Input(s, [Withdraw |-> <<s,"ReadRevision">>]) : s \in {"Restart","CheckLater"}}
  \cup {Input("Confirm", [Refresh |-> Inspect])}
  \cup {Input(s, [AutoEnabled |-> <<s,"ReadReentry">>]) : s \in {"Paused","CheckLater"}}
  \cup {Input(s, [Accept |-> <<s,"ReadReentry">>]) : s \in {"CheckLater","Recovery"}}
  \cup {Row(s, {"ReadReentry"}, [Eligible |-> <<"Recovery","ClaimReentry">>,
           Ineligible |-> Wait(s), Superseded |-> Stop, ActionFailed |-> Stop]) : s \in Reentry}
  \cup {Row(s, {"ReadRevision"}, [
     ActionFailed |-> Stop, Stale |-> Wait(s), Unchanged |-> Wait(s), InProgress |-> Wait(s),
     Replaced |-> <<"Stopped","Retire">>, Withdrawn |-> <<"Stopped","Retire">>,
     PolicyChanged |-> <<"Stopped","Retire">>, BootFailed |-> Isolate]) : s \in Reviewable \ {"Offer"}}

\* Bundle download and verification are composite host operations.
\* Only PACKAGE_MISSING with diff evidence permits JS to mark a full-only retry.
\* Every transfer action reports an explicit failure. No host exception is
\* evidence of a successful effect. Retry only at the appropriate boundary.
Fail == <<"Failing","RecordFailure">>
Pause == <<"Pausing","CancelAttempt">>
Reconcile == <<"Reconciling","ReconcileMissing">>
TransferRow(s, producers, retry, results) ==
  Row(s, producers, [ActionFailed |-> Fail, Rejected |-> Fail,
                     Cancelled |-> Pause, Transient |-> <<retry,"RecordFailure">>] @@ results)
Preflight(s, op, results) ==
  Row(s, {op}, [ActionFailed |-> Stop, Rejected |-> Stop, Cancelled |-> Stop,
                Transient |-> Wait("CheckLater")] @@ results)
Settlement == {Row(s, {"RecordFailure"}, [
    Recorded |-> IF s = "Failing" THEN Stop ELSE Wait(s),
    ActionFailed |-> Stop, Rejected |-> Stop, Cancelled |-> Stop, Transient |-> Stop]) :
    s \in {"Failing","CheckLater","RetryDownload","RetryFetch","RetryVerify","RetryPackage"}}
ReceiptStages == [RetryFetchOnly |-> "RetryFetch", RetrySignature |-> "RetryVerify", RetryArchive |-> "RetryPackage"]
ReceiptRoutes(action) == [e \in DOMAIN ReceiptStages |-> <<ReceiptStages[e],action>>]
RestoredStage == [RetryFetch |-> Fetch, RetryVerify |-> Verify, RetryPackage |-> CheckArchive]
Delivery == {
  Input(Start, [Transfer |-> <<"Transfer","ReadTransfer">>]),
  Preflight("Transfer", "ReadTransfer", [
    BeginDownload |-> Select, ResumeFetch |-> Fetch, ResumeVerify |-> Verify, ResumePackage |-> CheckArchive,
    InvalidReceipt |-> <<"Transfer","ResetRetry">>, Superseded |-> Stop] @@ ReceiptRoutes("KeepRetry")),
  Preflight("Transfer", "ResetRetry", [Rechecked |-> Select, Superseded |-> Stop]),
  Preflight("Artifact", "ReadArtifact", [
    FullOnly |-> Download, DiffEligible |-> Delta]),
  TransferRow("Downloading", {"DownloadFull","InspectFull"}, "RetryDownload", [
    FullDownloaded |-> <<"SignatureFile","FetchFullSignature">>, Superseded |-> Stop]),
  TransferRow("Downloading", {"DownloadDiff","InspectDownload"}, "RetryDownload", [
    FullDownloaded |-> <<"SignatureFile","FetchFullSignature">>, DiffDownloaded |-> Fetch,
    Superseded |-> Stop]),
  TransferRow("SignatureFile", {"FetchFullSignature"}, "RetryFetch", [
    FullFetched |-> <<"SignatureCheck","VerifyFullSignature">>, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("SignatureFile", {"FetchSignature"}, "RetryFetch", [
    Fetched |-> Verify, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("SignatureCheck", {"VerifyFullSignature"}, "RetryVerify", [
    FullSigned |-> <<"Package","CheckFullPackage">>, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("SignatureCheck", {"VerifySignature"}, "RetryVerify", [
    SignatureValid |-> CheckArchive, DiffMissing |-> MissingDiff, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("Package", {"CheckFullPackage"}, "RetryPackage", [
    PackageValid |-> <<"Prepare","PrepareTarget">>, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("Package", {"CheckPackage"}, "RetryPackage", [
    PackageValid |-> <<"Prepare","PrepareTarget">>, DiffMissing |-> MissingDiff, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("FullOnly", {"DisableDiff"}, "CheckLater", [
    Marked |-> Recover, Superseded |-> Stop]),
  TransferRow("Reconciling", {"ReconcileMissing"}, "CheckLater", [
    Reconciled |-> Recover, Unresolved |-> Fail, Superseded |-> Stop]),
  Row("Pausing", {"CancelAttempt"}, [Superseded |-> Stop, Cancelled |-> Wait("Paused"), Transient |-> Stop,
    Rejected |-> Stop, ActionFailed |-> Stop]),
  TransferRow("Prepare", {"PrepareTarget"}, "RetryPackage", [
    Published |-> Wait("Ready"), Superseded |-> Stop]),
  Input("Paused", [Accept |-> Select, Withdraw |-> <<"Stopped","Retire">>]),
  Input("Incomplete", [Accept |-> Select, Cancel |-> Stop]),
  Input("Recovery", [PackageLost |-> <<"Recovery","ReadLossKind">>,
                     RetryDue |-> <<"Recovery","ReadRecoveryBudget">>, Withdraw |-> <<"Stopped","Retire">>]),
  Row("Recovery", {"ReadLossKind"}, [
    Missing |-> <<"Lost","ReadMissingBudget">>, Corrupt |-> <<"Damaged","ReadMissingBudget">>,
    DamagedShell |-> Stop]),
  Row("Lost", {"ReadMissingBudget"}, [
    Available |-> Wait("RetryDownload"), Manual |-> Wait("Incomplete"), LimitReached |-> Wait("Incomplete")]),
  Row("Damaged", {"ReadMissingBudget"}, [
    Available |-> Wait("RetryDownload"), Manual |-> Stop, LimitReached |-> Stop]),
  Row("Freezing", {"Freeze"}, [Frozen |-> Stop, Superseded |-> Stop, ActionFailed |-> Stop]),
  Row("Recovery", {"ReadRecoveryBudget"}, [
    Available |-> <<"Recovery","ReadReceipt">>, Exhausted |-> <<"Freezing","Freeze">>,
    NotDue |-> Recover, Rejected |-> Stop, ActionFailed |-> Stop]),
  Row("Recovery", {"ReadReceipt"}, [
    BeginDownload |-> Wait("RetryDownload"), InvalidReceipt |-> Wait("RetryDownload"),
    Superseded |-> Stop, ActionFailed |-> Stop] @@ ReceiptRoutes("None"))
} \cup {Row(s, {"KeepRetry"}, [
   Rechecked |-> RestoredStage[s], Superseded |-> Stop, Rejected |-> Stop,
   Cancelled |-> Stop, ActionFailed |-> Stop, Transient |-> Stop]) : s \in DOMAIN RestoredStage}
\* Separate transport, task and whole-flow counters. Resume the failed stage.
Retries == [RetryDownload |-> Enqueue, RetryFetch |-> Enqueue, RetryVerify |-> Enqueue,
            RetryPackage |-> Enqueue,
            RetryTask |-> StartupCheck]
RetryRules ==
  {Input(s, [RetryDue |-> <<s,"ReadBudget">>, Withdraw |-> <<"Stopped","Retire">>]) : s \in DOMAIN Retries}
  \cup {Row(s, {"ReadBudget"}, [Available |-> Retries[s], NotDue |-> Wait(s),
         ActionFailed |-> Stop, Exhausted |-> <<"Freezing","Freeze">>, Rejected |-> Stop, BootFailed |-> Isolate]) :
         s \in DOMAIN Retries}

\* AutoOff only suppresses download. Use the pinned mode after preparation.
\* A fresh seamless download yields. Startup may find it already activated.
Installation == {
  Input("Launch", [RestartError |-> Isolate, Startup |-> <<"Launching","ReconcileLaunch">>]),
  Row("Launching", {"ReconcileLaunch","InspectLaunch"}, [
    HandedOff |-> Wait("Confirm"), Deferred |-> Stop]),
  Row("Ready", {"ReadReadyMode"}, [
    Manual |-> <<"Ready","ShowReady">>, Force |-> <<"Ready","ShowForcedReady">>, ManualDesktop |-> Queue,
    Silent |-> Queue, Seamless |-> Queue, Rollback |-> <<"Cold","QueueRollback">>,
    Replaced |-> <<"Stopped","Retire">>]),
  Row("ManualGate", {"CheckManualGate"}, [Allowed |-> <<"Confirm","RevalidateAndApply">>, Busy |-> Wait("Ready"), Rejected |-> Stop]),
  Input("Ready", [InstallNow |-> <<"ManualGate","CheckManualGate">>, DispatchReady |-> <<"Ready","ReadReadyMode">>]),
  Row("Queue", {"QueueTarget","InspectQueue"}, [Stored |-> Wait("Pending"), Rejected |-> Stop]),
  Row("Builtin", {"QueueBuiltin","InspectBuiltin"}, [Stored |-> Wait("Cold"), Rejected |-> Stop]),
  Row("Cold", {"QueueRollback","InspectRollback"}, [Stored |-> Wait("Cold"), Rejected |-> Stop]),
  Input("Pending", [Startup |-> StartupCheck, InstallNow |-> Gate]),
  Row("Confirm",{"ApplyPending"},[
    HandedOff |-> Wait("Confirm"), Busy |-> Wait("Gate"), Cancelled |-> Wait("Deferred"),
    NotStarted |-> Wait("Deferred"), Aligned |-> Wait("AwaitUnlock"),
    RetryScheduled |-> Wait("RetryTask"), Superseded |-> Stop, Rejected |-> Stop]),
  Input("Cold", [Startup |-> StartupCheck, InstallNow |-> Wait("Cold")]),
  Row("LegacyTask", {"MigrateLegacy"}, [Migrated |-> <<"StartupCheck","ReadStartupTask">>, Rejected |-> Stop]),
  Row("StartupCheck", {"ReadStartup"}, [
    BootFailed |-> Isolate, NoTask |-> Stop, LegacyReady |-> <<"LegacyTask","MigrateLegacy">>,
    TaskPresent |-> <<"StartupCheck","ReadStartupTask">>]),
  Row("StartupCheck", {"ReadStartupTask"}, [
    PreApplied |-> Inspect, InvalidTask |-> <<"Stopped","Retire">>,
    Withdrawn |-> <<"Stopped","Retire">>,
    Aligned |-> <<"AwaitUnlock","Acknowledge">>,
    PendingValid |-> <<"Confirm","ApplyPending">>,
    AlreadyTried |-> Wait("Deferred"),
    Running |-> Wait("Deferred"),
    StaleRunning |-> <<"RetryTask","RetryInterrupted">>,
    NotDue |-> <<"RetryTask","LogBackoff">>,
    Expired |-> <<"Stopped","ExpireTask">>,
    BuildChanged |-> <<"Stopped","Retire">>,
    Missing |-> <<"Confirm","ApplyPending">>]),
  Row("Missing", {"ReadRollback"}, [
    OlderCustom |-> <<"Confirm","RestoreBuiltin">>, AlreadyBuiltin |-> <<"Stopped","ClearBuiltin">>,
    OtherTarget |-> Wait("Recovery")]),
  Row("Gate", {"CheckGate"}, [
    Expired |-> <<"Stopped","ExpireTask">>, Allowed |-> <<"Confirm","RevalidateAndApply">>, Busy |-> Wait("Gate"),
    Missing |-> <<"Missing","ReadRollback">>, PackageMissing |-> Wait("Recovery"), Corrupt |-> Wait("Recovery"),
    Withdrawn |-> <<"Stopped","Retire">>, Rejected |-> Stop, BootFailed |-> Isolate]),
  Input("Gate", [Startup |-> StartupCheck, RetryDue |-> Gate, InstallNow |-> Gate]),
  Input("RetryTask", [Startup |-> StartupCheck, InstallNow |-> Gate]),
  Input("Deferred", [Startup |-> StartupCheck, InstallNow |-> Gate, Withdraw |-> <<"Stopped","Retire">>])
}

\* A persisted Allowed never authorizes installation. RevalidateAndApply
\* compares the live revision and platform evidence inside the owner's lock.
Confirmation == {
  Row("Confirm", {"RevalidateAndApply"}, [
    HandedOff |-> Wait("Confirm"), ManualRequired |-> <<"ManualInstall","EnterManual">>,
    NotStarted |-> Wait("Deferred"), Cancelled |-> Wait("Deferred"),
    Withdrawn |-> Stop, Missing |-> Wait("Recovery"), Rejected |-> Stop]),
  Row("Confirm", {"RestoreBuiltin"}, [
    HandedOff |-> Wait("Confirm"), NotStarted |-> Wait("Deferred"), Cancelled |-> Wait("Deferred"),
    Withdrawn |-> Stop, Missing |-> Wait("Recovery"), Rejected |-> Stop]),
  Input("Confirm", [Startup |-> Inspect, RetryDue |-> Inspect, RestartError |-> <<"Restart","NotifyRestartFailure">>]),
  Input("Restart", [InstallNow |-> <<"Confirm","RestartOnly">>, RetryDue |-> <<"Confirm","RestartOnly">>, Startup |-> Inspect]),
  Row("Confirm", {"RestartOnly"}, [HandedOff |-> Wait("Confirm"),
    RestartFailed |-> Wait("Restart"), Withdrawn |-> Stop]),
  Row("Confirm", {"InspectActivation"}, [
    HandedOff |-> Wait("Confirm"), Active |-> <<"AwaitUnlock","Acknowledge">>,
    GraceExpired |-> <<"RetryTask","RetryInterrupted">>, Superseded |-> Stop, Mismatch |-> <<"Stopped","RejectMismatch">>, ReceiptExpired |-> <<"Stopped","ExpireTask">>])
}
\* The foreground consumes the activation receipt only when the app is unlocked.
\* A prepared desktop shell can use its banner even in automatic mode.
CommitCompletion == <<"Committing","CommitCompletion">>
Completion == {
  Row("Completion", {"Finalize"}, [
    Manual |-> <<"Completion","ShowChangelog">>, Force |-> <<"Completion","ShowChangelog">>,
    DesktopPackage |-> <<"Completion","NotifyDesktop">>,
    AlreadySeen |-> CommitCompletion, Rollback |-> CommitCompletion,
    Silent |-> CommitCompletion, Seamless |-> CommitCompletion,
    ActionFailed |-> Stop]),
  Row("Completion", {"ShowChangelog","NotifyDesktop"}, [
    NoticePrepared |-> CommitCompletion, ActionFailed |-> Stop]),
  Row("Committing", {"CommitCompletion"}, [
    Committed |-> Wait("Completed"), Superseded |-> Stop,
    Deferred |-> Wait("AwaitUnlock"), ActionFailed |-> Stop]),
  Input("AwaitUnlock", [Startup |-> Finish, Unlocked |-> Finish])
}
\* The request action is bound to the interrupted operation. Renewing a URL
\* during signature verification must never start a new download.
MaxAttempts == 6
MaxRenewals == 4
Stage(kind,i) == kind \o ToString(i)
RequestAt(kind,i) == <<Stage(kind,i),"RunRequest">>
RenewAt(i) == <<Stage("Renew",i),"RequestLink">>
\* An attempt owns its backoff. Only Elapsed may advance the counter.
\* Fresh requests consume the same budget and cannot renew a second time.
Requests(kind,first) ==
  {Row(Stage(kind,i), {"RunRequest","InspectRequest"}, [
    Succeeded |-> Wait("TransportDone"), Cancelled |-> Stop, ActionFailed |-> Stop, Rejected |-> Stop,
    Transient |-> IF i = MaxAttempts THEN Stop ELSE <<Stage(kind,i),"WaitNetwork">>,
    UrlExpired |-> IF kind = "Fresh" \/ i = MaxAttempts THEN Stop ELSE <<Stage(kind,i),"RenewLink">>]) :
      i \in first..MaxAttempts}
  \cup {Row(Stage(kind,i), {"WaitNetwork"}, [
    Elapsed |-> RequestAt(kind,i+1), ActionFailed |-> Stop, Cancelled |-> Stop]) : i \in first..(MaxAttempts-1)}
Transport == {
  Input(Start, [Transport |-> RequestAt("Request",1), Renew |-> RenewAt(1)])
} \cup Requests("Request",1) \cup Requests("Fresh",2)
  \cup {Row(Stage("Request",i), {"RenewLink"}, [
    Renewed |-> RequestAt("Fresh",i+1), Superseded |-> Stop, ActionFailed |-> Stop, Cancelled |-> Stop]) : i \in 1..(MaxAttempts-1)}
  \cup {Row("Refreshing", {"ClearOldDownload"}, [
    Rechecked |-> Wait("TransportDone"), Superseded |-> Stop, ActionFailed |-> Stop, Cancelled |-> Stop])}
  \cup {Row(Stage("Renew",i), {"RequestLink"}, [
    DiffChanged |-> <<"Refreshing","ClearOldDownload">>, DiffWithdrawn |-> <<"Refreshing","ClearOldDownload">>,
    TargetChanged |-> Stop,
    Renewed |-> Wait("TransportDone"), Cancelled |-> Stop, ActionFailed |-> Stop,
    Transient |-> IF i = MaxRenewals THEN Stop ELSE <<Stage("Renew",i),"WaitLink">>]) : i \in 1..MaxRenewals}
  \cup {Row(Stage("Renew",i), {"WaitLink"}, [
    Elapsed |-> RenewAt(i+1), ActionFailed |-> Stop, Cancelled |-> Stop]) : i \in 1..(MaxRenewals-1)}

Rules == Settlement \cup Transport \cup Completion \cup Assessment \cup Refresh \cup Delivery \cup RetryRules \cup Installation \cup Confirmation
Reads == {"CommitCompletion","ShowChangelog","NotifyDesktop","HandleCheckOffline","MigrateLegacy","ReadPrompt","ReadReentry","RequestLink","RenewLink","WaitNetwork","WaitLink","RecordFailure","CancelAttempt","ReconcileMissing",
          "ReadReceipt","KeepRetry","ResetRetry","FetchFullSignature","VerifyFullSignature","CheckFullPackage",
          "ReadTransfer","Finalize","ReadRelease","AssessTarget","ReadChannel","ReadMode","ReadPreference","ReadRevision",
          "ReadArtifact","DisableDiff","ClearOldDownload","FetchSignature","VerifySignature",
          "CheckPackage","PrepareTarget","ReadRollback","ReadBudget","ReadRecoveryBudget","ReadLossKind","ReadMissingBudget","Freeze",
          "ReadReadyMode","CheckManualGate","CheckGate","ReadStartup","ReadStartupTask","InspectActivation","InspectStore"}
\* UI actions publish idempotent views. Input is delivered on a later turn.
Views == {"DismissOffer","NotifyRestartFailure","RequestTransfer","ShowStore","ShowForcedStore","ShowOffer","ShowForced",
          "ShowOptIn","ShowUpdateDetails","ShowCheckRetry","ShowUpToDate","ShowReady","ShowForcedReady"}
NoResult == Views \cup {"Acknowledge","ClaimReentry","EnterManual","LogBackoff","RetryInterrupted","RejectMismatch","ExpireTask","Quarantine","Retire","ClearBuiltin"}
Checks == [ReconcileLaunch |-> "InspectLaunch", ApplyPending |-> "InspectActivation", DownloadFull |-> "InspectFull", DownloadDiff |-> "InspectDownload",
           RunRequest |-> "InspectRequest", QueueTarget |-> "InspectQueue",
           QueueBuiltin |-> "InspectBuiltin", QueueRollback |-> "InspectRollback",
           RestoreBuiltin |-> "InspectActivation", RestartOnly |-> "InspectActivation",
           RevalidateAndApply |-> "InspectActivation", OpenStore |-> "InspectStore"]
Recovery == [a \in Reads \cup NoResult \cup DOMAIN Checks |-> IF a \in DOMAIN Checks THEN Checks[a] ELSE a]
\* The UI checkpoint is coarser than the in-memory graph. Check each guarded
\* write against its wire status, including re-entry by an older app binary.
Transfers == {"downloadPackage","downloadASC","verifyASC","verifyPackage"}
Broken == {"downloadPackageFailed","downloadASCFailed","verifyASCFailed","verifyPackageFailed"}
Failures == Broken \cup {"failed","updateIncomplete"}
Wire == Transfers \cup Failures \cup {"done","notify","manualInstall","ready"}
Entry == Failures \cup {"done","notify","downloadPackage"}
CheckpointEdges == [
  done |-> {"downloadPackage"}, notify |-> {"downloadPackage"},
  downloadPackage |-> {"downloadPackageFailed","downloadASC"},
  downloadPackageFailed |-> {"downloadPackage"},
  downloadASC |-> {"downloadASCFailed","verifyASC"},
  downloadASCFailed |-> {"downloadASC","downloadPackage"},
  verifyASC |-> {"verifyASCFailed","verifyPackage"},
  verifyASCFailed |-> {"verifyASC","downloadPackage"},
  verifyPackage |-> {"verifyPackageFailed","failed","ready"},
  verifyPackageFailed |-> {"verifyPackage","downloadPackage"},
  ready |-> {"verifyPackageFailed","failed"}, manualInstall |-> {"verifyPackageFailed"},
  failed |-> {"downloadPackage"}, updateIncomplete |-> {"downloadPackage"}]
MayCommit(a,b) == b \in {a,"notify","done","manualInstall","updateIncomplete"} \cup CheckpointEdges[a]
ChecksOnly == Transfers \ {"downloadPackage"}
Checkpoints == {"ready","manualInstall"}
Recoverable == {"downloadASCFailed","verifyASCFailed","verifyPackageFailed"}
Codes == {"NETWORK_ERROR","TIMEOUT","HTTP_ERROR","PACKAGE_MISSING","STORAGE_ERROR","INTEGRITY_FAILED",
  "INCOMPATIBLE","INSTALL_FAILED","INSTALL_LOCATION","CANCELLED","UNKNOWN","INVALID_ARGUMENT","SECURITY_REJECTED"}
InvalidBytes == {"INTEGRITY_FAILED","SECURITY_REJECTED","INCOMPATIBLE"}
Unsafe == InvalidBytes \cup {"PACKAGE_MISSING","INVALID_ARGUMENT"}
Http == {"ordinary","unauthorized","forbidden","timeout","range","rate","server","notImplemented","unsupported"}
TransientCode(c,h) == c \in {"TIMEOUT","NETWORK_ERROR"} \/ (c = "HTTP_ERROR" /\ h \in {"timeout","range","rate","server"})
ReceiptChoice(f) ==
  IF f.status \notin Recoverable THEN "BeginDownload"
  ELSE IF ~f.valid \/ f.unsafe THEN "InvalidReceipt"
  ELSE CASE f.status = "downloadASCFailed" -> "RetryFetchOnly"
         [] f.status = "verifyASCFailed" -> "RetrySignature"
         [] OTHER -> IF f.retryable THEN "RetryArchive" ELSE "InvalidReceipt"
RecoveryChoice(f) ==
  IF f.status \notin Failures \/ (~f.timer /\ (f.status \notin Broken \/ f.exhausted)) \/ ~f.retryable THEN "Rejected"
  ELSE IF f.timer /\ f.exhausted THEN "Exhausted"
  ELSE "ReadControl"
\* Keep control reads lazy. An exhausted timer must freeze even when the target is blocked.
VersionReasons == [
  invalid_current_app_version |-> "invalidLocal", invalid_remote_app_version |-> "invalidRemote",
  invalid_current_bundle_version |-> "invalidLocal", remote_app_version_newer |-> "appShellUpdate",
  remote_app_version_older |-> "staleRemote", remote_bundle_version_not_available |-> "none",
  remote_bundle_not_available_rollback_to_builtin |-> "jsBundleRollbackToBuiltin",
  remote_bundle_version_newer |-> "jsBundleUpgrade", remote_bundle_version_older_with_rollback |-> "jsBundleRollback",
  remote_bundle_version_older_without_rollback |-> "staleRemote", remote_matches_current |-> "none"]
ReleaseKinds == {VersionReasons[r]: r \in DOMAIN VersionReasons}
Rollbacks == {"jsBundleRollback","jsBundleRollbackToBuiltin"}
Upgrades == {"appShellUpdate","jsBundleUpgrade"}
TaskPhase == {"pending","running","applied_waiting_verify","failed"}
BusyPhase == {"running","applied_waiting_verify"}
VerifyFailures == {"verifyASCFailed","verifyPackageFailed","failed","updateIncomplete"}
ReleasePlan(f) ==
  IF ~f.update THEN "Keep"
  ELSE IF f.revalidate \/ (f.changed /\ f.status \in {"notify","ready","manualInstall"}) THEN "Replace"
  ELSE IF f.status \in Failures /\ f.repaired THEN
    IF f.status \in VerifyFailures THEN "Replace" ELSE "Reset"
  ELSE IF f.status = "done" THEN "Publish" ELSE "Keep"
INSTANCE DecisionGraph

\* Reviewed idle families. Never default new commands or states to rejection.
Reviewed == Reviewable \cup {Start,"Confirm","AwaitUnlock"}
TransferRetries == (DOMAIN Retries) \ {"RetryTask"}
Prompts == {"OptIn","Offer","Forced","Store","ForcedStore","CheckLater","Incomplete"}
DeliveryWaits == {"Ready","Pending","Cold","Gate","Deferred","RetryTask","Restart"}
LossIgnored == {"RetryDownload","Paused","Incomplete"}
CommandBoundaries ==
  \* The caller must start an independent transaction. No redispatch here.
  RejectCommands({"Launch"}, {"Accept","AutoEnabled","Cancel","Check","DispatchReady","InstallNow","PackageLost",
                   "Refresh","Renew","RetryDue","Transfer","Transport","Unlocked","Withdraw"})
  \cup SeparateCommand(Reviewed \ {Start,"Recovery"}, "Check", Start, "Check")
  \cup UNION {SeparateCommand(Reviewed \ {Start}, e, Start, e) : e \in {"Transfer","Transport","Renew"}}
  \cup SeparateCommand(TransferRetries, "Accept", Start, "Transfer")
  \cup SeparateCommand(Reviewed \ (LossIgnored \cup {"Recovery"}), "PackageLost", "Recovery", "PackageLost")
  \cup SeparateCommand(TransferRetries \cup {"CheckLater","Forced","Offer","OptIn","Recovery","Paused","Incomplete","Ready","ManualInstall"},
                       "Startup", Start, "Startup")
  \* Reject stale callbacks and commands outside their UI or task phase.
  \cup RejectCommands(LossIgnored, {"PackageLost"})
  \cup RejectCommands({Start,"AwaitUnlock"}, {"Refresh","Withdraw"})
  \cup RejectCommands({"Confirm"}, {"Withdraw"})
  \cup RejectCommands(Reviewed \ {"Ready"}, {"DispatchReady"})
  \cup RejectCommands(Reviewed \ {"AwaitUnlock"}, {"Unlocked"})
  \cup RejectCommands(Reviewed \ {"Confirm"}, {"RestartError"})
  \cup RejectCommands(Reviewed \ {"CheckLater","OptIn","Paused"}, {"AutoEnabled"})
  \cup RejectCommands(Reviewed \ Prompts, {"Cancel"})
  \cup RejectCommands(Reviewed \ DeliveryWaits, {"InstallNow"})
  \cup RejectCommands(DeliveryWaits \cup {Start,"Confirm","AwaitUnlock","ManualInstall"}, {"Accept"})
  \cup RejectCommands((Prompts \ {"CheckLater"}) \cup {Start,"Paused","Ready","ManualInstall","Pending","Cold","Deferred","AwaitUnlock"},
                      {"RetryDue"})

WireModes == {"Manual","Force","Silent","Seamless","Unknown"}
ReleaseFacts == [decision:ReleaseKinds,mode:WireModes,store:BOOLEAN,enabled:BOOLEAN]
ReleasePath(f) ==
  LET source == CASE f.decision = "jsBundleRollback" -> "BundleOlder" [] f.decision = "jsBundleUpgrade" -> "BundleNewer"
                  [] f.decision = "appShellUpdate" -> "ShellNewer" [] OTHER -> "NoChange"
      first == Decide("Compare",source)[2]
      channel == IF ~f.store THEN "Direct" ELSE IF f.mode = "Force" THEN "ForcedStore" ELSE "Store"
      second == IF first = "ReadChannel" THEN Decide("Channel",channel)[2] ELSE first
      mode == IF second = "ReadMode" THEN Decide("Mode",f.mode)[2] ELSE second
  IN LET effect == IF f.mode = "Unknown" /\ source # "BundleOlder" THEN "None"
                   ELSE IF mode = "ReadPreference" THEN IF f.enabled THEN Decide("Preference","Enabled")[2] ELSE Decide("Preference","AutoOff")[2] ELSE mode
      IN IF effect = "RequestTransfer" THEN "ReadArtifact" ELSE effect
TaskGateEvent(f) == IF f.conflict THEN "Withdrawn" ELSE IF f.expired THEN "Expired" ELSE IF f.quarantined THEN "BootFailed" ELSE IF f.missing THEN "Missing" ELSE "Allowed"
RollbackChoice(f) == IF ~f.older THEN "OtherTarget" ELSE IF f.alreadyBuiltin THEN "AlreadyBuiltin" ELSE "OlderCustom"
VisibleUI(silent,seamless,ready,manual) == manual \/ (~seamless /\ (~silent \/ ready))
ReceiptSteps == {"none","download","verifyASC","verifyPackage","install"}
VerifyReceiptState(f) ==
  LET integrity == f.code \in {"INTEGRITY_FAILED","SECURITY_REJECTED"}
      location == f.code = "INSTALL_LOCATION"
      downloadFailed == f.status = "downloadPackageFailed" \/ (integrity /\ f.step = "download")
      signatureFailed == integrity /\ f.step = "verifyASC"
      contentFailed == integrity /\ f.step \in {"verifyPackage","install"}
      postVerifyFailed == ~integrity /\ (location \/ f.step = "install")
      downloaded == f.status \in {"downloadASC","downloadASCFailed","verifyASC","verifyASCFailed",
                                  "verifyPackage","verifyPackageFailed","ready"}
                    \/ postVerifyFailed \/ signatureFailed \/ contentFailed
      signed == f.status \in {"verifyPackage","verifyPackageFailed","ready"}
                \/ postVerifyFailed \/ contentFailed
  IN CASE f.status = "manualInstall" -> "done"
     [] f.status # "manualInstall" /\ f.row = "download" ->
       IF downloadFailed THEN IF ~f.retrying \/ integrity THEN "failed" ELSE "processing"
       ELSE IF f.status = "downloadPackage" THEN "processing"
       ELSE IF downloaded THEN "done"
       ELSE "pending"
     [] f.status # "manualInstall" /\ f.row = "signature" ->
       IF signatureFailed THEN "failed"
       ELSE IF f.status \in {"downloadASC","verifyASC"}
            \/ (f.retrying /\ f.status \in {"downloadASCFailed","verifyASCFailed"}) THEN "processing"
       ELSE IF signed THEN "done"
       ELSE "pending"
     [] OTHER ->
       IF contentFailed THEN "failed"
       ELSE IF f.status = "verifyPackage" \/ (f.retrying /\ f.status = "verifyPackageFailed") THEN "processing"
       ELSE IF f.status = "ready" \/ postVerifyFailed THEN "done"
       ELSE "pending"
AutomaticMode(mode) == mode # "Unknown" /\ Decide("Mode",mode)[1] = "Preference"

ManualChoice(status) == IF status = "notify" THEN "Start" ELSE IF status \in Failures \cup {"done"} THEN "Retry" ELSE "Ignore"
Started(status) == status \notin {"notify","done"}

MachineRules == [
  PostUpdateSurface |-> [f \in [standalone:BOOLEAN,panel:BOOLEAN,pushed:BOOLEAN] |->
    IF f.standalone \/ (f.panel /\ f.pushed) THEN "Defer" ELSE IF f.panel THEN "ReadApproval" ELSE "Continue"],
  MissingAdmission |-> [f \in [desktopShell:BOOLEAN] |-> IF f.desktopShell THEN "Admit" ELSE "Report"],
  RequestProbe |-> [f \in [same:BOOLEAN,aborted:BOOLEAN,success:BOOLEAN,failed:BOOLEAN] |-> IF ~f.same THEN "Superseded" ELSE IF f.aborted THEN "Abort" ELSE IF f.failed THEN "Failure" ELSE IF f.success THEN "Succeeded" ELSE "ActionFailed"],
  RetryPath |-> [f \in [timer:BOOLEAN,status:Wire] |-> IF f.timer /\ f.status="downloadPackageFailed" THEN "RetryDownload" ELSE "Recovery"],
  RetryBudget |-> [f \in [boot:BOOLEAN,blocked:BOOLEAN,exhausted:BOOLEAN,retryable:BOOLEAN] |-> IF f.boot THEN "BootFailed" ELSE IF ~f.retryable THEN "Rejected" ELSE IF f.exhausted THEN "Exhausted" ELSE IF f.blocked THEN "NotDue" ELSE "Available"],
  RefreshRevision |-> [f \in [boot:BOOLEAN,same:BOOLEAN,owner:BOOLEAN,active:BOOLEAN,withdrawn:BOOLEAN,changed:BOOLEAN] |-> IF f.boot THEN "BootFailed" ELSE IF ~f.owner THEN "Stale" ELSE IF f.withdrawn THEN "Withdrawn" ELSE IF ~f.same THEN "Replaced" ELSE IF f.changed THEN "PolicyChanged" ELSE IF f.active THEN "InProgress" ELSE "Unchanged"],
  RenewalAccess |-> [f \in [event:{"Stale","Unchanged","InProgress","Replaced","Withdrawn","PolicyChanged","BootFailed","ActionFailed"}] |-> IF f.event="ActionFailed" THEN "Failed" ELSE IF f.event="Unchanged" THEN "Allow" ELSE "Retire"],
  TaskGate |-> [f \in [expired:BOOLEAN,quarantined:BOOLEAN,conflict:BOOLEAN,missing:BOOLEAN] |-> TaskGateEvent(f)],
  TaskProbeError |-> [f \in [code:Codes] |-> IF f.code = "PACKAGE_MISSING" THEN "PackageMissing" ELSE IF f.code \in InvalidBytes THEN "Corrupt" ELSE "Rejected"],
  RollbackEvent |-> [f \in [older:BOOLEAN,alreadyBuiltin:BOOLEAN] |-> RollbackChoice(f)],
  StartupClock |-> [f \in [clock:{"Expired","Failed","Wait","Running","Complete","Interrupted","Mismatch","Recover","Check"}] |->
    CASE f.clock \in {"Expired","Failed"} -> "Expired" [] f.clock="Complete" -> "Aligned"
      [] f.clock="Running" -> "Running" [] f.clock="Recover" -> "StaleRunning"
      [] f.clock="Check" -> "PendingValid" [] OTHER -> "PreApplied"],
  StoreProbe |-> [f \in [same:BOOLEAN,active:BOOLEAN,started:BOOLEAN] |->
    IF ~f.same THEN "Superseded" ELSE IF f.active THEN "Active" ELSE IF f.started THEN "HandedOff" ELSE "NotStarted"],
  DownloadProbe |-> [f \in [same:BOOLEAN,failed:BOOLEAN,receipt:BOOLEAN] |->
    IF ~f.same THEN "Superseded" ELSE IF f.failed THEN "Failure" ELSE IF f.receipt THEN "Downloaded" ELSE "ActionFailed"],
  QueueProbe |-> [f \in [same:BOOLEAN,valid:BOOLEAN] |-> IF f.same /\ f.valid THEN "Stored" ELSE "Rejected"],
  ForegroundHost |-> [f \in [web:BOOLEAN] |-> ~f.web],
  DesktopHost |-> [f \in [desktop:BOOLEAN,store:BOOLEAN] |-> f.desktop /\ ~f.store],
  DesktopCheck |-> [f \in [ready:BOOLEAN,shell:BOOLEAN] |-> IF f.ready /\ f.shell THEN "ReadBuild" ELSE "Skip"],
  DesktopRecovery |-> [f \in [known:BOOLEAN,advanced:BOOLEAN] |-> IF f.known /\ ~f.advanced THEN "Manual" ELSE "Skip"],
  QueueCommit |-> [f \in [result:{"Stored","Rejected","Skipped"},rollback:BOOLEAN] |->
    IF f.result = "Skipped" THEN "Publish"
    ELSE IF Decide(IF f.rollback THEN "Cold" ELSE "Queue",f.result)[1] = "Stopped"
         THEN "Reject" ELSE "Publish"],
  Prepared |-> [f \in [result:{"Published","Rejected","Superseded"}] |->
    IF Decide("Prepare",f.result)[1] = "Ready" THEN "Publish" ELSE "Stop"],
  ReleaseOwner |-> [f \in [current:BOOLEAN] |-> IF f.current THEN "Commit" ELSE "Discard"],
  LaunchSlot |-> [f \in [lease:BOOLEAN,pending:BOOLEAN] |->
    IF ~f.lease THEN "Acquire" ELSE IF f.pending THEN "Wait" ELSE "Skip"],
  InstallerSlot |-> [f \in [ui:BOOLEAN,bg:BOOLEAN,busy:BOOLEAN] |->
    IF f.ui \/ f.bg \/ f.busy THEN "Wait" ELSE "Acquire"],
  InstallOwner |-> [f \in [same:BOOLEAN,ready:BOOLEAN,manual:BOOLEAN,manualPage:BOOLEAN] |->
    f.same /\ IF f.manualPage THEN f.manual ELSE f.ready \/ f.manual],
  ResumeClaim |-> [f \in [claimed:BOOLEAN,cancelled:BOOLEAN] |->
    IF f.claimed /\ ~f.cancelled THEN "Execute" ELSE "Skip"],
  ArtifactOwner |-> [f \in [version:BOOLEAN,digest:BOOLEAN,signature:BOOLEAN] |-> f.version /\ f.digest /\ f.signature],
  ReplaceDiff |-> [f \in [owner:BOOLEAN,metadata:BOOLEAN] |->
    IF ~f.owner THEN "Superseded" ELSE IF f.metadata THEN "Clear" ELSE "Fail"],
  RecoverResult |-> [f \in [same:BOOLEAN,recovered:BOOLEAN] |->
    IF ~f.same THEN "Superseded" ELSE IF f.recovered THEN "Reconciled" ELSE "Unresolved"],
  RecheckResult |-> [f \in [allowed:BOOLEAN,current:BOOLEAN] |-> IF ~f.current THEN "Superseded" ELSE IF f.allowed THEN "Reconcile" ELSE "Keep"],
  CacheRead |-> [f \in [force:BOOLEAN,manual:BOOLEAN,recent:BOOLEAN,cached:BOOLEAN] |->
     IF f.force \/ f.manual \/ ~f.recent \/ ~f.cached THEN "Fetch" ELSE "Reuse"],
  CacheWrite |-> [f \in [valid:BOOLEAN,current:BOOLEAN] |->
     IF ~f.valid THEN "Fallback" ELSE IF f.current THEN "Publish" ELSE "Return"],
  SweepDue |-> [f \in [recent:BOOLEAN] |-> ~f.recent],
  SweepBlocked |-> [f \in [phase:TaskPhase \cup {"absent","unknown"}] |-> f.phase \notin {"absent","failed"}],
  Sweep |-> [f \in [status:Wire,blocked:BOOLEAN,apk:BOOLEAN,android:BOOLEAN] |->
    IF f.blocked THEN "Keep"
    ELSE IF f.apk THEN IF f.android /\ f.status = "done" THEN "Clear" ELSE "Keep"
    ELSE IF f.status \in Transfers \cup {"ready"} THEN "Keep" ELSE "Clear"],
  CheckArtifact |-> [f \in [code:Codes] |-> IF f.code = "PACKAGE_MISSING" THEN "Missing" ELSE IF f.code \in InvalidBytes THEN "Invalidate" ELSE "Keep"],
  DiscardCorrupt |-> [f \in [ready:BOOLEAN,installed:BOOLEAN,same:BOOLEAN,cancelled:BOOLEAN] |->
    f.ready /\ ~f.installed /\ f.same /\ ~f.cancelled],
  RevisionResult |-> [f \in [same:BOOLEAN,locked:BOOLEAN] |-> IF f.same /\ ~f.locked THEN "Unchanged" ELSE "Replaced"],
  PromptOwner |-> [f \in [same:BOOLEAN,locked:BOOLEAN] |-> f.same /\ ~f.locked],
  HandoffTarget |-> [f \in [conflict:BOOLEAN,active:BOOLEAN] |-> f.conflict /\ f.active],
  ReleaseAdmission |-> [f \in [update:BOOLEAN,blocked:BOOLEAN,revalidate:BOOLEAN] |->
    IF f.update /\ ~f.blocked THEN "Update" ELSE IF f.revalidate THEN "Withdraw" ELSE "Keep"],
  FailureTimer |-> [f \in [downloading:BOOLEAN,terminal:BOOLEAN,exhausted:BOOLEAN,retryable:BOOLEAN] |->
    IF f.downloading /\ f.terminal /\ f.exhausted THEN "Freeze"
    ELSE IF f.retryable THEN "Arm" ELSE "Stop"],
  DesktopNotice |-> [f \in [desktop:BOOLEAN,shell:BOOLEAN,forced:BOOLEAN,store:BOOLEAN] |->
    f.desktop /\ f.shell /\ ~f.forced /\ ~f.store],
  QueueWindow |-> [f \in [manual:BOOLEAN,ready:BOOLEAN,valid:BOOLEAN,expired:BOOLEAN] |->
    IF f.manual /\ ((f.ready /\ ~f.valid) \/ f.expired) THEN "Expired" ELSE "Queue"],
  QueueResource |-> [f \in [ready:BOOLEAN,matches:BOOLEAN,shell:BOOLEAN] |->
    IF ~f.ready THEN "Wait" ELSE IF ~f.matches THEN "Missing" ELSE IF f.shell THEN "Shell" ELSE "Bundle"],
  AfterTask |-> [f \in [started:BOOLEAN,cancelled:BOOLEAN,terminal:BOOLEAN,acknowledged:BOOLEAN] |->
    f.started /\ ~f.cancelled /\ ~f.terminal /\ ~f.acknowledged],
  ForegroundOwner |-> [f \in [installed:BOOLEAN,ready:BOOLEAN,owned:BOOLEAN,retired:BOOLEAN,manualExpired:BOOLEAN,control:{"Allow","Freeze","Ignore"}] |->
    IF f.ready /\ ~f.installed /\ (f.control # "Allow" \/ (f.retired /\ ~f.manualExpired) \/ f.owned) THEN "Wait" ELSE "Inspect"],
  NoticeClaim |-> [f \in [same:BOOLEAN,installed:BOOLEAN,seen:BOOLEAN,busy:BOOLEAN] |->
    IF ~f.same \/ ~f.installed THEN "Superseded" ELSE IF f.seen THEN "AlreadySeen"
    ELSE IF f.busy THEN "Deferred" ELSE "Claimed"],
  NoticeAck |-> [f \in [owner:BOOLEAN,presented:BOOLEAN,expired:BOOLEAN] |->
    IF ~f.owner THEN "Superseded" ELSE IF f.expired \/ ~f.presented THEN "Release" ELSE "Record"],
  CompletionMarker |-> [f \in [same:BOOLEAN,installed:BOOLEAN,seen:BOOLEAN] |->
    IF ~f.same \/ ~f.installed THEN "Superseded" ELSE IF f.seen THEN "AlreadySeen" ELSE "Commit"],
  LaunchHost |-> [f \in [host:BOOLEAN] |-> IF f.host THEN "Start" ELSE "Skip"],
  LaunchResult |-> [f \in [restarting:BOOLEAN] |-> IF f.restarting THEN "HandedOff" ELSE "Deferred"],
  CorruptCleanup |-> [f \in [bundle:BOOLEAN,desktop:BOOLEAN,android:BOOLEAN,integrity:BOOLEAN] |->
    IF f.bundle THEN "Bundle" ELSE IF f.desktop /\ f.integrity THEN "Quarantine"
    ELSE IF f.desktop \/ f.android THEN "Package" ELSE "Skip"],
  TaskFinished |-> [f \in [restarting:BOOLEAN] |-> ~f.restarting],
  HandoffResult |-> [f \in [result:{"Busy","HandedOff","NotStarted","Cancelled"}] |->
    IF f.result = "Busy" THEN "Busy" ELSE IF f.result = "HandedOff" THEN "Confirm" ELSE "Defer"],
  HandoffError |-> [f \in [cancelled:BOOLEAN,builtin:BOOLEAN,relaunched:BOOLEAN] |->
    IF f.builtin THEN "Complete" ELSE IF f.relaunched THEN "Restart" ELSE IF f.cancelled THEN "Cancel" ELSE "Fail"],
  CapsuleRecovery |-> [f \in [location:BOOLEAN] |-> IF f.location THEN "Move" ELSE "Retry"],
  RestartProbe |-> [f \in [allowed:BOOLEAN] |-> IF f.allowed THEN "Proceed" ELSE "Busy"],
  AcceptRelease |-> [f \in [kind:ReleaseKinds,desktop:BOOLEAN,compatible:BOOLEAN,store:BOOLEAN] |->
    f.kind \in Rollbacks \cup {"jsBundleUpgrade"} \/ (f.kind = "appShellUpdate" /\ (~f.desktop \/ f.compatible \/ f.store))],
  Discovery |-> [f \in [empty:BOOLEAN,custom:BOOLEAN,revalidate:BOOLEAN,kind:ReleaseKinds,version:BOOLEAN,withdraw:BOOLEAN] |->
    IF f.empty /\ f.custom /\ (~f.revalidate \/ f.kind = "jsBundleRollbackToBuiltin") THEN "Schedule"
    ELSE IF f.empty /\ ~f.custom /\ ~f.revalidate /\ f.withdraw /\ f.kind = "none" THEN "Withdraw"
    ELSE IF f.version THEN "Review" ELSE "Missing"],
  SyncRequest |-> [f \in [due:BOOLEAN,revalidate:BOOLEAN] |-> IF f.revalidate \/ f.due THEN "Fetch" ELSE "Skip"],
  PublishClaim |-> [f \in [step:BOOLEAN,same:BOOLEAN,allowed:BOOLEAN] |-> f.step /\ f.same /\ f.allowed],
  RecoveryStatus |-> [f \in [installed:BOOLEAN,expected:BOOLEAN,postTask:BOOLEAN] |->
    IF f.installed /\ f.postTask THEN "Discard" ELSE IF f.installed THEN "Complete" ELSE IF f.expected THEN "Discard" ELSE "Recover"],
  LegacyQueue |-> [f \in [desktop:BOOLEAN,manual:BOOLEAN,shell:BOOLEAN,store:BOOLEAN,ready:BOOLEAN,validWindow:BOOLEAN] |->
    f.desktop /\ f.manual /\ f.shell /\ ~f.store /\ f.ready /\ f.validWindow],
  TaskLoss |-> [f \in [bundle:BOOLEAN,invalidated:BOOLEAN,duplicate:BOOLEAN,conflict:BOOLEAN] |->
    IF f.conflict \/ (~f.bundle /\ ~f.invalidated) \/ f.duplicate THEN "Skip" ELSE "Charge"],
  CorruptRetry |-> [f \in [same:BOOLEAN,ready:BOOLEAN,auto:BOOLEAN] |-> f.same /\ f.ready /\ f.auto],
  AutoEntry |-> [f \in [recovery:BOOLEAN,force:BOOLEAN] |->
    IF f.recovery THEN "Resume" ELSE IF f.force THEN "Force" ELSE "Check"],
  ConsentProbe |-> [f \in [enabled:BOOLEAN] |-> IF f.enabled THEN "Inspect" ELSE "Ignore"],
  NoticeDisplay |-> [f \in [expired:BOOLEAN,approval:BOOLEAN,locked:BOOLEAN] |->
    IF f.locked THEN "Unlock" ELSE IF f.expired \/ f.approval THEN "Wait" ELSE "Present"],
  DeferredTarget |-> [f \in [present:BOOLEAN,same:BOOLEAN] |-> IF f.present /\ f.same THEN "Continue" ELSE "Skip"],
  AutoConsent |-> [f \in [enabled:BOOLEAN,allowed:BOOLEAN] |-> IF f.enabled /\ f.allowed THEN "Start" ELSE "Ignore"],
  StartupConsent |-> [f \in [unresolved:BOOLEAN,store:BOOLEAN,rollback:BOOLEAN,withdrawn:BOOLEAN] |->
    IF f.unresolved \/ f.store \/ (~f.rollback /\ f.withdrawn) THEN "Retire" ELSE "Continue"],
  ConsentWithdrawn |-> [f \in [manual:BOOLEAN,bundle:BOOLEAN,wasManual:BOOLEAN] |-> f.manual /\ (f.bundle \/ ~f.wasManual)],
  RevisionPlan |-> [f \in [hold:BOOLEAN,preserve:BOOLEAN,relax:BOOLEAN] |->
    IF f.hold /\ f.relax THEN "Relax" ELSE IF f.hold \/ f.preserve THEN "Keep" ELSE "Publish"],
  RevokeQuit |-> [f \in [desktop:BOOLEAN,clear:BOOLEAN,url:BOOLEAN,revoked:BOOLEAN] |-> f.desktop /\ f.clear /\ f.url /\ ~f.revoked],
  ReadyBundleSync |-> [f \in [readyUpgrade:BOOLEAN,update:BOOLEAN,blocked:BOOLEAN,wasForced:BOOLEAN,forced:BOOLEAN,auto:BOOLEAN,empty:BOOLEAN] |->
    IF ~f.readyUpgrade \/ ~f.update \/ f.blocked THEN "Ignore"
    ELSE IF f.forced /\ ~f.wasForced THEN "Promote"
    ELSE IF ~f.forced /\ f.wasForced /\ f.auto /\ f.empty THEN "Restore"
    ELSE "Ignore"],
  AutoPublish |-> [f \in [notify:BOOLEAN,promoted:BOOLEAN,download:BOOLEAN,background:BOOLEAN,forced:BOOLEAN] |->
    IF f.notify /\ f.download THEN "Download"
    ELSE IF (f.notify \/ f.promoted) /\ f.background /\ f.forced THEN "Force"
    ELSE "Ignore"],
  GuardRevision |-> [f \in [same:BOOLEAN] |-> IF f.same THEN "Commit" ELSE "Discard"],
  PublicationResult |-> [f \in [event:{"Stored","Rejected","Manual","Force","Replaced"}] |->
    IF f.event \in {"Manual","Force"} THEN "Skipped" ELSE IF f.event="Stored" THEN "Stored" ELSE "Rejected"],
  PublishFailure |-> [f \in [result:{"Stored","Rejected","Skipped"}] |-> IF f.result="Rejected" THEN "Rejected" ELSE "Superseded"],
  QueueResult |-> [f \in [stored:BOOLEAN] |-> IF f.stored THEN "Stored" ELSE "Rejected"],
  ReleaseResult |-> [f \in [current:BOOLEAN,available:BOOLEAN] |-> IF ~f.current THEN "Stale" ELSE IF ~f.available THEN "Offline" ELSE "Compare"],
  OfferMode |-> [f \in [mode:WireModes] |-> IF f.mode = "Unknown" THEN "Manual" ELSE f.mode],
  PreferenceResult |-> [f \in [enabled:BOOLEAN] |-> IF f.enabled THEN "Enabled" ELSE "AutoOff"],
  ChannelResult |-> [f \in [store:BOOLEAN,force:BOOLEAN] |-> IF ~f.store THEN "Direct" ELSE IF f.force THEN "ForcedStore" ELSE "Store"],
  StartOffer |-> [f \in [shell:BOOLEAN,ready:BOOLEAN,prompted:BOOLEAN,update:BOOLEAN,rollback:BOOLEAN,notify:BOOLEAN,auto:BOOLEAN,retryForce:BOOLEAN] |->
    IF f.prompted \/ (f.ready /\ ~f.retryForce) THEN "NoChange" ELSE IF f.update /\ (~f.auto \/ f.notify) THEN IF f.shell THEN "ShellNewer" ELSE "BundleNewer"
    ELSE IF f.rollback /\ f.notify THEN "BundleOlder" ELSE "NoChange"],
  Release |-> [f \in ReleaseFacts |-> ReleasePath(f)],
  DownloadRelease |-> [f \in ReleaseFacts |-> ReleasePath(f) = "ReadArtifact"],
  IsAuto |-> [f \in [mode:WireModes] |-> AutomaticMode(f.mode)],
  FinalResult |-> [f \in [mode:WireModes,rollback:BOOLEAN,desktopPackage:BOOLEAN,alreadySeen:BOOLEAN] |->
    IF f.rollback THEN "Rollback" ELSE IF f.desktopPackage THEN "DesktopPackage" ELSE IF f.alreadySeen \/ f.mode = "Unknown" THEN "AlreadySeen" ELSE f.mode],
  CompletionAction |-> [f \in [mode:WireModes,rollback:BOOLEAN,desktopPackage:BOOLEAN,alreadySeen:BOOLEAN] |->
    LET event == IF f.rollback THEN "Rollback" ELSE IF f.desktopPackage THEN "DesktopPackage" ELSE IF f.alreadySeen THEN "AlreadySeen" ELSE f.mode
    IN IF event = "Unknown" \/ Decide("Completion",event) = CommitCompletion THEN "None" ELSE Decide("Completion",event)[2]],
  DispatchMode |-> [f \in [decision:ReleaseKinds,manualDesktop:BOOLEAN,mode:WireModes] |->
    IF f.decision = "jsBundleRollback" THEN "Rollback"
    ELSE IF f.decision \notin Upgrades THEN "Replaced"
    ELSE IF f.mode = "Unknown" THEN "Manual"
    ELSE IF f.decision = "appShellUpdate" /\ f.manualDesktop /\ f.mode = "Manual" THEN "ManualDesktop" ELSE f.mode],
  ReadyQueue |-> [f \in [decision:ReleaseKinds,manualDesktop:BOOLEAN,mode:WireModes] |->
    LET mode == IF f.decision = "jsBundleRollback" THEN "Rollback"
                ELSE IF f.decision = "appShellUpdate" /\ f.manualDesktop /\ f.mode = "Manual" THEN "ManualDesktop" ELSE f.mode
    IN f.decision \in Upgrades \cup {"jsBundleRollback"} /\ mode # "Unknown" /\ Decide("Ready",mode)[1] \in {"Queue","Cold"}],
  ActivationResult |-> [f \in [same:BOOLEAN,clock:{"Expired","Failed","Wait","Running","Complete","Interrupted","Mismatch","Recover","Check"}] |->
    IF ~f.same THEN "Superseded" ELSE CASE f.clock="Complete" -> "Active" [] f.clock \in {"Interrupted","Recover"} -> "GraceExpired"
      [] f.clock="Mismatch" -> "Mismatch" [] f.clock="Expired" -> "ReceiptExpired"
      [] f.clock \in {"Wait","Running"} -> "HandedOff" [] OTHER -> "Superseded"],
  TaskExit |-> [f \in [same:BOOLEAN,retry:BOOLEAN] |-> IF ~f.same THEN "Superseded" ELSE IF f.retry THEN "RetryScheduled" ELSE "Rejected"],
  DesktopArtifact |-> [f \in [allowed:BOOLEAN,force:BOOLEAN,changed:BOOLEAN,manualToSilent:BOOLEAN,sameArtifact:BOOLEAN] |->
    IF f.force THEN "Prompt" ELSE IF ~f.allowed THEN "Stop"
    ELSE IF ~f.changed THEN "Continue"
    ELSE IF f.manualToSilent /\ f.sameArtifact THEN "RecheckAuto" ELSE "Stop"],
  PendingEvent |-> [f \in [aligned:BOOLEAN,sameBuild:BOOLEAN,retryDue:BOOLEAN] |->
    IF f.aligned THEN "Aligned" ELSE IF ~f.sameBuild THEN "BuildChanged" ELSE IF ~f.retryDue THEN "NotDue" ELSE "PendingValid"],
  Startup |-> [f \in [aligned:BOOLEAN,sameBuild:BOOLEAN,retryDue:BOOLEAN] |->
    LET event == IF f.aligned THEN "Aligned" ELSE IF ~f.sameBuild THEN "BuildChanged" ELSE IF ~f.retryDue THEN "NotDue" ELSE "PendingValid"
        next == Decide("StartupCheck",event)[1]
    IN CASE next \in {"Completion","AwaitUnlock"} -> "complete" [] next = "Stopped" -> "discard" [] next \in {"Gate","Confirm"} -> "check" [] OTHER -> "wait"],
  MissingBundle |-> [f \in [older:BOOLEAN,alreadyBuiltin:BOOLEAN] |->
    LET next == Decide("Missing",RollbackChoice(f))[1]
    IN CASE next = "Confirm" -> "restore" [] next = "Stopped" -> "clear" [] OTHER -> "recover"],
  CanHandOff |-> [f \in [expired:BOOLEAN,quarantined:BOOLEAN,conflict:BOOLEAN] |->
    Decide("Gate",TaskGateEvent([expired |-> f.expired, quarantined |-> f.quarantined, conflict |-> f.conflict, missing |-> FALSE]))[2] = "RevalidateAndApply"],

  Intent |-> [f \in [same:BOOLEAN,current:BOOLEAN,manual:BOOLEAN] |->
    IF ~f.same \/ ~f.current THEN "Discard" ELSE IF f.manual THEN "Accept" ELSE "AutoEnabled"],
  IncompleteDialog |-> [f \in [same:BOOLEAN,status:Wire,locked:BOOLEAN] |-> f.same /\ f.status \in {"updateIncomplete","verifyPackageFailed"} /\ ~f.locked],
  CompletionCommit |-> [f \in [same:BOOLEAN,installed:BOOLEAN,locked:BOOLEAN,defer:BOOLEAN] |->
    IF ~f.same \/ ~f.installed THEN "Superseded" ELSE IF f.defer THEN "Wait" ELSE IF f.locked THEN "Unlock" ELSE "Commit"],
  RevisionWrite |-> [f \in [same:BOOLEAN,busy:BOOLEAN,owner:BOOLEAN] |->
    IF ~f.same THEN "Stale" ELSE IF f.busy /\ ~f.owner THEN "InProgress" ELSE "Commit"],
  RestartCheckpoint |-> [f \in [retry:BOOLEAN,builtin:BOOLEAN] |->
    IF ~f.retry THEN "Apply" ELSE IF f.builtin THEN "Complete" ELSE "RestartOnly"],
  RestartGate |-> [f \in [desktop:BOOLEAN,forced:BOOLEAN,source:{"Install","Startup","Capsule"}] |->
    IF f.desktop /\ (~f.forced \/ f.source = "Capsule") THEN "Probe" ELSE "Allow"],
  BundleAdmission |-> [f \in [eligible:BOOLEAN,owner:BOOLEAN] |-> IF f.eligible /\ f.owner THEN "Install" ELSE "Reject"],
  Activated |-> [f \in [done:BOOLEAN,app:BOOLEAN,bundle:BOOLEAN,rollback:BOOLEAN,equal:BOOLEAN,newer:BOOLEAN] |->
    ~f.done /\ f.app /\ (~f.bundle \/ f.equal \/ (~f.rollback /\ f.newer))],
  AdmitTransfer |-> [f \in [eligible:BOOLEAN,matching:BOOLEAN,enabled:BOOLEAN] |-> f.eligible /\ f.matching /\ f.enabled],
  ClaimTarget |-> [f \in [eligible:BOOLEAN,matching:BOOLEAN] |-> f.eligible /\ f.matching],
  RenewResult |-> [f \in [changed:BOOLEAN,refreshed:BOOLEAN,error:BOOLEAN,transient:BOOLEAN] |->
    IF f.changed THEN "TargetChanged" ELSE IF f.error THEN "Classify" ELSE IF f.transient THEN "Retry"
    ELSE IF f.refreshed THEN "Renewed" ELSE "Expired"],
  LinkUpdate |-> [f \in [url:BOOLEAN,same:BOOLEAN,owner:BOOLEAN] |->
    IF ~f.owner THEN "Superseded" ELSE IF ~f.url \/ f.same THEN "Expired" ELSE "Renewed"],
  InspectHandoff |-> [f \in [shell:BOOLEAN,applied:BOOLEAN,aligned:BOOLEAN,expired:BOOLEAN,grace:BOOLEAN] |->
    f.applied /\ (f.shell \/ f.aligned \/ f.expired \/ ~f.grace)],
  TaskScope |-> [f \in [inspect:BOOLEAN,same:BOOLEAN,applied:BOOLEAN,running:BOOLEAN] |->
    IF ~f.inspect THEN "Startup" ELSE IF f.same /\ (f.applied \/ f.running) THEN "Inspect" ELSE "Discard"],
  Activation |-> [f \in [same:BOOLEAN,applied:BOOLEAN,running:BOOLEAN] |->
    IF f.running \/ f.applied \/ ~f.same THEN "Wait" ELSE "Refresh"],
  OfferHost |-> [f \in [host:BOOLEAN] |-> f.host],
  ReleaseView |-> [f \in [host:BOOLEAN,effect:{"ShowOffer","ShowStore","ShowForced","ShowForcedStore","ReadArtifact","ShowOptIn","None"}] |->
    IF f.effect = "ReadArtifact" THEN "Start" ELSE IF f.effect \in {"ShowForced","ShowForcedStore"} THEN "Force"
    ELSE IF f.host /\ f.effect \in {"ShowOffer","ShowStore"} THEN "Prompt" ELSE "Ignore"],

  Publication |-> [f \in [status:Wire,update:BOOLEAN,revalidate:BOOLEAN,changed:BOOLEAN,repaired:BOOLEAN] |-> ReleasePlan(f)],
  HoldRevision |-> [f \in [update:BOOLEAN,active:BOOLEAN,kind:ReleaseKinds,blocked:BOOLEAN,desktop:BOOLEAN] |->
    ~f.update /\ (f.active \/ f.kind \in {"invalidLocal","invalidRemote","staleRemote"} \/ f.blocked \/
      (f.desktop /\ f.kind = "appShellUpdate"))],
  RelaxForce |-> [f \in [kind:ReleaseKinds,forced:BOOLEAN,known:BOOLEAN,nextForce:BOOLEAN] |->
    f.forced /\ f.known /\ ~f.nextForce /\ f.kind \notin {"invalidLocal","invalidRemote"}],
  PreserveTransfer |-> [f \in [active:BOOLEAN,update:BOOLEAN,revalidate:BOOLEAN,changed:BOOLEAN,diff:BOOLEAN,allowed:BOOLEAN] |->
    f.active /\ f.update /\ ~f.revalidate /\ (f.changed \/ (f.diff /\ ~f.allowed))],
  RetainTask |-> [f \in [same:BOOLEAN,forced:BOOLEAN,rollback:BOOLEAN,consent:BOOLEAN] |->
    IF f.same /\ ~f.rollback /\ f.consent THEN "Retire"
    ELSE IF f.same /\ ~f.forced /\ ~f.rollback THEN "Retain" ELSE "Review"],
  DropPending |-> [f \in [pending:BOOLEAN,same:BOOLEAN,publish:BOOLEAN,forceBundle:BOOLEAN] |->
    f.pending /\ ((~f.same /\ f.publish) \/ (f.same /\ f.forceBundle))],
  ProbeBuiltin |-> [f \in [bundle:BOOLEAN,empty:BOOLEAN] |-> f.bundle \/ f.empty],
  Sync |-> [f \in [launch:BOOLEAN,forced:BOOLEAN,extension:BOOLEAN,hour:BOOLEAN,day:BOOLEAN] |->
    f.launch \/ f.forced \/ (IF f.extension THEN f.day ELSE f.hour)],
  Reenter |-> [f \in [manual:BOOLEAN,target:BOOLEAN,notified:BOOLEAN,desktop:BOOLEAN,auto:BOOLEAN,shell:BOOLEAN,store:BOOLEAN,enabled:BOOLEAN] |->
    IF ~f.target \/ (f.shell /\ f.store) THEN "Ineligible"
    ELSE IF f.manual \/ (f.enabled /\ f.notified /\ f.desktop /\ f.auto /\ f.shell) THEN "Eligible" ELSE "Ineligible"],
  CancelResult |-> [f \in [committed:BOOLEAN] |-> IF f.committed THEN "Cancelled" ELSE "Superseded"],
  RetryControl |-> [f \in [boot:BOOLEAN] |-> IF f.boot THEN "Preserve" ELSE "Clear"],
  LossWake |-> [f \in [status:Wire,bundle:BOOLEAN] |->
    IF f.status # "notify" THEN "Ignore" ELSE IF f.bundle THEN "jsBundlePackageRecovery" ELSE "appShellPackageRecovery"],
  RefreshFailure |-> [f \in [code:Codes,retryable:BOOLEAN] |->
    IF f.code \in {"CANCELLED","STORAGE_ERROR"} THEN "Throw" ELSE IF f.code = "UNKNOWN" THEN "Network" ELSE IF f.retryable THEN "Retry" ELSE "Expired"],
  RequestBudget |-> [f \in [exhausted:BOOLEAN,started:BOOLEAN] |->
    IF ~f.exhausted THEN "Request" ELSE IF f.started THEN "Fail" ELSE "Stop"],
  TaskWrite |-> [f \in [phase:TaskPhase,older:BOOLEAN,equal:BOOLEAN,same:BOOLEAN,action:BOOLEAN] |->
    IF f.older THEN "Stale" ELSE IF f.equal /\ f.same /\ f.action THEN "Duplicate"
    ELSE IF f.phase \in BusyPhase THEN "Busy" ELSE IF f.same THEN "Retain" ELSE "Replace"],
  TaskClock |-> [f \in [phase:TaskPhase,expired:BOOLEAN,aligned:BOOLEAN,shell:BOOLEAN,grace:BOOLEAN,stale:BOOLEAN] |->
    IF f.expired THEN "Expired" ELSE IF f.phase = "failed" THEN "Failed"
    ELSE IF f.phase \notin BusyPhase THEN "Check"
    ELSE IF f.aligned THEN "Complete"
    ELSE IF f.phase = "running" THEN IF f.stale THEN "Recover" ELSE "Running"
    ELSE IF f.shell /\ f.grace THEN "Wait" ELSE IF f.shell THEN "Interrupted" ELSE "Mismatch"],
  ProcessLaunch |-> [f \in [desktop:BOOLEAN,shell:BOOLEAN,manual:BOOLEAN,upgrade:BOOLEAN] |->
    f.desktop /\ (IF f.shell THEN f.manual ELSE f.upgrade)],
  ProcessAdmission |-> [f \in [valid:BOOLEAN,fresh:BOOLEAN,attempted:BOOLEAN] |-> f.valid /\ ~f.fresh /\ ~f.attempted],
  TaskFailure |-> [f \in [code:Codes,interrupted:BOOLEAN,retryable:BOOLEAN] |->
    IF f.code = "PACKAGE_MISSING" THEN "Missing" ELSE IF f.interrupted \/ f.retryable THEN "Retry"
    ELSE IF f.code \in InvalidBytes THEN "Drop" ELSE "Terminal"],
  Invalidate |-> [f \in [status:Wire,bundle:BOOLEAN,receipt:BOOLEAN,auto:BOOLEAN] |->
    IF f.status = "ready" THEN IF f.auto THEN "notify" ELSE "updateIncomplete"
    ELSE IF f.bundle /\ ~f.receipt /\ f.status \in {"notify","updateIncomplete"} THEN "Duplicate" ELSE "Skip"],
  TaskWake |-> [f \in [status:Wire,receipt:BOOLEAN,auto:BOOLEAN] |->
    IF f.status = "updateIncomplete" THEN "Incomplete" ELSE IF f.status = "notify" /\ f.auto /\ ~f.receipt THEN "Start" ELSE "Ignore"],
  RecoverCorrupt |-> [f \in [bundle:BOOLEAN,applied:BOOLEAN,code:Codes] |->
    f.bundle /\ ~f.applied /\ f.code \in {"INTEGRITY_FAILED","SECURITY_REJECTED"}],
  TaskBudget |-> [f \in [task:BOOLEAN,full:BOOLEAN] |-> IF f.full THEN "FreezeFull" ELSE IF f.task THEN "FreezeTask" ELSE "Retry"],
  TaskTiming |-> [f \in [key:{"Retries","MaxDelay","BaseDelay","Jitter","Running","Grace","DialogDays","PromptSeconds"}] |->
    [Retries |-> 3,MaxDelay |-> 600000,BaseDelay |-> 30000,Jitter |-> 5000,Running |-> 5,Grace |-> 10,
     DialogDays |-> 1,PromptSeconds |-> 30][f.key]],
  InstallRequest |-> [f \in [pending:BOOLEAN,same:BOOLEAN,failed:BOOLEAN] |->
    IF ~f.pending THEN "Install" ELSE IF f.same THEN IF f.failed THEN Decide("Restart","InstallNow")[2] ELSE "Join"
    ELSE IF f.failed THEN "Replace" ELSE "Conflict"],
  InstallError |-> [f \in [code:Codes,manual:BOOLEAN] |->
    IF f.code = "CANCELLED" THEN "Cancel" ELSE IF ~f.manual /\ f.code = "INSTALL_LOCATION" THEN "Location" ELSE "Report"],
  InstallRecovery |-> [f \in [recovered:BOOLEAN,incomplete:BOOLEAN,toast:BOOLEAN,user:BOOLEAN,missing:BOOLEAN] |->
    IF f.recovered THEN IF f.incomplete THEN "Fail" ELSE IF f.toast /\ f.user THEN "Toast" ELSE "Done"
    ELSE IF f.missing THEN "Fail" ELSE IF f.toast THEN "RepairAndToast" ELSE "Repair"],
  ManualFailure |-> [f \in [recovered:BOOLEAN,incomplete:BOOLEAN,corrupted:BOOLEAN,retry:BOOLEAN] |->
    IF f.recovered THEN IF f.incomplete THEN "Prompt" ELSE "Recovered"
    ELSE IF f.retry THEN "Recovered" ELSE IF f.corrupted THEN "Error" ELSE "Reset"],
  CheckOffline |-> [f \in [manual:BOOLEAN,local:BOOLEAN,offered:BOOLEAN,done:BOOLEAN,details:BOOLEAN] |->
    IF ~f.manual THEN "WaitRetry"
    ELSE IF f.local /\ ~f.offered /\ ~f.done /\ f.details THEN "ShowDetails"
    ELSE "PromptRetry"],
  MenuOffer |-> [f \in [update:BOOLEAN,details:BOOLEAN,notify:BOOLEAN,shell:BOOLEAN] |->
    IF ~f.update THEN "UpToDate"
    ELSE IF f.details /\ ~f.notify THEN "ActiveTransfer"
    ELSE IF f.shell THEN "ShellNewer"
    ELSE "BundleNewer"],
  PreferenceOutcome |-> [f \in [enabled:BOOLEAN,menuDetails:BOOLEAN] |->
    IF ~f.enabled THEN "AutoOff"
    ELSE IF f.menuDetails THEN "ShowDetails"
    ELSE "Enabled"],
  MenuPreference |-> [f \in [update:BOOLEAN,shell:BOOLEAN,auto:BOOLEAN,manual:BOOLEAN,details:BOOLEAN] |->
    f.update /\ f.shell /\ (f.auto \/ (f.details /\ ~f.manual))],
  MenuDetails |-> [f \in [shell:BOOLEAN,forced:BOOLEAN,seamless:BOOLEAN,manual:BOOLEAN,store:BOOLEAN,source:BOOLEAN] |->
    f.shell /\ ~f.forced /\ ~f.seamless /\ ~f.manual /\ ~f.store /\ f.source],
  Menu |-> [f \in [update:BOOLEAN,details:BOOLEAN,auto:BOOLEAN,enabled:BOOLEAN,notify:BOOLEAN,store:BOOLEAN] |->
    IF ~f.update THEN "Latest" ELSE IF f.details THEN IF f.notify /\ ~f.enabled THEN "Preview" ELSE "Details"
    ELSE IF f.store \/ ~f.auto \/ ~f.enabled THEN "Preview" ELSE "Transfer"],
  MenuError |-> [f \in [offered:BOOLEAN,done:BOOLEAN,details:BOOLEAN] |-> ~f.offered /\ ~f.done /\ f.details],
  CloseMenu |-> [f \in [done:BOOLEAN,forced:BOOLEAN] |-> f.done \/ f.forced],
  ShowPrompt |-> [f \in [shown:BOOLEAN,recent:BOOLEAN] |-> ~f.shown \/ ~f.recent],
  RestartAllowed |-> [f \in [hardware:BOOLEAN,dapp:BOOLEAN,migrating:BOOLEAN,overview:BOOLEAN,signing:BOOLEAN] |->
    ~(f.hardware \/ f.dapp \/ f.migrating \/ f.overview \/ f.signing)],
  RecordSource |-> [f \in [desktop:BOOLEAN,shell:BOOLEAN,forced:BOOLEAN,version:BOOLEAN,url:BOOLEAN] |->
    f.desktop /\ f.shell /\ ~f.forced /\ f.version /\ f.url],
  CheckSetting |-> [f \in [desktop:BOOLEAN,enabled:BOOLEAN,previous:BOOLEAN] |-> f.desktop /\ f.enabled /\ ~f.previous],
  RefreshOwner |-> [f \in [running:BOOLEAN,applied:BOOLEAN] |->
    IF f.applied \/ f.running THEN Decide("Confirm","Refresh")[2] ELSE "Refresh"],
  CompletionGate |-> [f \in [defer:BOOLEAN,locked:BOOLEAN] |-> IF f.defer THEN "Defer" ELSE IF f.locked THEN "Locked" ELSE "Finalize"],

  CompareRelease |-> [f \in [app:{"InvalidLocal","InvalidRemote","Older","Newer","Equal"},
    bundle:{"InvalidLocal","InvalidRemote","Absent","Newer","Older","Equal"},rollback:BOOLEAN,custom:BOOLEAN] |->
    CASE f.app = "InvalidLocal" -> "invalid_current_app_version"
      [] f.app = "InvalidRemote" -> "invalid_remote_app_version"
      [] f.app = "Newer" -> "remote_app_version_newer"
      [] f.app = "Older" -> "remote_app_version_older"
      [] OTHER -> CASE f.bundle = "InvalidLocal" -> "invalid_current_bundle_version"
        [] f.bundle = "Newer" -> "remote_bundle_version_newer"
        [] f.bundle = "Older" -> IF f.rollback THEN "remote_bundle_version_older_with_rollback"
                                 ELSE "remote_bundle_version_older_without_rollback"
        [] f.bundle = "Equal" -> "remote_matches_current"
        [] OTHER -> IF f.bundle = "Absent" /\ f.custom /\ f.rollback THEN "remote_bundle_not_available_rollback_to_builtin"
                    ELSE "remote_bundle_version_not_available"],
  ReleaseKind |-> [f \in [reason:DOMAIN VersionReasons] |-> VersionReasons[f.reason]],
  ValidRelease |-> [f \in [decision:ReleaseKinds] |-> f.decision \notin {"invalidLocal","invalidRemote"}],
  FileType |-> [f \in [decision:ReleaseKinds] |-> IF f.decision \in Rollbacks \cup {"jsBundleUpgrade"} THEN "jsBundle" ELSE "appShell"],
  Rollback |-> [f \in [decision:ReleaseKinds] |-> f.decision \in Rollbacks],
  NewTarget |-> [f \in [decision:ReleaseKinds] |-> f.decision \in Rollbacks \cup Upgrades],
  Upgrade |-> [f \in [decision:ReleaseKinds,done:BOOLEAN] |-> ~f.done /\ f.decision \in Upgrades],
  CanApplyBundle |-> [f \in [rollback:BOOLEAN,newer:BOOLEAN] |-> ~f.rollback /\ f.newer],
  Cancel |-> [f \in [status:Wire] |->
    IF f.status \notin Transfers THEN "Ignore" ELSE IF f.status = "downloadPackage" THEN "Clear" ELSE "Retain"],
  RecordError |-> [f \in [stage:Transfers,cancelled:BOOLEAN] |->
    IF f.cancelled THEN "Ignore" ELSE IF f.stage = "downloadASC" THEN "Record" ELSE "CheckQuarantine"],
  KeepReadyTime |-> [f \in [desktopShell:BOOLEAN,manual:BOOLEAN,ready:BOOLEAN] |-> f.desktopShell /\ f.manual /\ f.ready],
  QuitSource |-> [f \in [desktopShell:BOOLEAN,forced:BOOLEAN] |-> f.desktopShell /\ ~f.forced],
  UndoPrepare |-> [f \in [published:BOOLEAN,desktop:BOOLEAN,source:BOOLEAN] |-> ~f.published /\ f.desktop /\ f.source],
  LaunchRoute |-> [f \in [installed:BOOLEAN] |-> IF f.installed THEN "Completion" ELSE "Foreground"],
  SyncPrompt |-> [f \in [status:Wire,forced:BOOLEAN,auto:BOOLEAN,update:BOOLEAN,host:BOOLEAN,prompted:BOOLEAN,pendingForce:BOOLEAN] |->
    IF f.prompted \/ ~f.update THEN "Ignore"
    ELSE IF f.forced /\ f.status # "done" /\ (f.status # "ready" \/ f.pendingForce) THEN "Force"
    ELSE IF f.status = "notify" /\ ~f.auto /\ f.host THEN "Offer" ELSE "Ignore"],
  Reminder |-> [f \in [ready:BOOLEAN,bundle:BOOLEAN] |-> f.ready /\ f.bundle],
  HideIndicator |-> [f \in [desktop:BOOLEAN,bundle:BOOLEAN,details:BOOLEAN] |-> f.desktop /\ (f.bundle \/ f.details)],
  ToolboxDot |-> [f \in [needUpdate:BOOLEAN,visible:BOOLEAN,redundant:BOOLEAN,firmware:BOOLEAN,xfpMissing:BOOLEAN] |->
    f.firmware \/ f.xfpMissing \/ (f.needUpdate /\ f.visible /\ ~f.redundant)],
  StartedUpdate |-> [f \in [status:Wire] |-> Started(f.status)],
  CapsuleRoute |-> [f \in [details:BOOLEAN,forced:BOOLEAN,preview:BOOLEAN,started:BOOLEAN] |->
    IF f.details /\ ~f.forced /\ (~f.preview \/ f.started) THEN "Capsule" ELSE "Standard"],
  CapsuleForce |-> [f \in [forced:BOOLEAN,open:BOOLEAN,shell:BOOLEAN,active:BOOLEAN,wasForced:BOOLEAN,replacing:BOOLEAN] |->
    f.forced /\ (f.open \/ f.replacing \/ (f.shell /\ f.active /\ ~f.wasForced))],
  CapsuleDialog |-> [f \in [locked:BOOLEAN,done:BOOLEAN,forced:BOOLEAN,manual:BOOLEAN,details:BOOLEAN] |->
    IF f.locked \/ f.done THEN "Close" ELSE IF f.forced THEN "Force"
    ELSE IF f.manual \/ f.details THEN "Display" ELSE "Close"],
  CapsuleConfirm |-> [f \in [same:BOOLEAN,locked:BOOLEAN,notified:BOOLEAN,sameRelease:BOOLEAN,details:BOOLEAN,started:BOOLEAN] |->
    IF f.locked THEN "Discard"
    ELSE IF f.details /\ f.started /\ f.sameRelease /\ (f.notified \/ f.same) THEN "Details"
    ELSE IF f.same THEN "Confirm" ELSE "Discard"],
  CapsuleHandoff |-> [f \in [status:Wire,details:BOOLEAN,sameRelease:BOOLEAN,sameIntent:BOOLEAN,forced:BOOLEAN] |->
    IF f.forced \/ ~f.sameRelease THEN "Reconcile"
    ELSE IF ~f.details THEN "Discard"
    ELSE IF ManualChoice(f.status) = "Ignore" THEN "Details"
    ELSE IF ~f.sameIntent THEN IF Started(f.status) THEN "Details" ELSE "Discard"
    ELSE "Download"],
  CapsuleReplacement |-> [f \in [forced:BOOLEAN,changed:BOOLEAN,details:BOOLEAN,manual:BOOLEAN,notify:BOOLEAN,silent:BOOLEAN,autoDownload:BOOLEAN,advanced:BOOLEAN] |->
    IF f.forced THEN "Force"
    ELSE IF ~f.changed /\ f.details /\ f.advanced THEN "Details"
    ELSE IF f.changed /\ f.details /\ f.notify /\ (f.manual \/ (f.silent /\ ~f.autoDownload)) THEN "Preview"
    ELSE "Discard"],
  CapsuleProgress |-> [f \in [forced:BOOLEAN,same:BOOLEAN,details:BOOLEAN,started:BOOLEAN] |->
    IF f.forced THEN "Force" ELSE IF f.same /\ f.details /\ f.started THEN "Details" ELSE "Discard"],

  InspectStage |-> [f \in [same:BOOLEAN,done:BOOLEAN,ready:BOOLEAN,notify:BOOLEAN] |->
    f.same /\ ~f.done /\ ~f.ready /\ ~f.notify],
  RetainReceipt |-> [f \in [status:Wire] |-> f.status = "downloadPackageFailed"],
  SignatureTarget |-> [f \in [status:Wire] |-> f.status \in {"verifyASC","verifyASCFailed"}],
  \* Refresh can retain the original queue entry while switching automatic modes.
  QuitConsent |-> [f \in [queued:WireModes,captured:WireModes,live:WireModes] |->
    {f.queued,f.captured,f.live} = {"Manual"} \/
    (AutomaticMode(f.queued) /\ AutomaticMode(f.captured) /\ AutomaticMode(f.live))],
  ResumeDesktop |-> [f \in [desktop:BOOLEAN,ready:BOOLEAN,shell:BOOLEAN,forced:BOOLEAN,store:BOOLEAN,installed:BOOLEAN] |->
    f.desktop /\ f.ready /\ f.shell /\ ~f.forced /\ ~f.store /\ ~f.installed],
  ConfirmDialog |-> [f \in [extension:BOOLEAN,shell:BOOLEAN,store:BOOLEAN] |->
    IF ~f.extension /\ f.shell /\ f.store THEN "Store" ELSE "CheckLive"],
  LivePage |-> [f \in [status:Wire] |-> IF f.status = "ready" THEN "Verified" ELSE "Preview"],
  ReadPreference |-> [f \in [shell:BOOLEAN,desktop:BOOLEAN,auto:BOOLEAN] |-> f.shell /\ f.desktop /\ f.auto],
  RetryRefresh |-> [f \in [desktopShell:BOOLEAN,preserve:BOOLEAN] |-> ~f.desktopShell \/ f.preserve],
  ArchiveResult |-> [f \in [bundle:BOOLEAN,diff:BOOLEAN,allowed:BOOLEAN] |->
    IF ~f.bundle \/ ~f.diff THEN "FullDownloaded" ELSE IF f.allowed THEN "DiffDownloaded" ELSE "Rejected"],
  ColdReady |-> [f \in [prompted:BOOLEAN,silent:BOOLEAN,seamless:BOOLEAN,bundle:BOOLEAN,receipt:BOOLEAN] |->
    IF f.prompted THEN "Ignore"
    ELSE IF f.seamless THEN IF ~f.bundle THEN "InstallShell" ELSE IF f.receipt THEN "InstallBundle" ELSE "Reset"
    ELSE IF f.silent THEN "Ignore" ELSE "Prompt"],
  ReadyError |-> [f \in [code:Codes] |->
    IF f.code = "PACKAGE_MISSING" THEN "Reconcile" ELSE IF f.code \in InvalidBytes THEN "Invalidate" ELSE "Ignore"],
  MissingSource |-> [f \in [desktop:BOOLEAN,shell:BOOLEAN,bundle:BOOLEAN,native:BOOLEAN,missing:BOOLEAN] |->
    IF ~f.missing THEN "Ignore" ELSE IF f.native THEN "Force"
    ELSE IF f.desktop /\ (f.shell \/ f.bundle) THEN "Probe" ELSE "Ignore"],
  RepeatProbe |-> [f \in [status:Wire] |-> f.status \in Checkpoints],
  Recovered |-> [f \in [status:Wire,corrupt:BOOLEAN] |->
    f.status = "notify" \/ (IF f.corrupt THEN f.status = "verifyPackageFailed" ELSE f.status = "updateIncomplete")],
  PromptIncomplete |-> [f \in [status:Wire,enabled:BOOLEAN] |-> f.enabled /\ f.status = "updateIncomplete"],
  DownloadPage |-> [f \in [status:Wire] |->
    CASE f.status \in {"failed","done"} -> "Hidden"
      [] f.status = "notify" -> "Offer"
      [] f.status \in {"downloadPackage","downloadPackageFailed"} -> "Archive"
      [] f.status \in {"downloadASC","downloadASCFailed"} -> "Signature"
      [] f.status \in {"verifyASC","verifyASCFailed"} -> "CheckSignature"
      [] f.status \in {"verifyPackage","verifyPackageFailed"} -> "CheckArchive"
      [] f.status = "ready" -> "Ready" [] OTHER -> "Finished"],
  StepError |-> [f \in [status:Wire] |-> f.status \in Broken],
  FooterHelp |-> [f \in [status:Wire,forced:BOOLEAN] |->
    f.forced /\ f.status \notin {"verifyASCFailed","verifyPackageFailed"}],
  Footer |-> [f \in [status:Wire] |->
    CASE f.status = "manualInstall" -> "Manual" [] f.status = "ready" -> "Install"
      [] f.status \in Failures \cup {"notify"} -> "Retry" [] OTHER -> "Disabled"],
  DownloadMessage |-> [f \in [status:Wire,location:BOOLEAN] |->
    IF f.status \notin {"failed","updateIncomplete"} THEN "Hidden"
    ELSE IF f.location THEN "Location" ELSE IF f.status = "updateIncomplete" THEN "Missing" ELSE "Failure"],
  Capsule |-> [f \in [status:Wire,shell:BOOLEAN,integrity:BOOLEAN,exhausted:BOOLEAN,retryable:BOOLEAN] |->
    IF f.status = "manualInstall" THEN "Manual"
    ELSE IF f.status = "notify" THEN "Offer" ELSE IF f.status = "ready" THEN "Ready"
    ELSE IF f.status \in ChecksOnly THEN "Verify"
    ELSE IF f.status \notin Failures THEN "Download"
    ELSE IF f.shell /\ f.integrity THEN "SecurityError"
    ELSE IF f.status \in Broken /\ ~f.exhausted /\ f.retryable
      THEN IF f.status = "downloadPackageFailed" THEN "RetryDownload" ELSE "RetryVerify"
    ELSE "Error"],
  VerifyReceipt |-> [f \in [row:{"download","signature","content"},status:Wire,code:Codes,step:ReceiptSteps,retrying:BOOLEAN] |->
    VerifyReceiptState(f)],
  HeaderSurface |-> [f \in [needUpdate:BOOLEAN,shell:BOOLEAN,mode:WireModes,
                            status:Wire,store:BOOLEAN,source:BOOLEAN,autoDownload:BOOLEAN] |->
    LET manual == f.status = "manualInstall"
        capsule == f.shell /\ f.mode # "Force" /\ ~manual /\ ~f.store /\ f.source
        visible == VisibleUI(f.mode = "Silent",f.mode = "Seamless",f.status = "ready",manual)
        silentCapsule == f.mode = "Silent" /\ (~f.autoDownload \/ Started(f.status))
    IN IF capsule \/ f.status = "done" THEN
         IF capsule /\ f.needUpdate /\ (visible \/ silentCapsule)
         THEN "CapsuleActive"
         ELSE "CapsuleIdle"
       ELSE IF f.needUpdate /\ visible THEN "Button"
       ELSE "Hidden"],
  VersionUpToDate |-> [f \in [missing:BOOLEAN,sameApp:BOOLEAN,sameBundle:BOOLEAN,hidden:BOOLEAN] |->
    ~f.hidden /\ (f.missing \/ (f.sameApp /\ f.sameBundle))],
  SettingsVersionItem |-> [f \in [needUpdate:BOOLEAN,mode:WireModes,ready:BOOLEAN,manualInstall:BOOLEAN] |->
    IF f.needUpdate /\ VisibleUI(f.mode = "Silent",f.mode = "Seamless",f.ready,f.manualInstall) THEN "Upgrade" ELSE "Current"],
  PreviewHelp |-> [f \in [forced:BOOLEAN] |-> f.forced],
  PreviewAction |-> [f \in [extension:BOOLEAN,shell:BOOLEAN,store:BOOLEAN,source:BOOLEAN] |->
    IF f.extension THEN "HelpLink" ELSE IF f.shell /\ f.store THEN "Store" ELSE IF f.source THEN "Transfer" ELSE "Ignore"],
  OpenUpdate |-> [f \in [status:Wire,forcedMenu:BOOLEAN] |->
    IF f.forcedMenu THEN "Preview"
    ELSE CASE f.status \in {"done","notify"} -> "Preview" [] f.status = "updateIncomplete" -> "Incomplete"
      [] f.status = "manualInstall" -> "Manual" [] OTHER -> "Details"],
  DirectUpdate |-> [f \in [status:Wire,bundle:BOOLEAN,store:BOOLEAN,source:BOOLEAN] |->
    IF f.status = "updateIncomplete" THEN "Incomplete" ELSE IF f.status = "manualInstall" THEN "Manual"
    ELSE IF f.bundle THEN IF f.status = "ready" THEN "Restart" ELSE "Transfer"
    ELSE IF f.store THEN "Store" ELSE IF f.source THEN "Transfer" ELSE "Ignore"],
  ColdUI |-> [f \in [status:Wire,forced:BOOLEAN,auto:BOOLEAN,bundle:BOOLEAN,desktop:BOOLEAN] |->
    IF f.status = "updateIncomplete" /\ ~f.forced /\ ~f.auto /\ (f.bundle \/ f.desktop) THEN "Incomplete"
    ELSE IF f.status # "done" /\ f.forced THEN "Force" ELSE "Continue"],
  ResumeAction |-> [f \in [entry:{"downloadPackage","downloadASC","verifyASC","verifyPackage"}] |->
    IF f.entry = "downloadPackage" THEN "download" ELSE f.entry],
  RetryLink |-> [f \in [enabled:BOOLEAN,expired:BOOLEAN,retryable:BOOLEAN,cancelled:BOOLEAN] |->
    IF f.cancelled THEN "Cancelled" ELSE IF f.enabled /\ f.expired THEN "UrlExpired"
    ELSE IF f.retryable THEN "Transient" ELSE "Rejected"],
  RenewExit |-> [f \in [exit:{"Renewed","Rechecked","Cancelled","TargetChanged","Superseded","ActionFailed","Transient"}] |->
    CASE f.exit \in {"Renewed","Rechecked"} -> "Renewed"
      [] f.exit \in {"TargetChanged","Superseded"} -> "Superseded"
      [] f.exit = "Cancelled" -> "Cancelled" [] OTHER -> "ActionFailed"],
  TransportExit |-> [f \in [exit:{"Rejected","Succeeded","Superseded","ActionFailed","Cancelled","Transient","UrlExpired"}] |->
    IF f.exit = "Superseded" THEN "Discard" ELSE IF f.exit = "Succeeded" THEN "Return"
    ELSE "Fail"],
  RestartResult |-> [f \in [started:BOOLEAN] |-> IF f.started THEN "HandedOff" ELSE "NotStarted"],
  ApplyError |-> [f \in [code:Codes] |-> IF f.code = "CANCELLED" THEN "Cancelled" ELSE IF f.code = "PACKAGE_MISSING" THEN "Missing" ELSE "Rejected"],
  HandoffStarted |-> [f \in [started:BOOLEAN] |-> f.started],
  HandoffOutcome |-> [f \in [started:BOOLEAN,manual:BOOLEAN] |->
    IF f.manual THEN "ManualRequired" ELSE IF f.started THEN "HandedOff" ELSE "NotStarted"],
  OnBlocked |-> [f \in [manual:BOOLEAN,verify:BOOLEAN] |->
    IF f.manual THEN "download" ELSE IF f.verify THEN "verifyASC" ELSE "Ignore"],
  Defer |-> [f \in [pending:BOOLEAN] |-> IF f.pending THEN "Queue" ELSE "Inline"],
  Wait |-> [f \in [offline:BOOLEAN] |-> IF f.offline THEN "Network" ELSE "Backoff"],
  Timing |-> [f \in [kind:{"Base","Max","Offline","Grace","Jitter","NativeWait","CancelGrace","Display","FullRetries"}] |->
    [Base |-> 1500,Max |-> 60000,Offline |-> 300000,Grace |-> 1500,Jitter |-> 500,NativeWait |-> 5000,
     CancelGrace |-> 5000,Display |-> 3000,FullRetries |-> 2][f.kind]],
  DesktopRefresh |-> [f \in [latest:BOOLEAN,usable:BOOLEAN,eligible:BOOLEAN,versionChanged:BOOLEAN,manual:BOOLEAN,strategyChanged:BOOLEAN] |->
    IF ~f.latest /\ f.usable THEN "Keep" ELSE IF ~f.latest \/ ~f.eligible THEN "Withdraw"
    ELSE IF f.versionChanged \/ (~f.manual /\ f.strategyChanged) THEN "Replace" ELSE "Update"],
  PromptForce |-> [f \in [forced:BOOLEAN,notify:BOOLEAN,nowForced:BOOLEAN] |-> ~f.forced /\ f.notify /\ f.nowForced],
  RevalidateLinux |-> [f \in [linux:BOOLEAN,bundle:BOOLEAN,done:BOOLEAN,installed:BOOLEAN,source:BOOLEAN,store:BOOLEAN,compatible:BOOLEAN] |->
    f.linux /\ ~f.bundle /\ ~f.done /\ ~f.installed /\ f.source /\ ~f.store /\ ~f.compatible],
  PublishLoss |-> [f \in [state:{"Stopped","RetryDownload","Incomplete"}] |->
    [Stopped |-> "verifyPackageFailed",RetryDownload |-> "notify",Incomplete |-> "updateIncomplete"][f.state]],
  LossCharge |-> [f \in [result:{"Available","LimitReached","Manual","DamagedShell"}] |-> f.result \in {"Available","LimitReached"}],
  RecoveryAction |-> [f \in [step:Transfers] |-> IF f.step = "downloadPackage" THEN "Publish" ELSE "Offer"],
  NotifyRetry |-> [f \in [status:Wire] |-> IF f.status \in Entry THEN f.status ELSE "notify"],
  WriteFailure |-> [f \in [stage:Transfers] |->
    [downloadASC |-> "downloadASCFailed",downloadPackage |-> "downloadPackageFailed",
     verifyASC |-> "verifyASCFailed",verifyPackage |-> "verifyPackageFailed"][f.stage]],
  DownloadFailure |-> [f \in [stage:Transfers] |-> f.stage \in {"downloadPackage","downloadASC"}],
  ResumeToast |-> [f \in [manual:BOOLEAN,cancelled:BOOLEAN] |-> f.manual /\ ~f.cancelled],
  ReadyMismatch |-> [f \in [published:BOOLEAN,target:BOOLEAN,auto:BOOLEAN] |-> f.published /\ f.target /\ f.auto],
  FullRetry |-> [f \in [terminal:BOOLEAN,reason:{"ActionFailed","Cancelled","Transient","Rejected"}] |->
    IF f.terminal /\ f.reason = "Transient" THEN "ActionFailed" ELSE f.reason],
  InFlight |-> [f \in [status:Wire] |-> f.status \in Transfers],
  Failed |-> [f \in [status:Wire] |-> f.status \in Failures],
  DownloadEntry |-> [f \in [status:Wire] |-> f.status \in Entry],
  TerminalStatus |-> [f \in [status:Wire] |-> f.status \in Failures \cup Checkpoints \cup {"done"}],
  MayCommit |-> [f \in [previous:Wire, next:Wire] |-> MayCommit(f.previous,f.next)],
  AdmitCheck |-> [f \in [status:Wire, step:ChecksOnly, resume:BOOLEAN] |->
    MayCommit(f.status,f.step) /\ (~f.resume \/ f.status \in {f.step, f.step \o "Failed"})],
  Retryable |-> [f \in [code:Codes,http:Http] |-> TransientCode(f.code,f.http)],
  Expired |-> [f \in [code:Codes,http:Http] |-> f.code = "HTTP_ERROR" /\ f.http \in {"unauthorized","forbidden"}],
  Failure |-> [f \in [code:Codes,retryable:BOOLEAN] |->
    CASE f.code = "CANCELLED" -> "Cancelled"
      [] f.code \in InvalidBytes \cup {"INVALID_ARGUMENT"} -> "Rejected"
      [] OTHER -> IF f.retryable THEN "Transient" ELSE "ActionFailed"],
  UnsafeReceipt |-> [f \in [code:Codes] |-> f.code \in Unsafe],
  Corrupt |-> [f \in [code:Codes] |-> f.code \in InvalidBytes],
  Receipt |-> [f \in [status:Wire,valid:BOOLEAN,unsafe:BOOLEAN,retryable:BOOLEAN] |-> ReceiptChoice(f)],
  Manual |-> [f \in [status:Wire] |-> ManualChoice(f.status)],
  TrustedReceipt |-> [f \in [valid:BOOLEAN,unsafe:BOOLEAN] |-> f.valid /\ ~f.unsafe],
  TransferEntry |-> [f \in [status:Wire,manual:BOOLEAN,valid:BOOLEAN,retryable:BOOLEAN,entry:ChecksOnly \cup {"download"}] |->
    IF (f.entry \in ChecksOnly \/ (f.manual /\ f.status = "verifyASC")) /\ ~f.valid THEN "InvalidReceipt"
    ELSE IF f.manual /\ f.status = "verifyASC" THEN "ResumeVerify"
    ELSE CASE f.entry = "verifyASC" -> "ResumeVerify" [] f.entry = "downloadASC" -> "ResumeFetch"
      [] f.entry = "verifyPackage" -> "ResumePackage"
      [] OTHER -> IF ~f.manual \/ f.status = "notify" THEN "BeginDownload"
        ELSE LET choice == ReceiptChoice([valid |-> f.valid, unsafe |-> FALSE, status |-> f.status, retryable |-> f.retryable]) IN IF choice = "BeginDownload" THEN "InvalidReceipt" ELSE choice],
  Artifact |-> [f \in [bundle:BOOLEAN,advertised:BOOLEAN,disabled:BOOLEAN] |->
    IF f.bundle /\ f.advertised /\ ~f.disabled THEN "DiffEligible" ELSE "FullOnly"],
  DiffLoss |-> [f \in [missing:BOOLEAN,sameStep:BOOLEAN,bundle:BOOLEAN,diff:BOOLEAN] |->
    f.missing /\ f.sameStep /\ f.bundle /\ f.diff],
  RefreshDiff |-> [f \in [complete:BOOLEAN,same:BOOLEAN] |->
    IF ~f.complete THEN "DiffWithdrawn" ELSE IF f.same THEN "Unchanged" ELSE "DiffChanged"],
  Limits |-> [f \in [kind:{"Attempts","Recovery","Cooldown","FreezeHours","IgnoreDays","WakeHours"}] |->
    [Attempts |-> 8,Recovery |-> 3,Cooldown |-> 30000,FreezeHours |-> 24,IgnoreDays |-> 30,WakeHours |-> 2][f.kind]],
  Watchdog |-> [f \in [step:ChecksOnly \cup {"download"}] |-> IF f.step = "download" THEN 30 ELSE 60],
  Attempt |-> [f \in [recorded:BOOLEAN,atLimit:BOOLEAN,aboveLimit:BOOLEAN] |-> f.aboveLimit \/ (f.atLimit /\ ~f.recorded)],
  Recovery |-> [f \in [status:Wire,timer:BOOLEAN,retryable:BOOLEAN,exhausted:BOOLEAN] |-> RecoveryChoice(f)],
  RecoveryControl |-> [f \in [blocked:BOOLEAN] |-> IF f.blocked THEN "NotDue" ELSE "Available"],
  Control |-> [f \in [forced:BOOLEAN,frozen:BOOLEAN,ignored:BOOLEAN,boot:BOOLEAN] |->
    IF ~f.forced /\ f.frozen THEN "Freeze" ELSE IF f.ignored /\ (~f.forced \/ f.boot) THEN "Ignore" ELSE "Allow"],
  MissingBudget |-> [f \in [auto:BOOLEAN,exhausted:BOOLEAN] |->
    IF ~f.auto THEN "Manual" ELSE IF f.exhausted THEN "LimitReached" ELSE "Available"],
  Loss |-> [f \in [corrupt:BOOLEAN,bundle:BOOLEAN] |->
    IF ~f.corrupt THEN "Missing" ELSE IF f.bundle THEN "Corrupt" ELSE "DamagedShell"],
  Claim |-> [f \in [cooling:BOOLEAN,requested:BOOLEAN,matching:BOOLEAN,offered:BOOLEAN] |->
    IF f.cooling \/ (f.requested /\ (~f.matching \/ ~f.offered)) THEN "Decline"
    ELSE IF f.offered THEN "Claim" ELSE "Evaluate"],
  Reconcile |-> [f \in [status:Wire,bundle:BOOLEAN,missing:BOOLEAN,installed:BOOLEAN,store:BOOLEAN] |->
    ~f.installed /\ (f.missing \/ (f.status \in Checkpoints /\ (f.bundle \/ ~f.store))
    \/ (~f.bundle /\ ~f.store /\ f.status \in ChecksOnly \cup Recoverable))],
  Absent |-> [f \in [availability:{"available","missing","notPrepared","unavailable","notApplicable"}] |->
    f.availability \in {"missing","unavailable","notPrepared"}],
  CleanRetry |-> [f \in [status:Wire,preserve:BOOLEAN,expected:BOOLEAN,bundle:BOOLEAN,retryable:BOOLEAN,corrupt:BOOLEAN] |->
    ~f.preserve /\ (f.expected \/ ~(f.bundle /\ f.status = "verifyASCFailed" /\ f.retryable))
    /\ (f.corrupt \/ f.status \in {"verifyASCFailed","verifyPackageFailed","updateIncomplete","failed"})],
  Refetch |-> [f \in [preserve:BOOLEAN,enabled:BOOLEAN,source:BOOLEAN,code:Codes] |->
    ~f.preserve /\ f.enabled /\ (~f.source \/ f.code \in {"INTEGRITY_FAILED","SECURITY_REJECTED","HTTP_ERROR"})],
  Desktop |-> [f \in [desktopShell:BOOLEAN,store:BOOLEAN,version:BOOLEAN,compatible:BOOLEAN,blocked:BOOLEAN] |->
    IF f.store \/ (f.desktopShell /\ (~f.version \/ ~f.compatible \/ f.blocked)) THEN "Reject" ELSE "Control"],
  Prepare |-> [f \in [desktop:BOOLEAN,mac:BOOLEAN,bundle:BOOLEAN,forced:BOOLEAN,store:BOOLEAN] |->
    IF f.bundle \/ f.forced \/ f.store THEN "Skip" ELSE IF f.mac THEN "Mac" ELSE IF f.desktop THEN "Quit" ELSE "Skip"],
  Quarantine |-> [f \in [desktopShell:BOOLEAN,code:Codes] |-> f.desktopShell /\ f.code = "INTEGRITY_FAILED"],
  DiffRepair |-> [f \in [failed:BOOLEAN,same:BOOLEAN,changed:BOOLEAN,ignored:BOOLEAN,other:BOOLEAN,frozen:BOOLEAN,exhausted:BOOLEAN] |->
    f.failed /\ f.same /\ f.changed /\ ~(f.ignored /\ f.other) /\ (~f.frozen \/ f.exhausted)],
  RecoverInstall |-> [f \in [install:BOOLEAN,location:BOOLEAN] |-> ~f.install /\ ~f.location],
  Wake |-> [f \in [status:Wire,retryable:BOOLEAN,missing:BOOLEAN,exhausted:BOOLEAN] |->
    ~f.missing /\ f.status \in Failures /\ f.retryable /\ ~f.exhausted],
  Foreground |-> [f \in [status:Wire,retryable:BOOLEAN,forced:BOOLEAN] |->
    IF f.status \in Transfers THEN f.status ELSE IF f.status \in Broken /\ f.retryable THEN "Recover"
    ELSE IF f.status = "ready" THEN "Ready" ELSE IF f.status = "updateIncomplete" /\ ~f.forced THEN "Idle" ELSE "Fetch"],
  AutoStart |-> [f \in [notify:BOOLEAN,desktopShell:BOOLEAN,auto:BOOLEAN,same:BOOLEAN,store:BOOLEAN,rollback:BOOLEAN] |->
    IF ~f.same \/ ~f.notify \/ f.store \/ ~(f.auto \/ f.rollback) THEN "Ignore"
    ELSE IF f.desktopShell THEN "CheckPreference" ELSE "Start"],
  ShowError |-> [f \in [silent:BOOLEAN,seamless:BOOLEAN] |-> ~f.silent /\ ~f.seamless],
  Visible |-> [f \in [silent:BOOLEAN,seamless:BOOLEAN,ready:BOOLEAN,manualInstall:BOOLEAN] |->
    VisibleUI(f.silent,f.seamless,f.ready,f.manualInstall)],
  ClearCache |-> [f \in [staged:BOOLEAN] |-> IF f.staged THEN "Keep" ELSE "Reset"],
  WithdrawSeed |-> [f \in [pending:BOOLEAN,status:Wire] |->
    IF f.pending THEN "Pending"
    ELSE IF f.status \in Checkpoints THEN "Ready"
    ELSE IF f.status = "downloadPackageFailed" THEN "RetryDownload"
    ELSE "Recovery"]
]
\* The CLI instantiates the policy. Make every check reachable from
\* ValidDecision even when the model checker skips imported assumptions.
PolicyChecks ==
  /\ (\A f \in DOMAIN MachineRules.OpenUpdate :
        f.forcedMenu => MachineRules.OpenUpdate[f] = "Preview")
  /\ (\A f \in DOMAIN MachineRules.CapsuleRoute :
        MachineRules.CapsuleRoute[f] = "Capsule" => f.details /\ ~f.forced /\ (f.preview => f.started))
  /\ (\A f \in DOMAIN MachineRules.CapsuleForce :
        f.forced /\ (f.open \/ f.replacing \/ (f.active /\ f.shell /\ ~f.wasForced)) => MachineRules.CapsuleForce[f])
  /\ (\A f \in DOMAIN MachineRules.ToolboxDot :
        f.firmware \/ f.xfpMissing => MachineRules.ToolboxDot[f])
  /\ (\A f \in DOMAIN MachineRules.CapsuleDialog :
        MachineRules.CapsuleDialog[f] = "Display" => ~f.locked /\ ~f.done /\ ~f.forced /\ (f.manual \/ f.details))
  /\ (\A f \in DOMAIN MachineRules.CapsuleConfirm :
        /\ (MachineRules.CapsuleConfirm[f] = "Details" => ~f.locked /\ f.sameRelease /\ f.details /\ f.started)
        /\ (MachineRules.CapsuleConfirm[f] = "Confirm" => ~f.locked /\ f.same))
  /\ (\A f \in DOMAIN MachineRules.CapsuleHandoff :
        /\ (MachineRules.CapsuleHandoff[f] = "Download" => f.sameRelease /\ f.sameIntent /\ f.details /\ ~f.forced)
        /\ (~f.forced /\ f.details /\ f.sameRelease /\ ~f.sameIntent /\ Started(f.status) => MachineRules.CapsuleHandoff[f] = "Details")
        /\ (f.forced => MachineRules.CapsuleHandoff[f] = "Reconcile"))
  /\ (\A f \in DOMAIN MachineRules.CapsuleReplacement :
        /\ (MachineRules.CapsuleReplacement[f] = "Details" <=> ~f.forced /\ ~f.changed /\ f.details /\ f.advanced)
        /\ (MachineRules.CapsuleReplacement[f] = "Preview" => ~f.forced /\ f.changed /\ f.details /\ f.notify /\ (f.manual \/ (f.silent /\ ~f.autoDownload))))
  /\ (\A f \in DOMAIN MachineRules.DesktopArtifact :
        MachineRules.DesktopArtifact[f] = "Continue" => f.allowed /\ ~f.force /\ ~f.changed)
  /\ (\A f \in DOMAIN MachineRules.DesktopArtifact :
        MachineRules.DesktopArtifact[f] = "RecheckAuto" <=>
          (f.allowed /\ ~f.force /\ f.changed /\ f.manualToSilent /\ f.sameArtifact))
  /\ (\A f \in DOMAIN MachineRules.LaunchSlot :
       /\ (MachineRules.LaunchSlot[f]="Wait" <=> f.lease /\ f.pending)
       /\ (MachineRules.LaunchSlot[f]="Acquire" <=> ~f.lease))
  /\ (\A f \in DOMAIN MachineRules.PostUpdateSurface : f.standalone => MachineRules.PostUpdateSurface[f] = "Defer")
  /\ (\A f \in DOMAIN MachineRules.DownloadProbe : MachineRules.DownloadProbe[f] = "Superseded" <=> ~f.same)
  /\ Decide("Gate","PackageMissing") = Wait("Recovery")
  /\ Decide("StartupCheck","Withdrawn") = <<"Stopped","Retire">>
  /\ Decide("StartupCheck","Missing") = <<"Confirm","ApplyPending">>
  /\ Decide("StartupCheck","InvalidTask") = <<"Stopped","Retire">>
  /\ Decide("StartupCheck","LegacyReady") = <<"LegacyTask","MigrateLegacy">>
  /\ Decide("StartupCheck","TaskPresent") = <<"StartupCheck","ReadStartupTask">>
  /\ Decide("LegacyTask","Migrated") = Decide("StartupCheck","TaskPresent")
  /\ Decide("CheckLater","Eligible") = <<"Recovery","ClaimReentry">>
  /\ Decide("RetryDownload","Available") = Enqueue
  /\ (\A f \in DOMAIN MachineRules.CheckOffline :
        ~f.manual => MachineRules.CheckOffline[f] = "WaitRetry")
  /\ (\A f \in DOMAIN MachineRules.MenuOffer :
        ~f.update => MachineRules.MenuOffer[f] = "UpToDate")
  /\ (\A f \in DOMAIN MachineRules.PreferenceOutcome :
        ~f.enabled => MachineRules.PreferenceOutcome[f] = "AutoOff")
  /\ (\A f \in DOMAIN MachineRules.TaskGate : MachineRules.TaskGate[f] = "Allowed" <=> ~f.conflict /\ ~f.quarantined /\ ~f.expired /\ ~f.missing)
  /\ (\A f \in DOMAIN MachineRules.StoreProbe : MachineRules.StoreProbe[f] = "Active" => f.active /\ f.same)
  /\ (\A f \in DOMAIN MachineRules.DownloadProbe : MachineRules.DownloadProbe[f] = "Downloaded" => f.same /\ ~f.failed /\ f.receipt)
  /\ (\A f \in DOMAIN MachineRules.QueueProbe : MachineRules.QueueProbe[f] = "Stored" <=> f.same /\ f.valid)
  /\ (\A f \in DOMAIN MachineRules.ForegroundOwner :
        f.owned /\ f.ready /\ ~f.installed => MachineRules.ForegroundOwner[f] = "Wait")
  /\ (\A f \in DOMAIN MachineRules.ForegroundOwner :
        f.ready /\ ~f.installed /\ ((f.retired /\ ~f.manualExpired) \/ f.control # "Allow") => MachineRules.ForegroundOwner[f] = "Wait")
  /\ (\A f \in DOMAIN MachineRules.InstallerSlot :
        MachineRules.InstallerSlot[f] = "Acquire" => ~f.bg /\ ~f.ui /\ ~f.busy)
  /\ (\A f \in DOMAIN MachineRules.ActivationResult :
        ~f.same => MachineRules.ActivationResult[f] = "Superseded")
  /\ (\A f \in DOMAIN MachineRules.DeferredTarget :
        MachineRules.DeferredTarget[f] = "Continue" => f.same /\ f.present)
  /\ (\A f \in DOMAIN MachineRules.NoticeDisplay :
        MachineRules.NoticeDisplay[f] = "Present" => ~f.expired /\ ~f.approval /\ ~f.locked)
  /\ (\A f \in DOMAIN MachineRules.NoticeClaim :
        MachineRules.NoticeClaim[f] = "Claimed" => f.same /\ f.installed /\ ~f.seen /\ ~f.busy)
  /\ (\A f \in DOMAIN MachineRules.NoticeAck :
        MachineRules.NoticeAck[f] = "Record" => f.owner /\ f.presented /\ ~f.expired)
  /\ (\A f \in DOMAIN MachineRules.CompletionMarker :
        MachineRules.CompletionMarker[f] = "Commit" => f.same /\ f.installed /\ ~f.seen)
  /\ (\A f \in DOMAIN MachineRules.RecoveryStatus :
        f.postTask /\ f.installed => MachineRules.RecoveryStatus[f] = "Discard")
  /\ (\A s \in Wire : MayCommit(s,"ready") => s \in {"verifyPackage","ready"})
  /\ (\A f \in DOMAIN MachineRules.Receipt :
        MachineRules.Receipt[f] \in DOMAIN ReceiptStages => f.valid /\ ~f.unsafe)
  /\ (\A f \in DOMAIN MachineRules.Control : f.ignored /\ f.boot => MachineRules.Control[f] # "Allow")
  /\ (\A f \in DOMAIN MachineRules.AdmitCheck :
        f.resume /\ MachineRules.AdmitCheck[f] => f.status \in {f.step, f.step \o "Failed"})
  /\ (\A f \in DOMAIN MachineRules.ArchiveResult :
        MachineRules.ArchiveResult[f] = "DiffDownloaded" => f.bundle /\ f.allowed /\ f.diff)
  /\ (\A f \in DOMAIN MachineRules.DirectUpdate :
        MachineRules.DirectUpdate[f] = "Restart" => f.bundle /\ f.status = "ready")
  /\ (\A f \in DOMAIN MachineRules.ColdReady :
        MachineRules.ColdReady[f] = "InstallBundle" => f.receipt /\ f.seamless /\ ~f.prompted)
  /\ (\A f \in DOMAIN MachineRules.CompareRelease :
        MachineRules.ReleaseKind[[reason |-> MachineRules.CompareRelease[f]]] \in Rollbacks =>
          f.app = "Equal" /\ f.rollback /\ (f.bundle = "Older" \/ (f.bundle = "Absent" /\ f.custom)))
  /\ (\A f \in DOMAIN MachineRules.TaskWrite :
        f.phase \in BusyPhase => MachineRules.TaskWrite[f] \notin {"Replace","Retain"})
  /\ (\A f \in DOMAIN MachineRules.Reenter :
        MachineRules.Reenter[f] = "Eligible" => f.target /\ ~(f.shell /\ f.store) /\ (f.manual \/ f.notified))
  /\ (\A f \in DOMAIN MachineRules.Foreground :
        MachineRules.Foreground[f] = "Recover" => RecoveryChoice([status |-> f.status, timer |-> FALSE, retryable |-> f.retryable, exhausted |-> FALSE]) = "ReadControl")
  /\ (\A f \in DOMAIN MachineRules.TransferEntry :
        MachineRules.TransferEntry[f] \in {"ResumeFetch","ResumeVerify","ResumePackage"} => f.valid)
  /\ (\A f \in DOMAIN MachineRules.TrustedReceipt : MachineRules.TrustedReceipt[f] => f.valid /\ ~f.unsafe)
  /\ (\A f \in DOMAIN MachineRules.Discovery :
        MachineRules.Discovery[f] = "Schedule" => f.custom /\ f.empty)
  /\ (\A f \in DOMAIN MachineRules.RestartGate :
        f.desktop /\ f.source = "Capsule" => MachineRules.RestartGate[f] = "Probe")
  /\ (\A f \in DOMAIN MachineRules.Sweep :
        MachineRules.Sweep[f] = "Clear" => ~f.blocked /\ (f.apk => f.android /\ f.status = "done"))
  /\ (\A f \in DOMAIN MachineRules.Discovery :
        MachineRules.Discovery[f] = "Withdraw" => f.empty /\ ~f.custom /\ f.withdraw /\ f.kind = "none")
  /\ (\A f \in DOMAIN MachineRules.StartupConsent :
        f.unresolved \/ f.store \/ (~f.rollback /\ f.withdrawn) => MachineRules.StartupConsent[f] = "Retire")
  /\ (\A f \in DOMAIN MachineRules.RetainTask :
        f.same /\ ~f.rollback /\ f.consent => MachineRules.RetainTask[f] = "Retire")
  /\ (\A f \in DOMAIN MachineRules.CompletionCommit :
        MachineRules.CompletionCommit[f] = "Commit" => f.same /\ f.installed /\ ~f.locked /\ ~f.defer)
  /\ (\A f \in DOMAIN MachineRules.Activated :
        f.bundle /\ f.rollback /\ ~f.equal => ~MachineRules.Activated[f])
  /\ (\A f \in DOMAIN MachineRules.RevisionWrite :
        MachineRules.RevisionWrite[f] = "Commit" => f.same /\ (~f.busy \/ f.owner))
  /\ (\A f \in DOMAIN MachineRules.AutoStart :
        MachineRules.AutoStart[f] # "Ignore" => f.same /\ f.notify /\ ~f.store /\ (f.auto \/ f.rollback))
  /\ (\A f \in DOMAIN MachineRules.CompletionCommit :
        MachineRules.CompletionCommit[f] = "Commit" => f.same /\ f.installed /\ ~f.defer /\ ~f.locked)
  /\ (\A f \in DOMAIN MachineRules.RestartCheckpoint :
        f.retry => MachineRules.RestartCheckpoint[f] # "Apply")
  /\ (\A f \in DOMAIN MachineRules.InstallRequest :
        MachineRules.InstallRequest[f] = "RestartOnly" => f.same /\ f.failed /\ f.pending /\ Decide("Restart","InstallNow")[2] = "RestartOnly")
  /\ (\A b \in CommandBoundaries : b[3] = "separate" =>
        /\ b[4] = (IF b[2] = "PackageLost" THEN "Recovery" ELSE Start)
        /\ b[5] = (IF b[2] = "Accept" THEN "Transfer" ELSE b[2]))
  /\ (\A f \in DOMAIN MachineRules.QueueCommit :
        (MachineRules.QueueCommit[f] = "Publish") = (f.result # "Rejected"))
  /\ (\A f \in DOMAIN MachineRules.TaskLoss :
        f.conflict => MachineRules.TaskLoss[f] = "Skip")
  /\ (\A f \in DOMAIN MachineRules.TaskClock :
        (f.expired => MachineRules.TaskClock[f] = "Expired") /\
        (MachineRules.TaskClock[f] = "Check" => f.phase = "pending" /\ ~f.expired))
  /\ (\A f \in DOMAIN MachineRules.RefreshOwner :
        (f.running \/ f.applied) => MachineRules.RefreshOwner[f] = "InspectActivation" /\ Decide("Confirm","Refresh")[2] = "InspectActivation")
  /\ (\A f \in DOMAIN MachineRules.CompletionGate :
        f.locked => MachineRules.CompletionGate[f] # "Finalize")
  /\ (\A f \in DOMAIN MachineRules.StartOffer :
        /\ ((f.auto \/ ~f.update) /\ ~f.notify => MachineRules.StartOffer[f] = "NoChange")
        /\ (f.ready /\ f.shell /\ f.retryForce /\ f.update /\ ~f.auto /\ ~f.prompted => MachineRules.StartOffer[f] = "ShellNewer"))
  /\ (\A f \in DOMAIN MachineRules.Desktop :
        MachineRules.Desktop[f] \in {"Reject","Control"} /\ (f.store => MachineRules.Desktop[f] = "Reject"))
  /\ (\A f \in DOMAIN MachineRules.DesktopCheck :
        (MachineRules.DesktopCheck[f] = "ReadBuild") <=> (f.ready /\ f.shell))
  /\ (\A f \in DOMAIN MachineRules.Recovery :
        ~f.timer /\ f.exhausted => MachineRules.Recovery[f] = "Rejected")
  /\ (\A f \in DOMAIN MachineRules.ClearCache :
        (MachineRules.ClearCache[f] = "Keep") <=> f.staged)
  /\ (\A f \in DOMAIN MachineRules.SyncPrompt :
        /\ (~f.update => MachineRules.SyncPrompt[f] = "Ignore")
        /\ (f.status = "ready" /\ f.forced /\ f.pendingForce /\ f.update /\ ~f.prompted => MachineRules.SyncPrompt[f] = "Force"))
  /\ Decide("Confirm","ManualRequired") = <<"ManualInstall","EnterManual">>
  /\ (\A f \in DOMAIN MachineRules.HandoffOutcome :
        (MachineRules.HandoffOutcome[f] = "ManualRequired") <=> f.manual)
  /\ (\A f \in DOMAIN MachineRules.WithdrawSeed :
        Decide(MachineRules.WithdrawSeed[f],"Withdraw") = <<"Stopped","Retire">>)
  /\ (\A f \in DOMAIN MachineRules.FailureTimer :
        (MachineRules.FailureTimer[f] = "Freeze") <=> (f.downloading /\ f.terminal /\ f.exhausted))
  /\ (\A f \in DOMAIN MachineRules.ReadyBundleSync :
        /\ (MachineRules.ReadyBundleSync[f] = "Restore" => f.readyUpgrade /\ f.update /\ ~f.blocked /\ f.auto /\ f.empty /\ ~f.forced)
        /\ (MachineRules.ReadyBundleSync[f] = "Promote" <=> f.readyUpgrade /\ f.update /\ ~f.blocked /\ f.forced /\ ~f.wasForced))
  /\ (\A f \in DOMAIN MachineRules.AutoPublish :
        /\ (MachineRules.AutoPublish[f] = "Download" => f.notify /\ f.download)
        /\ (MachineRules.AutoPublish[f] = "Force" => (f.notify \/ f.promoted) /\ f.background /\ f.forced)
        /\ (~f.notify /\ f.promoted /\ f.background /\ f.forced => MachineRules.AutoPublish[f] = "Force"))
  /\ (\A f \in DOMAIN MachineRules.ProcessLaunch :
        f.desktop /\ ~f.shell /\ f.upgrade => MachineRules.ProcessLaunch[f])
  /\ (\A f \in DOMAIN MachineRules.DropPending :
        f.pending /\ f.same => MachineRules.DropPending[f] = f.forceBundle)
  /\ (\A f \in DOMAIN MachineRules.PreviewAction :
        f.extension => MachineRules.PreviewAction[f] = "HelpLink")
  /\ (\A f \in DOMAIN MachineRules.VersionUpToDate :
        (MachineRules.VersionUpToDate[f] => ~f.hidden) /\
        ((~f.missing /\ (~f.sameApp \/ ~f.sameBundle)) => ~MachineRules.VersionUpToDate[f]))
  /\ (\A f \in DOMAIN MachineRules.HeaderSurface :
        LET surface == MachineRules.HeaderSurface[f]
        IN /\ ((f.mode = "Seamless" /\ f.status # "manualInstall") => surface \notin {"CapsuleActive","Button"})
           /\ ((f.needUpdate /\ f.status = "manualInstall") => surface = "Button")
           /\ ((f.mode = "Silent" /\ f.autoDownload /\ f.needUpdate /\ f.shell /\ ~f.store /\ f.source /\ f.status # "manualInstall")
               => (surface = "CapsuleActive" <=> f.status \in Transfers \cup Failures \cup {"ready"})))
  /\ (\A f \in DOMAIN MachineRules.SettingsVersionItem :
        (f.needUpdate /\ f.manualInstall) => MachineRules.SettingsVersionItem[f] = "Upgrade")
  /\ (\A f \in DOMAIN MachineRules.Capsule :
        f.status = "manualInstall" => MachineRules.Capsule[f] = "Manual")
  /\ (\A f \in DOMAIN MachineRules.VerifyReceipt :
        (f.status \in {"ready","manualInstall"} /\ f.code = "UNKNOWN" /\ f.step = "none") => MachineRules.VerifyReceipt[f] = "done")
  /\ (\A f \in DOMAIN MachineRules.QuitConsent :
        LET modes == {f.queued,f.captured,f.live}
        IN MachineRules.QuitConsent[f] <=> (modes = {"Manual"} \/ modes \subseteq {"Silent","Seamless"}))
  /\ (\A f \in DOMAIN MachineRules.ResumeDesktop :
        MachineRules.ResumeDesktop[f] <=> (f.desktop /\ f.ready /\ f.shell /\ ~f.forced /\ ~f.store /\ ~f.installed))

Terminal(s) == s \in {"Completed","Stopped","TransportDone"}
ValidDecision(s,e,r) ==
  /\ (s = Start /\ e = "Transfer" => Assert(PolicyChecks, "Invalid policy or command entry"))
  /\ (r[2] = "EnterManual" => s = "Confirm" /\ e = "ManualRequired" /\ r[1] = "ManualInstall")
  /\ (s = "Prepare" /\ e = "Transient" => r = <<"RetryPackage","RecordFailure">>)
  /\ (s = "Refreshing" /\ e = "Superseded" => r = Stop)
  /\ (r[2] = "KeepRetry" => e \in DOMAIN ReceiptStages)
  /\ (r[2] = "RenewLink" => e = "UrlExpired" /\ s \in {Stage("Request",i) : i \in 1..(MaxAttempts-1)})
  /\ (r[2] = "RevalidateAndApply" => s \in {"Gate","ManualGate"} /\ e = "Allowed")
  /\ (r[2] = "DisableDiff" => s \in {"SignatureCheck","Package"} /\ e = "DiffMissing")
  /\ (r[2] = "PrepareTarget" => (s = "Package" /\ e = "PackageValid"))
  /\ (r[2] = "Finalize" => s = "AwaitUnlock" /\ e \in {"Unlocked","Startup"})
  /\ (r[1] = "Completed" /\ s # "Completed" => s = "Committing" /\ e = "Committed")
  /\ (r[2] = "ShowChangelog" => s = "Completion" /\ e \in {"Manual","Force"})
  /\ (r[2] = "NotifyDesktop" => s = "Completion" /\ e = "DesktopPackage")
  /\ (r[2] = "Quarantine" => e = "BootFailed" \/ (s = "Launch" /\ e = "RestartError"))
  /\ (e \in {"Rejected","ActionFailed","Exhausted","Superseded"} => r[1] = "Stopped" \/ r = <<"Freezing","Freeze">> \/ r = Fail \/ r = Wait(s))
  /\ (s \in {"Forced","ForcedStore"} /\ e = "Cancel" => r = Wait(s))
  /\ (s = "Cold" /\ e = "InstallNow" => r = Wait(s))
  /\ (s = "Launch" /\ e = "Startup" => r = <<"Launching","ReconcileLaunch">> /\ Resume(r[2]) = "InspectLaunch")
  /\ (s = "Pending" /\ e = "Startup" => r = StartupCheck)
  /\ (s \in {"Deferred","RetryTask","Gate"} /\ e = "InstallNow" => r = Gate)
  /\ (s = "Restart" /\ e = "InstallNow" => r = <<"Confirm","RestartOnly">>)
  /\ (s = "Confirm" /\ e = "Refresh" => r = Inspect)
  /\ (s = "Pausing" /\ e = "Superseded" => r = Stop)
  /\ (s \in Reviewable \ {"Offer"} /\ e = "Refresh" => r = <<s,"ReadRevision">>)
  /\ (Terminal(s) => r = Wait(s))

\* Verification facts are finite. Exact versions, clocks, revocation and
\* identity checks belong to the host. Never manufacture a missing receipt.
\* Keep all three observations in each TLC trace node without repeating field names.
ModeOf(f) == f[1]
ProofOf(f) == f[2]
FullOnlyOf(f) == f[3]
InitialFacts == <<"","",FALSE>>
Possible(f,a,o) ==
  /\ (a = "ReadMode" /\ o = "ManualDesktop" => FullOnlyOf(f))
  /\ (a = "ReadArtifact" /\ FullOnlyOf(f) => o # "DiffEligible")
  /\ (a = "ReadReceipt" /\ FullOnlyOf(f) => o \notin DOMAIN ReceiptStages)
  /\ (o \in {"DiffDownloaded","DiffChanged","DiffWithdrawn","DiffMissing"} => ~FullOnlyOf(f))
  /\ (a = "ReadReadyMode" /\ ModeOf(f) # "" => o \in {ModeOf(f),"Replaced"})
  /\ (a = "ReadRollback" /\ o \in {"OlderCustom","AlreadyBuiltin"} => ModeOf(f) \in {"Rollback",""})
AdvanceFacts(f,s,e,a,o) ==
  LET op == Decide(s,e)[2]
      safe ==
        /\ Assert(e \notin {"Rejected","ActionFailed"} \/ Decide(s,e) \in {Stop,Fail}, "Rejected or failed effect must stop")
        /\ Assert(op \notin {"DownloadFull","DownloadDiff"} \/ ProofOf(f) = "selected", "Download without target")
        /\ Assert(op # "DisableDiff" \/ e = "DiffMissing", "Invalid full-only retry")
        /\ Assert(op \notin {"FetchSignature","FetchFullSignature"} \/ ProofOf(f) = "downloaded", "Missing download receipt")
        /\ Assert(op \notin {"VerifySignature","VerifyFullSignature"} \/ ProofOf(f) = "fetched", "Missing signature")
        /\ Assert(op # "OpenStore" \/ Resume(op) = "InspectStore", "Blind store replay")
        /\ Assert(op \notin {"CheckPackage","CheckFullPackage"} \/ ProofOf(f) = "signed", "Unsigned package")
        /\ Assert(op # "PrepareTarget" \/ ProofOf(f) = "checked", "Unverified package")
        /\ Assert(op \notin {"QueueTarget","QueueRollback"} \/ ProofOf(f) = "ready", "Unprepared task")
        /\ Assert(op # "ApplyPending" \/ (s = "StartupCheck" /\ e \in {"PendingValid","Missing"} /\ Resume(op) = "InspectActivation"), "Invalid queued handoff")
        /\ Assert(op # "RevalidateAndApply" \/ ProofOf(f) = "gate", "Unsafe apply")
        /\ Assert(op \notin {"ShowChangelog","NotifyDesktop"} \/ ProofOf(f) = "active", "Unconfirmed UI success")
        /\ Assert(op # "Finalize" \/ ProofOf(f) = "active" \/ s = "AwaitUnlock", "Missing activation evidence")
        /\ Assert(op \notin {"RevalidateAndApply","RestoreBuiltin","RestartOnly"} \/ Resume(op) = "InspectActivation", "Blind handoff replay")
        /\ Assert(op = "None" \/ Resume(op) # "None", "Blocked recovery")
      \* A new release lookup cannot inherit the previous artifact's proof.
      \* After a final rejection no action can consume the old evidence.
      reset == Terminal(Decide(s,e)[1]) \/ Decide(s,e)[1] = "CheckLater"
               \/ o \in {"ActionFailed","Rejected","Superseded"}
               \/ op \in {"ReadRelease","QueueTarget","QueueRollback","ReadStartup","RevalidateAndApply","RestoreBuiltin"}
  IN IF safe THEN [f EXCEPT
        ![3] = ~reset /\ (FullOnlyOf(f) \/ o \in {"ShellNewer","FullOnly","Marked","DiffWithdrawn"}),
        ![1] = CASE o = "BundleOlder" -> "Rollback"
                      [] a = "ReadMode" -> o
                      [] reset -> ""
                      [] OTHER -> ModeOf(f),
        ![2] = CASE o \in {"Active","Aligned"} \/ (op = "Finalize" /\ s = "AwaitUnlock") -> "active"
                       [] reset \/ op \in {"ReadRollback","ReadRecoveryBudget"} \/ o \in {"Cancelled","Missing","DiffMissing","Marked","UrlExpired"} -> ""
                       [] o \in {"FullOnly","DiffEligible"} -> "selected"
                       [] o \in {"FullDownloaded","DiffDownloaded","ResumeFetch","RetryFetchOnly"} -> "downloaded"
                       [] o \in {"FullFetched","Fetched","ResumeVerify","RetrySignature"} -> "fetched"
                       [] o \in {"FullSigned","SignatureValid","ResumePackage","RetryArchive"} -> "signed"
                       [] op = "PrepareTarget" /\ o = "Transient" -> "signed"
                       [] o = "PackageValid" -> "checked"
                       [] o = "Published" \/ op = "ReadReadyMode" -> "ready"
                       [] o = "Allowed" -> "gate"
                       [] OTHER -> ProofOf(f)]
     ELSE f
=============================================================================
\* @action ReadReentry 重新核对目标、渠道、策略与回执
\* @event Eligible 当前目标可重新进入传输
\* @event Ineligible 当前条件不允许传输
\* @state Artifact 选择下载方式
\* @state Assess 检查更新
\* @state Channel 确认安装渠道
\* @state CheckLater 等待下次检查
\* @state Cold 等待下次启动
\* @state Compare 比较版本
\* @state Committing 后台重新核对版本并提交完成回执
\* @event NoticePrepared 展示内容已就绪
\* @event Committed 完成回执已确认
\* @state Completed 更新完成
\* @state Confirm 确认是否生效
\* @state Deferred 本次启动暂缓安装
\* @state Downloading 下载应用或资源包
\* @state Forced 强制更新提示
\* @state ForcedStore 强制商店更新
\* @state FullOnly 禁用当前增量包
\* @state Gate 检查安装条件
\* @state Incomplete 等待用户重试
\* @state Missing 判断缺失的回滚包
\* @state Mode 读取更新方式
\* @state Offer 等待用户决定
\* @state OptIn 等待同意下载
\* @state Package 检查待安装包
\* @state Paused 下载已暂停
\* @state Launch 后台启动
\* @state Launching 核对持久化任务与实际版本
\* @action ReconcileLaunch 处理启动任务
\* @action InspectLaunch 中断后重读任务，检查原生回执
\* @state Pending 等待安装
\* @state Preference 读取自动下载设置
\* @state Prepare 准备安装文件
\* @state Ready 等待点击安装
\* @state Recovery 等待恢复检查
\* @state Refreshing 清理已变更的下载
\* @state Restart 等待重新启动应用
\* @state RetryDownload 等待续传
\* @state RetryFetch 等待重试获取签名
\* @state RetryPackage 等待重试完整包检查
\* @state RetryTask 等待重试启动任务
\* @state RetryVerify 等待重试验签
\* @state SignatureCheck 校验签名与制品
\* @state SignatureFile 获取或核对签名参数
\* @state StartupCheck 核对启动任务
\* @state Freezing 写入冻结记录
\* @state Stopped 本次更新已停止
\* @state Store 等待前往商店
\* @action AssessTarget 比较应用版本和资源版本
\* @action CheckGate 检查当前能否安装
\* @action CheckPackage 核对安装包
\* @action ClearBuiltin 清理内置版本任务
\* @action ClearOldDownload 清理旧下载并核对目标
\* @action DisableDiff 标记本次会话只下载全量包
\* @action DownloadFull 下载全量包
\* @action DownloadDiff 优先下载增量包，允许 SDK 回退全量
\* @action FetchSignature 准备签名参数或下载签名
\* @action Finalize 确认完成并收尾
\* @action Freeze 暂停后续自动尝试
\* @action InspectActivation 核实新版本是否生效
\* @action InspectBuiltin 核对内置版本恢复任务
\* @action InspectDownload 检查下载收据与当前任务
\* @action InspectQueue 核对安装任务是否写入
\* @action InspectRollback 核对回滚任务是否写入
\* @action InspectStore 核对商店更新结果
\* @action OpenStore 打开应用商店
\* @action PrepareTarget 准备安装或退出交接
\* @action Quarantine 隔离异常版本
\* @action QueueBuiltin 安排恢复内置版本
\* @action QueueRollback 安排下次启动回滚
\* @action QueueTarget 保存安装任务
\* @action RequestTransfer 提交下载请求并等待独立传输命令
\* @action ReadArtifact 选择允许增量或仅全量
\* @action ReadBudget 检查本阶段重试次数
\* @action ReadChannel 确认安装渠道
\* @action ReadMode 读取更新方式
\* @action ReadPreference 检查自动下载设置
\* @action ReadReadyMode 确认准备后的安装方式
\* @action ReadRecoveryBudget 检查整个流程的重试次数
\* @action ReadRelease 读取最新发布信息
\* @action ReadRevision 检查发布信息有无变化
\* @action ReadRollback 判断缺失的回滚目标
\* @action ReadStartup 检查启动时的安装任务
\* @action RestartOnly 仅重新启动应用
\* @action RestoreBuiltin 恢复内置版本
\* @action Retire 停用旧任务
\* @action RevalidateAndApply 重新核实后交给系统安装
\* @action ShowForced 显示强制更新页
\* @action ShowForcedReady 提示必须安装
\* @action ShowForcedStore 显示强制商店更新页
\* @action ShowOffer 展示可选更新
\* @action ShowReady 提示确认安装
\* @action ShowStore 提示前往应用商店
\* @action VerifySignature 交给宿主验签和处理增量
\* @event Accept 用户确认继续
\* @event Active 新版本已经生效
\* @event Aligned 当前版本与目标一致
\* @event Allowed 允许安装
\* @event AlreadyBuiltin 已在使用内置版本
\* @event AlreadyTried 本次启动已尝试过
\* @event AutoEnabled 用户打开自动下载
\* @event AutoOff 自动下载已关闭
\* @event Available 还有重试次数
\* @event BootFailed 上次启动失败
\* @event BuildChanged 应用构建已变更
\* @event BundleNewer 有新版资源包
\* @event BundleOlder 目标资源版本更旧
\* @event Busy 当前忙，暂不能安装
\* @event Cancel 用户点击取消
\* @event Cancelled 操作被取消
\* @event Check 发起更新检查
\* @event Compare 需要比较版本
\* @event Corrupt 文件损坏
\* @event Deferred 暂缓执行
\* @event DiffChanged 增量内容已替换
\* @event DiffDownloaded 已取得增量包
\* @event DiffEligible 允许 SDK 尝试增量
\* @event DiffMissing 缺包且存在增量信息
\* @event DiffWithdrawn 增量已撤回或信息不完整
\* @event Direct 允许直接安装
\* @action CommitCompletion 串行提交完成回执，首次提交后才允许展示
\* @event Unconfirmed 已请求外部打开，系统未提供结果
\* @state Builtin 写入内置版本恢复任务
\* @state Queue 写入待安装队列
\* @state CheckOffline 判断检查失败后的离线处理方式
\* @state LegacyTask 迁移旧版桌面待安装状态
\* @action HandleCheckOffline 根据触发入口决定离线重试或提示
\* @action MigrateLegacy 将旧版就绪记录补齐为持久化任务
\* @event TaskPresent 已读取现有持久化任务
\* @action ReadStartupTask 核对现有或本次迁移写入的启动任务
\* @action ClaimReentry 认领续传会话并扣减恢复配额
\* @action ShowOptIn 提示用户确认或开启自动下载
\* @action ShowUpdateDetails 打开更新详情与进度面板
\* @action ShowCheckRetry 提示检查失败并允许重试
\* @action ShowUpToDate 提示当前已是最新版本
\* @event WaitRetry 转入后台等待下次检查
\* @event ShowDetails 展示本地已有传输或更新详情
\* @event PromptRetry 弹窗提示网络异常并可重试
\* @event ActiveTransfer 当前已有进行中或已就绪的更新任务
\* @event UpToDate 当前已是最新版本
\* @event InvalidTask 持久化任务结构非法
\* @event Migrated 旧版待安装记录已迁移为标准任务
\* @action ApplyPending 复核队列并交给安装器
\* @action Acknowledge 清理已经生效的回执
\* @action LogBackoff 记录重试等待
\* @action RetryInterrupted 恢复中断的安装任务
\* @action RejectMismatch 拒绝未生效的资源包
\* @event RetryScheduled 已持久化下一次重试时间
\* @event ReceiptExpired 交接回执已到期
\* @action ExpireTask 清理过期的安装任务
\* @action ReadPrompt 核对提示的版本、策略、商店地址和锁状态
\* @action DismissOffer 关闭更新提示
\* @action NotifyRestartFailure 通知重启失败
\* @state ManualGate 等待手动安装许可
\* @action CheckManualGate 复核手动安装许可
\* @event Enabled 已允许自动下载
\* @event Exhausted 重试次数已用完
\* @event Expired 任务已过期
\* @event Fetched 签名已就绪
\* @event Force 需要强制更新
\* @event ForcedStore 必须通过商店更新
\* @event Frozen 已暂停更新
\* @event FullDownloaded 已取得完整包
\* @event FullOnly 只能下载完整包
\* @event GraceExpired 等待确认已超时
\* @event HandedOff 已交给系统处理
\* @event InProgress 已有任务在执行
\* @event InstallNow 用户点击立即安装
\* @event Invalid 发布信息无效
\* @event LegacyReady 旧任务已准备好
\* @event Manual 需要用户手动更新
\* @event ManualDesktop 桌面端手动更新
\* @event Marked 已记录本次强制全量
\* @event Mismatch 版本核对不符
\* @event Missing 文件缺失
\* @event NoChange 无需更新
\* @event NoTask 没有待执行任务
\* @event NotDue 尚未到重试时间
\* @event NotStarted 尚未开始安装
\* @event Offline 暂时无法获取发布信息
\* @event OlderCustom 缺少旧版自定义资源
\* @event OtherTarget 其他更新目标
\* @event PackageValid 更新包检查通过
\* @event PendingValid 待安装任务有效
\* @event PolicyChanged 更新策略已变化
\* @event PreApplied 启动前已应用更新
\* @event Rechecked 已核实当前下载身份
\* @event Refresh 刷新发布信息
\* @event ActionFailed 执行报错或返回无效结果，停止本次操作
\* @event Rejected 请求或校验被拒绝
\* @event Replaced 更新目标已替换
\* @event RestartError 收到重启失败通知
\* @event RestartFailed 重启失败
\* @event RetryDue 收到重试请求
\* @event Rollback 需要回滚
\* @event Running 任务仍在运行
\* @event Seamless 无感更新
\* @event ShellNewer 有新版应用
\* @event SignatureValid 宿主验签成功
\* @event Silent 静默更新
\* @event Stale 返回的信息已过时
\* @event StaleRunning 运行中的任务已超时
\* @event Startup 应用启动
\* @event Store 通过应用商店更新
\* @event Stored 任务已保存
\* @event Superseded 已有其他版本替代
\* @event TargetChanged 更新目标已变化
\* @event Transient 暂时失败
\* @event Unchanged 发布信息没有变化
\* @event Unsupported 当前平台不支持
\* @event UrlExpired 下载链接已过期
\* @event Withdraw 主动撤销更新
\* @event Withdrawn 发布方撤回版本
\* @state Completion 选择更新成功后的提示
\* @state AwaitUnlock 等待解锁后再提示
\* @action ShowChangelog 准备更新说明
\* @action NotifyDesktop 刷新桌面更新横幅
\* @event DesktopPackage 桌面非强制直装更新
\* @event AlreadySeen 已看过更新说明
\* @event Unlocked 可恢复显示
\* @state Transfer 核对传输入口
\* @action ReadTransfer 读取已获准的传输阶段
\* @event Transfer 启动或恢复传输
\* @event BeginDownload 开始下载
\* @event ResumeFetch 已有下载记录，继续获取签名
\* @event ResumeVerify 继续验签
\* @event ResumePackage 继续校验包
\* @event Published 已交由后台发布就绪状态
\* @event DispatchReady 就绪后由宿主触发安装调度
\* @event RetrySignature 有可用验签回执
\* @event RetryFetchOnly 下载记录可用于重取签名
\* @event RetryArchive 已验签，继续包校验
\* @event InvalidReceipt 缺少有效回执，重新下载
\* @state Failing 本次传输失败
\* @state Pausing 正在取消
\* @state Reconciling 缺包恢复
\* @action CancelAttempt 取消当前任务
\* @action RecordFailure 记录失败并安排恢复
\* @action ReconcileMissing 核对缺包并恢复
\* @event Reconciled 已完成缺包恢复
\* @event Recorded 已记录结果
\* @event Unresolved 未能恢复
\* @event Transport 启动传输请求
\* @event Renew 刷新签名链接
\* @action RunRequest 执行原请求并检查任务预算
\* @action InspectRequest 检查上次请求是否已完成
\* @action RenewLink 获取新链接
\* @action RequestLink 请求签名链接
\* @action WaitNetwork 等待网络或退避
\* @action WaitLink 等待重新获取链接
\* @event Elapsed 等待完成
\* @event Renewed 已获取新链接
\* @event Succeeded 请求成功
\* @state TransportDone 请求完成
\* @state Request1 传输请求（第 1 次）
\* @state Request2 传输请求（第 2 次）
\* @state Request3 传输请求（第 3 次）
\* @state Request4 传输请求（第 4 次）
\* @state Request5 传输请求（第 5 次）
\* @state Request6 传输请求（第 6 次）
\* @state Fresh2 刷新链接后继续原请求（第 2 次）
\* @state Fresh3 刷新链接后继续原请求（第 3 次）
\* @state Fresh4 刷新链接后继续原请求（第 4 次）
\* @state Fresh5 刷新链接后继续原请求（第 5 次）
\* @state Fresh6 刷新链接后继续原请求（第 6 次）
\* @state Renew1 请求新链接（第 1 次）
\* @state Renew2 请求新链接（第 2 次）
\* @state Renew3 请求新链接（第 3 次）
\* @state Renew4 请求新链接（第 4 次）
\* @action ReadReceipt 核对失败阶段与本地回执
\* @action ResetRetry 清除无效回执并重置用户重试
\* @action KeepRetry 保留匹配回执并重置用户重试
\* @action InspectFull 核对全量下载结果
\* @action FetchFullSignature 获取全量签名
\* @action VerifyFullSignature 验证全量签名
\* @action CheckFullPackage 校验全量文件
\* @event FullFetched 已取得全量签名
\* @event FullSigned 全量签名有效
\* @action ReadMissingBudget 检查缺包恢复方式和剩余次数
\* @event PackageLost 缺包或损坏后申请恢复
\* @state Lost 下载文件缺失
\* @state Damaged 更新包损坏
\* @action ReadLossKind 核对缺包或损坏原因
\* @event DamagedShell 应用安装包损坏，等待用户重试
\* @event LimitReached 自动恢复次数用尽
\* @event PackageMissing 校验时安装包缺失
\* @state ManualInstall 等待用户手动安装
\* @action EnterManual 记录手动安装状态并清理自动交接
\* @event ManualRequired 需用户手动安装安装包
\* @stage assess 检查与打扰策略 | states: Assess,CheckOffline,CheckLater,Compare,Channel,Mode,Preference,Offer,Forced,OptIn,Store,ForcedStore,Recovery,Builtin | rules: CompareRelease,StartOffer,MenuOffer,HeaderSurface,SettingsVersionItem,VersionUpToDate,PreviewAction,CheckOffline,AutoPublish | summary: 版本比较裁决、商店/直装/扩展渠道分流、四档打扰策略（Force/Manual/Silent/Seamless）与离线兜底
\* @stage delivery 下载验签与容错 | states: Assess,Transfer,Artifact,Downloading,SignatureFile,SignatureCheck,Package,Prepare,FullOnly,Reconciling,Pausing,Paused,Failing,Incomplete,Recovery,Lost,Damaged,Freezing,RetryDownload,RetryFetch,RetryVerify,RetryPackage,Request*,Fresh*,Renew*,Refreshing,TransportDone | rules: TransferEntry,Artifact,VerifyReceipt,Capsule,FailureTimer,Control,RetryBudget,Recovery,Limits,Timing | summary: 四步安全传输流水线（下载→签名→验签→验包）、增量缺包降级全量、401/403 自动换链与 3 轮耗尽冻结 24h
\* @stage ready 就绪分流与安装门禁 | states: Ready,ManualGate,Queue,Pending,Cold,Confirm,ManualInstall | rules: DispatchMode,ReadyQueue,RestartAllowed,HandoffOutcome,ColdUI,DirectUpdate,Footer | summary: 下载就绪后按平台/策略自动入队或等待点击、活跃业务保护（硬件/DApp/签名中禁止自动重启）与 Linux 手动安装交接
\* @stage startup 冷启动队列与崩溃自愈 | states: Launch,Launching,Pending,Cold,StartupCheck,LegacyTask,Gate,Missing,Confirm,Deferred,RetryTask,Restart | rules: TaskClock,StartupClock,ProcessAdmission,TaskGate,RollbackEvent,ActivationResult,TaskTiming | summary: 冷启动待安装队列执行、旧版桌面就绪状态迁移、10min 宽限期核验与连续启动崩溃隔离熔断（Quarantine）
\* @stage completion 撤回、清缓存与完成收尾 | states: AwaitUnlock,Completion,Committing,Completed,Offer,Pending,Ready,RetryDownload,Recovery,Confirm,Stopped | rules: RefreshRevision,WithdrawSeed,ClearCache,FinalResult,CompletionGate,NoticeDisplay,RelaxForce | summary: 远端撤回或强更降级回退、清缓存前在途传输取消闭环、以及钱包解锁后串行提交回执与展示更新日志
\* @scenario assess | Assess | Check | 发起更新检查：版本比较、渠道分流与弹窗/自动下载决策
\* @scenario assess | Offer | Accept | 用户同意可选更新：提交下载请求并唤醒传输流水线
\* @scenario assess | Forced | Cancel | 强更提示不可关闭：点击取消仍保持强更拦截状态
\* @scenario assess | Store | Accept | 应用商店渠道更新：拉起商店并在下次启动核对版本生效
\* @scenario assess | Recovery | Check | 远端撤回全部自定义热更包（jsBundleCount=0）：安排退回内置包
\* @scenario delivery | Assess | Transfer | 启动传输流水线：全量/增量选择 → 下载 → 签名校验 → 准备就绪
\* @scenario delivery | RetryDownload | RetryDue | 下载重试与止损冻结：检查剩余预算，连续 3 轮失败后冻结 24 小时
\* @scenario delivery | Recovery | PackageLost | 已下载包丢失或损坏：按策略扣减配额恢复重试或提示未完成
\* @scenario delivery | Paused | Accept | 暂停后继续下载：重新选择制品方式并恢复传输
\* @scenario delivery | Assess | Transport | 底层单次网络请求：最多 6 次退避重试与签名链接过期自动换链
\* @scenario ready | Ready | DispatchReady | 下载就绪自动分流：移动端等待点击 vs 桌面/静默/无感自动入队
\* @scenario ready | Ready | InstallNow | 用户点击立即安装：门禁通过后交接系统安装（或转 Linux 手动安装）
\* @scenario ready | Pending | InstallNow | 队列任务立即安装：复核活跃业务门禁与安装包完整性后执行交接
\* @scenario startup | Pending | Startup | 冷启动消费待安装队列：核验时效、迁移旧任务、执行安装或确认生效
\* @scenario startup | Launch | Startup | 前台挂载启动对账：先对齐后台持久化任务，再决定前台恢复检查
\* @scenario startup | Launch | RestartError | 连续启动崩溃熔断：隔离异常 OTA 热更包，防止死循环崩溃
\* @scenario startup | Restart | InstallNow | 安装已应用但重启失败：用户点击仅重新启动应用进程
\* @scenario completion | AwaitUnlock | Unlocked | 钱包解锁后完成收尾：串行提交完成回执并展示更新日志或桌面横幅
\* @scenario completion | Pending | Withdraw | 清缓存或远端撤回：停用队列与在途传输会话，防止晚到回写
\* @scenario completion | RetryDownload | Refresh | 发布信息刷新对账：识别版本替换、撤回、策略变更或启动失败隔离
\* @scenario completion | Offer | Refresh | 弹窗期间发布变更：复核版本锁决定刷新弹窗或关闭过期提示
