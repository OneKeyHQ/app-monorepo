---------------------------- MODULE UpdatePolicy ----------------------------
EXTENDS TLC, Naturals, Sequences
Start == "Assess"
InitialStates == {Start,"Recovery"}
Wait(s) == <<s,"None">>
Stop == Wait("Stopped")
Select == <<"Artifact","ReadArtifact">>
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
  Input(Start, [Check |-> <<Start,"ReadRelease">>, Startup |-> StartupCheck]),
  Row(Start, {"ReadRelease"}, [Offline |-> Wait("CheckLater"), EmptyCustom |-> Builtin, Compare |-> <<"Compare","AssessTarget">>,
       Stale |-> Stop, Invalid |-> Stop, BootFailed |-> Isolate, Frozen |-> Stop]),
  Input("CheckLater", [RetryDue |-> <<Start,"ReadRelease">>, Cancel |-> Stop]),
  Row("Compare", {"AssessTarget"}, [
    ShellNewer |-> <<"Channel","ReadChannel">>, BundleNewer |-> <<"Mode","ReadMode">>,
    BundleOlder |-> Select, NoChange |-> Stop,
    Invalid |-> Stop, Stale |-> Stop, BootFailed |-> Isolate, Frozen |-> Stop]),
  Row("Channel", {"ReadChannel"}, [
    Direct |-> <<"Mode","ReadMode">>, Store |-> <<"Store","ShowStore">>,
    ForcedStore |-> <<"ForcedStore","ShowForcedStore">>, Unsupported |-> Stop]),
  Row("Mode", {"ReadMode"}, [
    Manual |-> <<"Offer","ShowOffer">>, ManualDesktop |-> <<"Offer","ShowOffer">>,
    Force |-> <<"Forced","ShowForced">>, Silent |-> <<"Preference","ReadPreference">>,
    Seamless |-> <<"Preference","ReadPreference">>]),
  Row("Preference", {"ReadPreference"}, [AutoOff |-> <<"OptIn","ShowOptIn">>, Enabled |-> Select]),
  Input("OptIn", [Accept |-> Select, AutoEnabled |-> Select, Cancel |-> Stop]),
  Input("Offer", [Accept |-> Select, Cancel |-> Stop]),
  Input("Forced", [Accept |-> Select, Cancel |-> Wait("Forced")]),
  Input("Store", [Accept |-> <<"Store","OpenStore">>, Cancel |-> Stop]),
  Input("ForcedStore", [Accept |-> <<"ForcedStore","OpenStore">>, Cancel |-> Wait("ForcedStore")])
} \cup {Row(s, {"OpenStore"}, [
            HandedOff |-> Wait(s), NotStarted |-> Wait(s), Rejected |-> Stop]) :
         s \in {"Store","ForcedStore"}}
  \cup {Input(s, [Startup |-> <<s,"InspectStore">>]) : s \in {"Store","ForcedStore"}}
  \cup {Row(s, {"InspectStore"}, [Active |-> Finish, Superseded |-> Stop,
         HandedOff |-> Wait(s), NotStarted |-> Wait(s)]) : s \in {"Store","ForcedStore"}}

\* Never overwrite a running handoff. A new target needs a fresh transaction.
Refreshable == {"Offer","Forced","OptIn","Store","ForcedStore","Ready","Pending","Cold","Gate","Incomplete"}
Refresh == {Input(s, [Refresh |-> <<s,"ReadRevision">>, Withdraw |-> Stop]) : s \in Refreshable}
  \cup {Row(s, {"ReadRevision"}, [
     Stale |-> Wait(s), Unchanged |-> Wait(s), InProgress |-> Wait(s),
     Replaced |-> <<"Stopped","Retire">>, Withdrawn |-> <<"Stopped","Retire">>,
     PolicyChanged |-> <<"Stopped","Retire">>, BootFailed |-> Isolate]) : s \in Refreshable}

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
    FullDownloaded |-> <<"SignatureFile","FetchFullSignature">>, Missing |-> Reconcile, Superseded |-> Stop]),
  TransferRow("Downloading", {"DownloadDiff","InspectDownload"}, "RetryDownload", [
    FullDownloaded |-> <<"SignatureFile","FetchFullSignature">>, DiffDownloaded |-> Fetch,
    Missing |-> Reconcile, Superseded |-> Stop]),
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
    Marked |-> Recover, Unresolved |-> Fail, Superseded |-> Stop]),
  TransferRow("Reconciling", {"ReconcileMissing"}, "CheckLater", [
    Reconciled |-> Recover, Unresolved |-> Fail, Superseded |-> Stop]),
  Row("Pausing", {"CancelAttempt"}, [Cancelled |-> Wait("Paused"), Transient |-> Stop,
    Rejected |-> Stop, ActionFailed |-> Stop]),
  TransferRow("Prepare", {"PrepareTarget"}, "RetryPackage", [
    Published |-> Wait("Ready"), Superseded |-> Stop]),
  Input("Paused", [Accept |-> Select, Withdraw |-> Stop]),
  Input("Incomplete", [Accept |-> Select, Cancel |-> Stop]),
  Input("Recovery", [PackageLost |-> <<"Recovery","ReadLossKind">>,
                     RetryDue |-> <<"Recovery","ReadRecoveryBudget">>, Withdraw |-> Stop]),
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
Retries == [RetryDownload |-> Select, RetryFetch |-> Fetch, RetryVerify |-> Verify,
            RetryPackage |-> CheckArchive,
            RetryTask |-> StartupCheck]
RetryRules ==
  {Input(s, [RetryDue |-> <<s,"ReadBudget">>, Withdraw |-> Stop]) : s \in DOMAIN Retries}
  \cup {Row(s, {"ReadBudget"}, [Available |-> Retries[s], NotDue |-> Wait(s),
         Exhausted |-> <<"Freezing","Freeze">>, Rejected |-> Stop, BootFailed |-> Isolate]) :
         s \in DOMAIN Retries}

\* AutoOff only suppresses download. Use the pinned mode after preparation.
\* A fresh seamless download yields. Startup may find it already activated.
Installation == {
  Row("Ready", {"ReadReadyMode"}, [
    Manual |-> <<"Ready","ShowReady">>, Force |-> <<"Ready","ShowForcedReady">>, ManualDesktop |-> Queue,
    Silent |-> Queue, Seamless |-> Queue, Rollback |-> <<"Cold","QueueRollback">>,
    Replaced |-> <<"Stopped","Retire">>]),
  Input("Ready", [InstallNow |-> Gate, DispatchReady |-> <<"Ready","ReadReadyMode">>]),
  Row("Queue", {"QueueTarget","InspectQueue"}, [Stored |-> Wait("Pending"), Rejected |-> Stop]),
  Row("Cold", {"QueueRollback","InspectRollback"}, [Stored |-> Wait("Cold"), Rejected |-> Stop]),
  Row("Builtin", {"QueueBuiltin","InspectBuiltin"}, [Stored |-> Wait("Cold"), Rejected |-> Stop]),
  Input("Pending", [Startup |-> StartupCheck, InstallNow |-> Gate]),
  Input("Cold", [Startup |-> StartupCheck, InstallNow |-> Wait("Cold")]),
  Row("StartupCheck", {"ReadStartup"}, [
    PreApplied |-> Inspect, BootFailed |-> Isolate, Aligned |-> Finish,
    PendingValid |-> Gate, LegacyReady |-> Gate, AlreadyTried |-> Wait("Deferred"),
    Running |-> Wait("Deferred"), StaleRunning |-> Wait("RetryTask"),
    NotDue |-> Wait("RetryTask"), Expired |-> Stop, BuildChanged |-> Stop,
    Missing |-> <<"Missing","ReadRollback">>, NoTask |-> Stop]),
  Row("Missing", {"ReadRollback"}, [
    OlderCustom |-> <<"Confirm","RestoreBuiltin">>, AlreadyBuiltin |-> <<"Stopped","ClearBuiltin">>,
    OtherTarget |-> Wait("Recovery")]),
  Row("Gate", {"CheckGate"}, [
    Expired |-> Stop, Allowed |-> <<"Confirm","RevalidateAndApply">>, Busy |-> Wait("Gate"),
    Missing |-> <<"Missing","ReadRollback">>, Corrupt |-> Wait("Recovery"),
    Withdrawn |-> <<"Stopped","Retire">>, Rejected |-> Stop, BootFailed |-> Isolate]),
  Input("Gate", [Startup |-> StartupCheck, RetryDue |-> Gate]),
  Input("Deferred", [Startup |-> StartupCheck, Withdraw |-> Stop])
}

\* A persisted Allowed never authorizes installation. RevalidateAndApply
\* compares the live revision and platform evidence inside the owner's lock.
Confirmation == {
  Row("Confirm", {"RevalidateAndApply","RestoreBuiltin"}, [
    HandedOff |-> Wait("Confirm"), NotStarted |-> Wait("Deferred"), Cancelled |-> Wait("Deferred"), Deferred |-> Wait("Deferred"),
    RestartFailed |-> Wait("Restart"), Withdrawn |-> Stop, Expired |-> Stop,
    BootFailed |-> Isolate, Missing |-> Wait("Recovery"), Rejected |-> Stop]),
  Input("Confirm", [Startup |-> Inspect, RetryDue |-> Inspect, RestartError |-> Wait("Restart")]),
  Input("Restart", [RetryDue |-> <<"Confirm","RestartOnly">>, Startup |-> Inspect]),
  Row("Confirm", {"RestartOnly"}, [HandedOff |-> Wait("Confirm"),
    RestartFailed |-> Wait("Restart"), Withdrawn |-> Stop]),
  Row("Confirm", {"InspectActivation"}, [
    HandedOff |-> Wait("Confirm"), Active |-> Finish, NotStarted |-> Wait("Deferred"),
    RestartFailed |-> Wait("Restart"), GraceExpired |-> Wait("RetryTask"),
    RolledBack |-> Isolate, Superseded |-> Stop, Mismatch |-> Stop, Expired |-> Stop])
}
\* The foreground consumes the activation receipt only when the app is unlocked.
\* A prepared desktop shell can use its banner even in automatic mode.
Completion == {
  Row("Completion", {"Finalize"}, [
    Manual |-> <<"Completed","ShowChangelog">>, Force |-> <<"Completed","ShowChangelog">>,
    DesktopPackage |-> <<"Completed","NotifyDesktop">>,
    AlreadySeen |-> Wait("Completed"), Rollback |-> Wait("Completed"),
    Silent |-> Wait("Completed"), Seamless |-> Wait("Completed"),
    Locked |-> Wait("AwaitUnlock")]),
  Input("AwaitUnlock", [Unlocked |-> Finish])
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
Reads == {"RequestLink","RenewLink","WaitNetwork","WaitLink","RecordFailure","CancelAttempt","ReconcileMissing",
          "ReadReceipt","KeepRetry","ResetRetry","FetchFullSignature","VerifyFullSignature","CheckFullPackage",
          "ReadTransfer","Finalize","ReadRelease","AssessTarget","ReadChannel","ReadMode","ReadPreference","ReadRevision",
          "ReadArtifact","DisableDiff","ClearOldDownload","FetchSignature","VerifySignature",
          "CheckPackage","PrepareTarget","ReadRollback","ReadBudget","ReadRecoveryBudget","ReadLossKind","ReadMissingBudget","Freeze",
          "ReadReadyMode","CheckGate","ReadStartup","InspectActivation","InspectStore"}
\* UI actions publish idempotent views. Input is delivered on a later turn.
Views == {"ShowStore","ShowForcedStore","ShowOffer","ShowForced","ShowOptIn",
          "ShowReady","ShowForcedReady","ShowChangelog","NotifyDesktop"}
NoResult == Views \cup {"Quarantine","Retire","ClearBuiltin"}
Checks == [DownloadFull |-> "InspectFull", DownloadDiff |-> "InspectDownload",
           RunRequest |-> "InspectRequest", QueueTarget |-> "InspectQueue",
           QueueBuiltin |-> "InspectBuiltin", QueueRollback |-> "InspectRollback",
           RestoreBuiltin |-> "InspectActivation", RestartOnly |-> "InspectActivation",
           RevalidateAndApply |-> "InspectActivation", OpenStore |-> "InspectStore"]
Recovery == [a \in Reads \cup NoResult \cup DOMAIN Checks |-> IF a \in DOMAIN Checks THEN Checks[a] ELSE a]
INSTANCE DecisionGraph

Terminal(s) == s \in {"Completed","Stopped","TransportDone"}
ValidDecision(s,e,r) ==
  /\ (s = "Prepare" /\ e = "Transient" => r = <<"RetryPackage","RecordFailure">>)
  /\ (s = "Refreshing" /\ e = "Superseded" => r = Stop)
  /\ (r[2] = "KeepRetry" => e \in DOMAIN ReceiptStages)
  /\ (r[2] = "RenewLink" => e = "UrlExpired" /\ s \in {Stage("Request",i) : i \in 1..(MaxAttempts-1)})
  /\ (r[2] = "RevalidateAndApply" => s = "Gate" /\ e = "Allowed")
  /\ (r[2] = "DisableDiff" => s \in {"SignatureCheck","Package"} /\ e = "DiffMissing")
  /\ (r[2] = "PrepareTarget" => (s = "Package" /\ e = "PackageValid"))
  /\ (r[2] = "Finalize" => (s \in {"Confirm","Store","ForcedStore"} /\ e = "Active") \/ (s = "StartupCheck" /\ e = "Aligned") \/ (s = "AwaitUnlock" /\ e = "Unlocked"))
  /\ (r[2] = "ShowChangelog" => s = "Completion" /\ e \in {"Manual","Force"})
  /\ (r[2] = "NotifyDesktop" => s = "Completion" /\ e = "DesktopPackage")
  /\ (r[2] = "Quarantine" => e \in {"RolledBack","BootFailed"})
  /\ (e \in {"Rejected","ActionFailed","Exhausted","Superseded"} => r[1] = "Stopped" \/ r = <<"Freezing","Freeze">> \/ r = Fail \/ r = Wait(s))
  /\ (s \in {"Forced","ForcedStore"} /\ e = "Cancel" => r = Wait(s))
  /\ (s = "Cold" /\ e = "InstallNow" => r = Wait(s))
  /\ (s = "Pending" /\ e = "Startup" => r = StartupCheck)
  /\ (Terminal(s) => r = Wait(s))

\* Verification facts are finite. Exact versions, clocks, revocation and
\* identity checks belong to the host. Never manufacture a missing receipt.
InitialFacts == [mode |-> "", proof |-> "", fullOnly |-> FALSE]
Possible(f,a,o) ==
  /\ (a = "ReadMode" /\ o = "ManualDesktop" => f.fullOnly)
  /\ (a = "ReadArtifact" /\ f.fullOnly => o # "DiffEligible")
  /\ (a = "ReadReceipt" /\ f.fullOnly => o \notin DOMAIN ReceiptStages)
  /\ (o \in {"DiffDownloaded","DiffChanged","DiffWithdrawn","DiffMissing"} => ~f.fullOnly)
  /\ (a = "ReadReadyMode" /\ f.mode # "" => o \in {f.mode,"Replaced"})
  /\ (a = "ReadRollback" /\ o \in {"OlderCustom","AlreadyBuiltin"} => f.mode \in {"Rollback",""})
AdvanceFacts(f,s,e,a,o) ==
  LET op == Decide(s,e)[2]
      safe ==
        /\ Assert(e \notin {"Rejected","ActionFailed"} \/ Decide(s,e) \in {Stop,Fail}, "Rejected or failed effect must stop")
        /\ Assert(op \notin {"DownloadFull","DownloadDiff"} \/ f.proof = "selected", "Download without target")
        /\ Assert(op # "DisableDiff" \/ e = "DiffMissing", "Invalid full-only retry")
        /\ Assert(op \notin {"FetchSignature","FetchFullSignature"} \/ f.proof = "downloaded", "Missing download receipt")
        /\ Assert(op \notin {"VerifySignature","VerifyFullSignature"} \/ f.proof = "fetched", "Missing signature")
        /\ Assert(op # "OpenStore" \/ Resume(op) = "InspectStore", "Blind store replay")
        /\ Assert(op \notin {"CheckPackage","CheckFullPackage"} \/ f.proof = "signed", "Unsigned package")
        /\ Assert(op # "PrepareTarget" \/ f.proof = "checked", "Unverified package")
        /\ Assert(op \notin {"QueueTarget","QueueRollback"} \/ f.proof = "ready", "Unprepared task")
        /\ Assert(op # "RevalidateAndApply" \/ f.proof = "gate", "Unsafe apply")
        /\ Assert(op \notin {"ShowChangelog","NotifyDesktop"} \/ f.proof = "active", "Unconfirmed UI success")
        /\ Assert(op # "Finalize" \/ f.proof = "active", "Missing activation evidence")
        /\ Assert(op \notin {"RevalidateAndApply","RestoreBuiltin","RestartOnly"} \/ Resume(op) = "InspectActivation", "Blind handoff replay")
        /\ Assert(op = "None" \/ Resume(op) # "None", "Blocked recovery")
      \* A new release lookup cannot inherit the previous artifact's proof.
      \* After a final rejection no action can consume the old evidence.
      reset == Terminal(Decide(s,e)[1]) \/ Decide(s,e)[1] = "CheckLater"
               \/ o \in {"ActionFailed","Rejected","Superseded"}
               \/ op \in {"ReadRelease","QueueTarget","QueueRollback","ReadStartup","RevalidateAndApply","RestoreBuiltin"}
  IN IF safe THEN [f EXCEPT
        !.fullOnly = ~reset /\ (f.fullOnly \/ o \in {"ShellNewer","FullOnly","Marked","DiffWithdrawn"}),
        !.mode = CASE o = "BundleOlder" -> "Rollback"
                      [] a = "ReadMode" -> o
                      [] reset -> ""
                      [] OTHER -> f.mode,
        !.proof = CASE o \in {"Active","Aligned"} -> "active"
                       [] reset \/ op \in {"ReadRollback","ReadRecoveryBudget"} \/ o \in {"Cancelled","Missing","DiffMissing","Marked","UrlExpired"} -> ""
                       [] o \in {"FullOnly","DiffEligible"} -> "selected"
                       [] o \in {"FullDownloaded","DiffDownloaded","ResumeFetch","RetryFetchOnly"} -> "downloaded"
                       [] o \in {"FullFetched","Fetched","ResumeVerify","RetrySignature"} -> "fetched"
                       [] o \in {"FullSigned","SignatureValid","ResumePackage","RetryArchive"} -> "signed"
                       [] op = "PrepareTarget" /\ o = "Transient" -> "signed"
                       [] o = "PackageValid" -> "checked"
                       [] o = "Published" -> "ready"
                       [] o = "Allowed" -> "gate"
                       [] OTHER -> f.proof]
     ELSE f
=============================================================================
\* @state Artifact 选择下载方式
\* @state Assess 检查更新
\* @state Builtin 安排恢复内置版本
\* @state Channel 确认安装渠道
\* @state CheckLater 等待下次检查
\* @state Cold 等待下次启动
\* @state Compare 比较版本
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
\* @state Pending 等待安装
\* @state Preference 读取自动下载设置
\* @state Prepare 准备安装文件
\* @state Queue 写入安装任务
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
\* @action ShowOptIn 等待手动下载或启用自动下载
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
\* @event EmptyCustom 自定义资源已清空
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
\* @event RolledBack 已发生回滚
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
\* @action ShowChangelog 展示更新说明
\* @action NotifyDesktop 刷新桌面更新横幅
\* @event DesktopPackage 桌面非强制直装更新
\* @event AlreadySeen 已看过更新说明
\* @event Locked 当前不能显示提示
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
