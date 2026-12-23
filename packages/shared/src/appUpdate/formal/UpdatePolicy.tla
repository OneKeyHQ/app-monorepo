---- MODULE UpdatePolicy ----
\* Generated from Policy.lean. Run generate.sh --write.
EXTENDS Naturals
UpdateStatuses == {"notify", "downloadPackage", "downloadPackageFailed", "downloadASC", "downloadASCFailed", "verifyASC", "verifyASCFailed", "verifyPackage", "verifyPackageFailed", "ready", "failed", "done", "manualInstall", "updateIncomplete"}
InFlightStatuses == {"downloadPackage", "downloadASC", "verifyASC", "verifyPackage"}
FailedStatuses == {"downloadPackageFailed", "downloadASCFailed", "verifyASCFailed", "verifyPackageFailed", "failed", "updateIncomplete"}
TerminalStatuses == {"done", "ready", "manualInstall", "downloadPackageFailed", "downloadASCFailed", "verifyASCFailed", "verifyPackageFailed", "failed", "updateIncomplete"}
RecoveryDestinations == {"notify", "done", "ready", "manualInstall", "downloadPackageFailed", "downloadASCFailed", "verifyASCFailed", "verifyPackageFailed", "failed", "updateIncomplete"}
DownloadEntryStatuses == {"notify", "done", "downloadPackage", "downloadPackageFailed", "downloadASCFailed", "verifyASCFailed", "verifyPackageFailed", "failed", "updateIncomplete"}
Targets(s) == CASE s = "notify" -> {"notify", "done", "manualInstall", "updateIncomplete", "downloadPackage"}
    [] s = "downloadPackage" -> {"downloadPackage", "notify", "done", "manualInstall", "updateIncomplete", "downloadPackageFailed", "downloadASC"}
    [] s = "downloadPackageFailed" -> {"downloadPackageFailed", "notify", "done", "manualInstall", "updateIncomplete", "downloadPackage"}
    [] s = "downloadASC" -> {"downloadASC", "notify", "done", "manualInstall", "updateIncomplete", "downloadASCFailed", "verifyASC"}
    [] s = "downloadASCFailed" -> {"downloadASCFailed", "notify", "done", "manualInstall", "updateIncomplete", "downloadPackage", "downloadASC"}
    [] s = "verifyASC" -> {"verifyASC", "notify", "done", "manualInstall", "updateIncomplete", "verifyASCFailed", "verifyPackage"}
    [] s = "verifyASCFailed" -> {"verifyASCFailed", "notify", "done", "manualInstall", "updateIncomplete", "downloadPackage", "verifyASC"}
    [] s = "verifyPackage" -> {"verifyPackage", "notify", "done", "manualInstall", "updateIncomplete", "verifyPackageFailed", "failed", "ready"}
    [] s = "verifyPackageFailed" -> {"verifyPackageFailed", "notify", "done", "manualInstall", "updateIncomplete", "downloadPackage", "verifyPackage"}
    [] s = "ready" -> {"ready", "notify", "done", "manualInstall", "updateIncomplete", "verifyPackageFailed", "failed"}
    [] s = "failed" -> {"failed", "notify", "done", "manualInstall", "updateIncomplete", "downloadPackage"}
    [] s = "done" -> {"done", "notify", "manualInstall", "updateIncomplete", "downloadPackage"}
    [] s = "manualInstall" -> {"manualInstall", "notify", "done", "updateIncomplete", "verifyPackageFailed"}
    [] s = "updateIncomplete" -> {"updateIncomplete", "notify", "done", "manualInstall", "downloadPackage"}
    [] OTHER -> {}
TimeoutTarget(s) == CASE s = "downloadPackage" -> "downloadPackageFailed"
    [] s = "downloadASC" -> "downloadASCFailed"
    [] s = "verifyASC" -> "verifyASCFailed"
    [] s = "verifyPackage" -> "verifyPackageFailed"
    [] OTHER -> "invalid"
CancelTarget(s) == CASE s = "downloadPackage" -> "notify"
    [] s = "downloadASC" -> "notify"
    [] s = "verifyASC" -> "notify"
    [] s = "verifyPackage" -> "notify"
    [] OTHER -> "invalid"
RetryLimit == 3
CanRetry(n) == n < RetryLimit
Commit(s, t, verified) ==
    IF t \in Targets(s)
       /\ (verified \/ s /= "verifyPackage" \/ t /= "ready")
    THEN t ELSE "invalid"
====
