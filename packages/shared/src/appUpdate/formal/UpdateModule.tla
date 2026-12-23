------------------------- MODULE UpdateModule -------------------------
(*
 * Post-fix TLA+ specification reflecting the explicit state machine & fixes
 * implemented in Phase 4 (F1-F6) for V1-V9.
 *)

EXTENDS UpdatePolicy, FiniteSets

CONSTANTS
    Versions,
    Workers

VARIABLES
    atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
    pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
    diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
    uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
    mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
    workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion

vars == <<
    atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
    pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
    diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
    uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
    mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
    workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
>>

WorkerPCs == {
    "idle",
    "dl_started", "dl_writing",
    "asc_fetching", "asc_verifying", "pkg_verifying",
    "inst_checking", "inst_mutated_disk", "inst_awaiting_restart"
}

IdleWorker == [pc |-> "idle", kind |-> "appShell", ver |-> 0, holdsDlMutex |-> FALSE]

TypeOK ==
    /\ atomStatus \in UpdateStatuses
    /\ atomKind \in {"appShell", "jsBundle"}
    /\ atomTarget \in Versions \cup {0}
    /\ atomHasDownloadedEvent \in BOOLEAN
    /\ atomBlockedUrl \in BOOLEAN
    /\ atomRetryCount \in 0..RetryLimit
    /\ pendingTaskStatus \in {"none", "pending", "running", "applied_waiting_verify"}
    /\ pendingTaskKind \in {"none", "appShell", "jsBundle"}
    /\ pendingTaskTarget \in Versions \cup {0}
    /\ diskPkgState \in {"none", "partial", "complete_valid", "complete_corrupt"}
    /\ diskPkgVersion \in Versions \cup {0}
    /\ diskAscState \in {"none", "valid", "invalid"}
    /\ diskBundleExtract \in {"none", "partial_corrupt", "valid_extracted"}
    /\ diskActivePointer \in Versions \cup {0}
    /\ diskHandoffMarker \in {"none", "written", "stale_mismatch"}
    /\ uiDownloadMutex \in BOOLEAN
    /\ installPkgLock \in {"none", "installing", "awaitingBundleRestart"}
    /\ bundleInstallStickyTarget \in Versions \cup {0}
    /\ macStagedIdentity \in Versions \cup {0}
    /\ mainInstallInProgress \in BOOLEAN
    /\ pendingTaskLockHeld \in BOOLEAN
    /\ quitInstallHung \in BOOLEAN
    /\ workers \in [Workers -> [pc: WorkerPCs, kind: {"appShell", "jsBundle"}, ver: Versions \cup {0}, holdsDlMutex: BOOLEAN]]
    /\ networkOnline \in BOOLEAN
    /\ diskFull \in BOOLEAN
    /\ serverVersion \in Versions
    /\ verifiedVersion \in Versions \cup {0}
    /\ installedVersion \in Versions \cup {0}

Init ==
    /\ atomStatus = "done"
    /\ atomKind = "appShell"
    /\ atomTarget = 0
    /\ atomHasDownloadedEvent = FALSE
    /\ atomBlockedUrl = FALSE
    /\ atomRetryCount = 0
    /\ pendingTaskStatus = "none"
    /\ pendingTaskKind = "none"
    /\ pendingTaskTarget = 0
    /\ diskPkgState = "none"
    /\ diskPkgVersion = 0
    /\ diskAscState = "none"
    /\ diskBundleExtract = "none"
    /\ diskActivePointer = 0
    /\ diskHandoffMarker = "none"
    /\ uiDownloadMutex = FALSE
    /\ installPkgLock = "none"
    /\ bundleInstallStickyTarget = 0
    /\ macStagedIdentity = 0
    /\ mainInstallInProgress = FALSE
    /\ pendingTaskLockHeld = FALSE
    /\ quitInstallHung = FALSE
    /\ workers = [w \in Workers |-> IdleWorker]
    /\ networkOnline = TRUE
    /\ diskFull = FALSE
    /\ serverVersion = 1
    /\ verifiedVersion = 0
    /\ installedVersion = 0

\* 1. Discovery & Recall
FetchNewRelease(k, v) ==
    /\ v \in Versions
    /\ k \in {"appShell", "jsBundle"}
    /\ pendingTaskStatus /= "running"
    /\ ~uiDownloadMutex
    /\ installPkgLock = "none"
    /\ ~mainInstallInProgress
    /\ atomStatus \notin InFlightStatuses
    /\ ~(atomTarget = v /\ atomKind = k /\ atomStatus \in {"notify", "ready"})
    /\ serverVersion' = v
    /\ atomStatus' = Commit(atomStatus, "notify", FALSE)
    /\ atomKind' = k
    /\ atomTarget' = v
    /\ atomHasDownloadedEvent' = FALSE
    /\ atomBlockedUrl' = FALSE
    /\ atomRetryCount' = 0
    /\ IF pendingTaskStatus = "pending" /\ pendingTaskTarget /= v
       THEN /\ pendingTaskStatus' = "none"
            /\ pendingTaskKind' = "none"
            /\ pendingTaskTarget' = 0
       ELSE UNCHANGED <<pendingTaskStatus, pendingTaskKind, pendingTaskTarget>>
    /\ UNCHANGED <<
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, networkOnline, diskFull, verifiedVersion, installedVersion
       >>

\* F6: Recall clears macStagedIdentity when not actively installing.
DesktopRecallTarget ==
    /\ atomKind = "appShell"
    /\ atomStatus \in {"notify", "ready"}
    /\ ~uiDownloadMutex
    /\ installPkgLock = "none"
    /\ ~mainInstallInProgress
    /\ atomStatus' = Commit(atomStatus, "done", FALSE)
    /\ atomHasDownloadedEvent' = FALSE
    /\ atomBlockedUrl' = FALSE
    /\ macStagedIdentity' = 0
    /\ bundleInstallStickyTarget' = 0
    /\ UNCHANGED <<
        atomKind, atomTarget, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* 2. Download Phase (holds uiDownloadMutex throughout download -> ASC -> verify chain, F3)
StartDownloadPackage(w) ==
    /\ workers[w].pc = "idle"
    /\ ~uiDownloadMutex
    /\ ~mainInstallInProgress
    /\ installPkgLock = "none"
    /\ atomTarget /= 0
    /\ ~atomBlockedUrl
    /\ atomStatus \in DownloadEntryStatuses
    /\ uiDownloadMutex' = TRUE
    /\ atomStatus' = Commit(atomStatus, "downloadPackage", FALSE)
    /\ atomHasDownloadedEvent' = FALSE
    /\ workers' = [workers EXCEPT ![w] = [pc |-> "dl_started", kind |-> atomKind, ver |-> atomTarget, holdsDlMutex |-> TRUE]]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

WriteDownloadChunk(w) ==
    /\ workers[w].pc = "dl_started"
    /\ networkOnline
    /\ ~diskFull
    /\ diskPkgState' = "partial"
    /\ diskPkgVersion' = workers[w].ver
    /\ verifiedVersion' = IF verifiedVersion = workers[w].ver THEN 0 ELSE verifiedVersion
    /\ workers' = [workers EXCEPT ![w].pc = "dl_writing"]
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, installedVersion
       >>

\* Keeps uiDownloadMutex held into asc_fetching (F3: chained downloadASCInternal)!
CompleteDownloadPackage(w, corrupt) ==
    /\ workers[w].pc \in {"dl_started", "dl_writing"}
    /\ corrupt \in BOOLEAN
    /\ networkOnline
    /\ ~diskFull
    /\ diskPkgState' = IF corrupt THEN "complete_corrupt" ELSE "complete_valid"
    /\ diskPkgVersion' = workers[w].ver
    /\ verifiedVersion' = 0
    /\ atomHasDownloadedEvent' = TRUE
    /\ atomStatus' = Commit(atomStatus, "downloadASC", FALSE)
    /\ workers' = [workers EXCEPT ![w].pc = "asc_fetching"]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, installedVersion
       >>

FailDownloadPackage(w, isIntegrity) ==
    /\ workers[w].pc \in {"dl_started", "dl_writing"}
    /\ isIntegrity \in BOOLEAN
    /\ (~networkOnline \/ diskFull \/ isIntegrity)
    /\ uiDownloadMutex' = FALSE
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ atomStatus' = Commit(atomStatus, "downloadPackageFailed", FALSE)
    /\ atomBlockedUrl' = IF isIntegrity /\ atomKind = "appShell" THEN TRUE ELSE atomBlockedUrl
    /\ diskPkgState' = IF isIntegrity THEN "none" ELSE diskPkgState
    /\ UNCHANGED atomRetryCount
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* F4 (Fix V3): cancelInFlightUpdate() cleanly unwinds atomStatus -> "notify" and clears mutex!
CancelDownloadPackage(w) ==
    /\ workers[w].pc \in {"dl_started", "dl_writing"}
    /\ uiDownloadMutex' = FALSE
    /\ atomStatus' = Commit(atomStatus, CancelTarget(atomStatus), FALSE)
    /\ atomHasDownloadedEvent' = FALSE
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* 3. ASC & Verification Phase (F2: no emptyUrl bypass; F3: acquires uiDownloadMutex; F5: atomic staging extract)
StartDownloadASC(w) ==
    /\ workers[w].pc = "idle"
    /\ ~uiDownloadMutex
    /\ ~mainInstallInProgress
    /\ atomTarget /= 0
    /\ atomHasDownloadedEvent
    /\ atomStatus = "downloadASCFailed"
    /\ uiDownloadMutex' = TRUE
    /\ atomStatus' = Commit(atomStatus, "downloadASC", FALSE)
    \* F3: does NOT clear diskAscState before network fetch succeeds!
    /\ workers' = [workers EXCEPT ![w] = [pc |-> "asc_fetching", kind |-> atomKind, ver |-> atomTarget, holdsDlMutex |-> TRUE]]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

CompleteDownloadASC(w, ascValid) ==
    /\ workers[w].pc = "asc_fetching"
    /\ ascValid \in BOOLEAN
    /\ networkOnline
    /\ diskAscState' = IF ascValid THEN "valid" ELSE "invalid"
    /\ atomStatus' = Commit(atomStatus, "verifyASC", FALSE)
    /\ workers' = [workers EXCEPT ![w].pc = "asc_verifying"]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

FailDownloadASC(w) ==
    /\ workers[w].pc = "asc_fetching"
    /\ uiDownloadMutex' = FALSE
    /\ atomStatus' = Commit(atomStatus, "downloadASCFailed", FALSE)
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* F5 (Fix V4): Bundle extracts into stagingDir, verifies, and atomically renames -> extractDir!
CompleteVerifyASC(w) ==
    /\ workers[w].pc = "asc_verifying"
    /\ ( (workers[w].kind = "appShell" /\ diskAscState = "valid")
         \/ (workers[w].kind = "jsBundle" /\ diskPkgState = "complete_valid" /\ diskPkgVersion = workers[w].ver) )
    /\ IF workers[w].kind = "jsBundle"
       THEN diskBundleExtract' = "valid_extracted"
       ELSE UNCHANGED diskBundleExtract
    /\ atomStatus' = Commit(atomStatus, "verifyPackage", FALSE)
    /\ workers' = [workers EXCEPT ![w].pc = "pkg_verifying"]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

FailVerifyASC(w) ==
    /\ workers[w].pc = "asc_verifying"
    /\ uiDownloadMutex' = FALSE
    /\ atomStatus' = Commit(atomStatus, "verifyASCFailed", FALSE)
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* F2 (Fix V1): Strictly requires full crypto verification on valid disk artifacts before ready!
CompleteVerifyPackageAndReady(w, isMacDesktop) ==
    /\ workers[w].pc = "pkg_verifying"
    /\ isMacDesktop \in BOOLEAN
    /\ atomHasDownloadedEvent
    /\ ( (workers[w].kind = "appShell" /\ diskPkgState = "complete_valid" /\ diskPkgVersion = workers[w].ver /\ diskAscState = "valid")
         \/ (workers[w].kind = "jsBundle" /\ diskBundleExtract = "valid_extracted") )
    /\ verifiedVersion' = workers[w].ver
    /\ atomStatus' = Commit(atomStatus, "ready", TRUE)
    /\ macStagedIdentity' =
        IF isMacDesktop /\ workers[w].kind = "appShell" THEN workers[w].ver ELSE macStagedIdentity
    /\ pendingTaskStatus' = "pending"
    /\ pendingTaskKind' = workers[w].kind
    /\ pendingTaskTarget' = workers[w].ver
    /\ uiDownloadMutex' = FALSE
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, installedVersion
       >>

FailVerifyPackage(w) ==
    /\ workers[w].pc = "pkg_verifying"
    /\ uiDownloadMutex' = FALSE
    /\ atomStatus' = Commit(atomStatus, "verifyPackageFailed", FALSE)
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* F4 (Fix V5): Stage watchdog recovers any stranded in-flight status (e.g. after crash/restart)
\* when no worker is actively running it.
StageWatchdogTimeout ==
    /\ \A w \in Workers : workers[w].pc = "idle"
    /\ atomStatus \in InFlightStatuses
    /\ atomStatus' = Commit(atomStatus, TimeoutTarget(atomStatus), FALSE)
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* 4. Installation Phase (F3: seamless uses same installPkgLock; F5: marker written BEFORE rename; F6: bounded restart/quit)
StartInstallPackage(w) ==
    /\ workers[w].pc = "idle"
    /\ atomStatus = "ready"
    /\ ~uiDownloadMutex
    /\ installPkgLock = "none"
    /\ ~mainInstallInProgress
    /\ (atomKind = "jsBundle" => (bundleInstallStickyTarget = 0 \/ bundleInstallStickyTarget = atomTarget))
    /\ installPkgLock' = "installing"
    /\ mainInstallInProgress' = (atomKind = "appShell")
    /\ workers' = [workers EXCEPT ![w] = [pc |-> "inst_checking", kind |-> atomKind, ver |-> atomTarget, holdsDlMutex |-> FALSE]]
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, bundleInstallStickyTarget, macStagedIdentity,
        pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* F5 (Fix V8): For appShell, handoff marker is atomically written BEFORE renaming destination binary!
InstallMutateDiskOrPointer(w) ==
    /\ workers[w].pc = "inst_checking"
    /\ diskHandoffMarker' = IF workers[w].kind = "appShell" THEN "written" ELSE diskHandoffMarker
    /\ diskActivePointer' = workers[w].ver
    /\ installedVersion' = workers[w].ver
    /\ bundleInstallStickyTarget' =
        IF workers[w].kind = "jsBundle" THEN workers[w].ver ELSE bundleInstallStickyTarget
    /\ workers' = [workers EXCEPT ![w].pc = "inst_mutated_disk"]
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract,
        uiDownloadMutex, installPkgLock, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion
       >>

InstallFinishOrAwaitRestart(w, restartFailsSilently) ==
    /\ workers[w].pc = "inst_mutated_disk"
    /\ restartFailsSilently \in BOOLEAN
    /\ IF workers[w].kind = "appShell"
       THEN /\ installPkgLock' = "none"
            /\ mainInstallInProgress' = FALSE
            /\ macStagedIdentity' = 0
            /\ atomStatus' = Commit(atomStatus, "done", FALSE)
            /\ pendingTaskStatus' = "none"
            /\ pendingTaskKind' = "none"
            /\ pendingTaskTarget' = 0
            /\ diskActivePointer' = 0
            /\ diskHandoffMarker' = "none"
            /\ installedVersion' = 0
            /\ bundleInstallStickyTarget' = 0
            /\ workers' = [workers EXCEPT ![w] = IdleWorker]
       ELSE IF restartFailsSilently
            THEN \* F6 (Fix V7): enters awaitingBundleRestart; 15s timeout releases lock!
                 /\ installPkgLock' = "awaitingBundleRestart"
                 /\ workers' = [workers EXCEPT ![w].pc = "inst_awaiting_restart"]
                 /\ UNCHANGED <<mainInstallInProgress, macStagedIdentity, atomStatus, pendingTaskStatus, pendingTaskKind, pendingTaskTarget, bundleInstallStickyTarget, diskActivePointer, diskHandoffMarker, installedVersion>>
            ELSE /\ installPkgLock' = "none"
                 /\ bundleInstallStickyTarget' = 0
                 /\ macStagedIdentity' = 0
                 /\ atomStatus' = Commit(atomStatus, "done", FALSE)
                 /\ pendingTaskStatus' = "none"
                 /\ pendingTaskKind' = "none"
                 /\ pendingTaskTarget' = 0
                 /\ diskActivePointer' = 0
                 /\ installedVersion' = 0
                 /\ workers' = [workers EXCEPT ![w] = IdleWorker]
                 /\ UNCHANGED <<mainInstallInProgress, diskHandoffMarker>>
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract,
        uiDownloadMutex, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion
       >>

\* F6 (Fix V7): 15s fallback timer auto-releases awaitingBundleRestart lock.
BundleRestartLockTimeout(w) ==
    /\ workers[w].pc = "inst_awaiting_restart"
    /\ installPkgLock = "awaitingBundleRestart"
    /\ installPkgLock' = "none"
    /\ installedVersion' = 0
    /\ diskActivePointer' = 0
    /\ workers' = [workers EXCEPT ![w] = IdleWorker]
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskHandoffMarker,
        uiDownloadMutex, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        networkOnline, diskFull, serverVersion, verifiedVersion
       >>

\* F6 (Fix V9): Quit install has a 10s timeout so it can never hang permanently.
QuitInstallStart ==
    /\ atomKind = "appShell"
    /\ atomStatus = "ready"
    /\ ~quitInstallHung
    /\ quitInstallHung' = TRUE
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld,
        workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

QuitInstallTimeoutOrFinish ==
    /\ quitInstallHung
    /\ quitInstallHung' = FALSE
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld,
        workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

\* 5. ClearCache (F6: clears macStagedIdentity & bundleInstallStickyTarget; only blocked when mainInstallInProgress)
ClearCache ==
    /\ ~mainInstallInProgress
    /\ ~uiDownloadMutex
    /\ installPkgLock = "none"
    /\ atomStatus' = Commit(atomStatus, "done", FALSE)
    /\ atomHasDownloadedEvent' = FALSE
    /\ atomBlockedUrl' = FALSE
    /\ diskPkgState' = "none"
    /\ diskPkgVersion' = 0
    /\ diskAscState' = "none"
    /\ diskBundleExtract' = "none"
    /\ pendingTaskStatus' = "none"
    /\ pendingTaskKind' = "none"
    /\ pendingTaskTarget' = 0
    /\ verifiedVersion' = 0
    /\ installedVersion' = 0
    /\ macStagedIdentity' = 0
    /\ bundleInstallStickyTarget' = 0
    /\ UNCHANGED <<
        atomKind, atomTarget, atomRetryCount,
        diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, networkOnline, diskFull, serverVersion
       >>

\* 6. Process Crash & Cold Restart (F5: reconcileAppImageHandoff clears mismatched marker instead of stale_mismatch)
ProcessCrashRestart ==
    /\ atomRetryCount' = 0
    /\ uiDownloadMutex' = FALSE
    /\ installPkgLock' = "none"
    /\ bundleInstallStickyTarget' = 0
    /\ macStagedIdentity' = 0
    /\ mainInstallInProgress' = FALSE
    /\ pendingTaskLockHeld' = FALSE
    /\ quitInstallHung' = FALSE
    /\ workers' = [w \in Workers |-> IdleWorker]
    /\ diskHandoffMarker' = IF diskHandoffMarker = "written" THEN "none" ELSE diskHandoffMarker
    /\ diskActivePointer' = 0
    /\ installedVersion' = 0
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract,
        networkOnline, diskFull, serverVersion, verifiedVersion
       >>

ToggleNetwork ==
    /\ networkOnline' = ~networkOnline
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

ToggleDiskFull ==
    /\ diskFull' = ~diskFull
    /\ UNCHANGED <<
        atomStatus, atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl, atomRetryCount,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, networkOnline, serverVersion, verifiedVersion, installedVersion
       >>

\* Abstract a retryable failure with a known target. Explicit user retries
\* via StartDownloadPackage remain independent of this automatic budget.
RecoverRetryableFailure ==
    /\ atomStatus \in FailedStatuses
    /\ ~atomBlockedUrl
    /\ CanRetry(atomRetryCount)
    /\ atomRetryCount' = atomRetryCount + 1
    /\ atomStatus' = Commit(atomStatus, "notify", FALSE)
    /\ UNCHANGED <<
        atomKind, atomTarget, atomHasDownloadedEvent, atomBlockedUrl,
        pendingTaskStatus, pendingTaskKind, pendingTaskTarget,
        diskPkgState, diskPkgVersion, diskAscState, diskBundleExtract, diskActivePointer, diskHandoffMarker,
        uiDownloadMutex, installPkgLock, bundleInstallStickyTarget, macStagedIdentity,
        mainInstallInProgress, pendingTaskLockHeld, quitInstallHung,
        workers, networkOnline, diskFull, serverVersion, verifiedVersion, installedVersion
       >>

Next ==
    \/ RecoverRetryableFailure
    \/ \E k \in {"appShell", "jsBundle"}, v \in Versions : FetchNewRelease(k, v)
    \/ DesktopRecallTarget
    \/ \E w \in Workers : StartDownloadPackage(w)
    \/ \E w \in Workers : WriteDownloadChunk(w)
    \/ \E w \in Workers, c \in BOOLEAN : CompleteDownloadPackage(w, c)
    \/ \E w \in Workers, i \in BOOLEAN : FailDownloadPackage(w, i)
    \/ \E w \in Workers : CancelDownloadPackage(w)
    \/ \E w \in Workers : StartDownloadASC(w)
    \/ \E w \in Workers, a \in BOOLEAN : CompleteDownloadASC(w, a)
    \/ \E w \in Workers : FailDownloadASC(w)
    \/ \E w \in Workers : CompleteVerifyASC(w)
    \/ \E w \in Workers : FailVerifyASC(w)
    \/ \E w \in Workers, m \in BOOLEAN : CompleteVerifyPackageAndReady(w, m)
    \/ \E w \in Workers : FailVerifyPackage(w)
    \/ StageWatchdogTimeout
    \/ \E w \in Workers : StartInstallPackage(w)
    \/ \E w \in Workers : InstallMutateDiskOrPointer(w)
    \/ \E w \in Workers, f \in BOOLEAN : InstallFinishOrAwaitRestart(w, f)
    \/ \E w \in Workers : BundleRestartLockTimeout(w)
    \/ QuitInstallStart
    \/ QuitInstallTimeoutOrFinish
    \/ ClearCache
    \/ ProcessCrashRestart
    \/ ToggleNetwork
    \/ ToggleDiskFull

\* Strong fairness on watchdog & timeout recovery + weak fairness on worker progress
Spec ==
    /\ Init
    /\ [][Next]_vars
    /\ SF_vars(StageWatchdogTimeout)
    /\ WF_vars(QuitInstallTimeoutOrFinish)
    /\ \A w \in Workers :
        /\ SF_vars(FailDownloadPackage(w, TRUE))
        /\ WF_vars(FailDownloadASC(w))
        /\ WF_vars(FailVerifyASC(w))
        /\ WF_vars(FailVerifyPackage(w))
        /\ WF_vars(BundleRestartLockTimeout(w))

(* -------------------------------------------------------------------------- *)
(* All 4 Safety Invariants + 1 Liveness Property                              *)
(* -------------------------------------------------------------------------- *)

NoCorruptInstall ==
    /\ (installedVersion /= 0 =>
          /\ installedVersion = verifiedVersion
          /\ (atomKind = "appShell" => diskPkgState = "complete_valid" /\ diskPkgVersion = installedVersion)
          /\ (atomKind = "jsBundle" => diskBundleExtract = "valid_extracted"))
    /\ \A w \in Workers :
         workers[w].pc \in {"inst_mutated_disk", "inst_awaiting_restart"} =>
           workers[w].ver = verifiedVersion

NoConcurrentDownload ==
    \A w1, w2 \in Workers :
      w1 /= w2 =>
        ~( /\ workers[w1].pc \in {"dl_started", "dl_writing", "asc_fetching"}
           /\ workers[w2].pc \in {"dl_started", "dl_writing", "asc_fetching"}
           /\ workers[w1].ver = workers[w2].ver )

StateDiskConsistency ==
    /\ (atomStatus = "ready" =>
          /\ atomHasDownloadedEvent = TRUE
          /\ (atomKind = "appShell" => diskPkgState = "complete_valid" /\ diskPkgVersion = atomTarget)
          /\ (atomKind = "jsBundle" => diskBundleExtract = "valid_extracted"))
    /\ (atomStatus = "done" =>
          /\ ~uiDownloadMutex
          /\ installPkgLock = "none"
          /\ bundleInstallStickyTarget = 0
          /\ macStagedIdentity = 0
          /\ diskHandoffMarker /= "stale_mismatch")
    /\ ((\A w \in Workers : workers[w].pc = "idle") =>
          /\ ~uiDownloadMutex
          /\ ~mainInstallInProgress
          /\ installPkgLock = "none"
          /\ ~pendingTaskLockHeld)

AtomicUpdateOrRollback ==
    /\ ((\A w \in Workers : workers[w].pc /= "asc_verifying") =>
          diskBundleExtract /= "partial_corrupt")
    /\ diskHandoffMarker /= "stale_mismatch"
    /\ (pendingTaskKind = "appShell" /\ diskActivePointer /= 0 /\ atomStatus /= "done" =>
          diskHandoffMarker = "written")
    /\ (pendingTaskKind = "jsBundle" /\ diskActivePointer /= 0 /\ atomStatus /= "done" =>
          pendingTaskStatus \in {"applied_waiting_verify", "pending"} \/
          (\E w \in Workers : workers[w].pc \in {"inst_mutated_disk", "inst_awaiting_restart"}))

\* Check every model action, including future actions that omit Commit.
\* Publication must refer to the verification worker for the current target.
PolicyConformance ==
    [][atomStatus' = Commit(atomStatus, atomStatus',
          verifiedVersion' = atomTarget /\ atomTarget /= 0 /\
          (\E w \in Workers : workers[w].pc = "pkg_verifying" /\
             workers[w].ver = atomTarget /\ workers[w].kind = atomKind))]_vars

NoPermanentStuck ==
    /\ (atomStatus \in InFlightStatuses ~>
          atomStatus \in RecoveryDestinations)
    /\ (quitInstallHung ~> ~quitInstallHung)

=============================================================================
