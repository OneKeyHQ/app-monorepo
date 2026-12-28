------------------------- MODULE StartupPolicy -------------------------
EXTENDS TLC
Start == "Boot"
InitialStates == {Start}
Finish(a) == <<"Presented",a>>
Entry(f) ==
  IF f.locked THEN "Lock" ELSE IF f.travel THEN "Travel"
  ELSE IF f.force /\ ~f.done THEN "ForceUpdate" ELSE "Continue"
Splash(f) ==
  IF f.immediate THEN "Dismiss"
  ELSE IF f.cached THEN IF f.displayed THEN "Dismiss" ELSE "WaitHome"
  ELSE IF f.pending THEN "WaitTask" ELSE "Dismiss"
MachineRules == [
  LaunchEvents |-> [f \in [ready:BOOLEAN] |-> IF f.ready THEN "Wait" ELSE "Launch"],
  Entry |-> [f \in [locked:BOOLEAN, travel:BOOLEAN, force:BOOLEAN, done:BOOLEAN] |-> Entry(f)],
  Splash |-> [f \in [immediate:BOOLEAN, cached:BOOLEAN, displayed:BOOLEAN, pending:BOOLEAN] |-> Splash(f)]]
NoResult == {MachineRules.LaunchEvents[f] : f \in DOMAIN MachineRules.LaunchEvents}
            \cup {MachineRules.Entry[f] : f \in DOMAIN MachineRules.Entry}
            \cup {MachineRules.Splash[f] : f \in DOMAIN MachineRules.Splash}
Rules == {[at |-> Start, from |-> {}, on |-> [a \in NoResult |-> Finish(a)]]}
Recovery == [a \in NoResult |-> a]
INSTANCE DecisionGraph
CommandBoundaries == {}
Terminal(s) == s = "Presented"
ValidDecision(s,e,r) ==
  /\ (s = Start => r = Finish(e))
  /\ (Terminal(s) => r = <<s,"None">>)
  /\ (\A f \in DOMAIN MachineRules.Entry :
       /\ (f.locked => MachineRules.Entry[f] = "Lock")
       /\ (MachineRules.Entry[f] = "ForceUpdate" <=> (~f.locked /\ ~f.travel /\ f.force /\ ~f.done)))
  /\ (\A f \in DOMAIN MachineRules.LaunchEvents :
       MachineRules.LaunchEvents[f] = "Wait" <=> f.ready)
  /\ (\A f \in DOMAIN MachineRules.Splash :
       /\ (f.immediate => MachineRules.Splash[f] = "Dismiss")
       /\ (MachineRules.Splash[f] = "WaitTask" <=> (~f.immediate /\ ~f.cached /\ f.pending))
       /\ (MachineRules.Splash[f] = "WaitHome" <=> (~f.immediate /\ f.cached /\ ~f.displayed)))
InitialFacts == FALSE
Possible(f,a,o) == TRUE
AdvanceFacts(f,s,e,a,o) == Assert(s = Start /\ a = e /\ o = "", "Only synchronous presentation")
\* @state Boot 本地快照
\* @state Presented 启动入口已选定
\* @action Lock 保留锁屏
\* @action Travel 旅行模式
\* @action ForceUpdate 强更入口
\* @action Continue 继续正常启动
\* @action Dismiss 放行启动屏
\* @action WaitHome 等待首页
\* @action Launch 启动后处理
\* @action Wait 等待更新完成
\* @action WaitTask 等待任务完成通知
\* @event Lock 保留锁屏
\* @event Travel 旅行模式
\* @event ForceUpdate 强更入口
\* @event Continue 继续正常启动
\* @event Dismiss 放行启动屏
\* @event WaitHome 等待首页
\* @event Launch 启动后处理
\* @event Wait 等待更新完成
\* @event WaitTask 等待任务完成通知
========================================================================
