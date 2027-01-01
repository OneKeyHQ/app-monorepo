// Generated synchronous TLA+ projection. No runtime or storage imports.
const MachineError = Error;
const MachineFailure = {InvalidInput:"InvalidInput"};

type FactValue = string | number | boolean;
type RuleBook = {
    Entry: (facts: { done: false | true; force: false | true; locked: false | true; travel: false | true }) => "Continue" | "ForceUpdate" | "Lock" | "Travel";
    LaunchEvents: (facts: { ready: false | true }) => "Launch" | "Wait";
    Splash: (facts: { cached: false | true; displayed: false | true; immediate: false | true; pending: false | true }) => "Dismiss" | "WaitHome" | "WaitTask";
};
type FlowKey<N extends keyof RuleBook> = `${ReturnType<RuleBook[N]>}`;
const axes: FactValue[][] = [[false,true]];
type Table = [string, [string,number][], FactValue[], number, string];
const ruleTables: Table[] = [["Entry",[["done",0],["force",0],["locked",0],["travel",0]],["Continue","Travel","Lock","ForceUpdate"],1,"0122312201220122"],["LaunchEvents",[["ready",0]],["Launch","Wait"],1,"01"],["Splash",[["cached",0],["displayed",0],["immediate",0],["pending",0]],["Dismiss","WaitTask","WaitHome"],1,"0100010022000000"]];
const byName = new Map(ruleTables.map(t => [t[0], t]));
function readFacts([,columns,values,width,vector]: Table, facts: Record<string, FactValue>): FactValue {
  if (!facts || typeof facts !== "object" || Reflect.ownKeys(facts).length !== columns.length)
    throw new MachineError(MachineFailure.InvalidInput);
  let index = 0;
  for (const [key,id] of columns) {
    const axis = axes[id]!;
    const value = Object.prototype.hasOwnProperty.call(facts,key) ? axis.indexOf(facts[key]!) : -1;
    if (value < 0) throw new MachineError(MachineFailure.InvalidInput);
    index = index * axis.length + value;
  }
  return values[parseInt(vector.slice(index * width, (index + 1) * width),36)]!;
}
export class Machine {
  static readonly rules = Object.freeze(Object.fromEntries(ruleTables.map(t =>
    [t[0], (facts: Record<string, FactValue>) => readFacts(t,facts)])) as unknown as RuleBook);
  static flow<N extends keyof RuleBook, A extends Record<FlowKey<NoInfer<N>>, () => unknown>>(
    name: N, facts: Parameters<RuleBook[NoInfer<N>]>[0], actions: A
  ): ReturnType<A[FlowKey<N>]> {
    const table = byName.get(name);
    if (!table || !actions) throw new MachineError(MachineFailure.InvalidInput);
    const next = String(readFacts(table, facts));
    let selected: (() => unknown) | undefined;
    for (const value of table[2]) {
      const key = String(value);
      const fn = Object.getOwnPropertyDescriptor(actions, key)?.value;
      if (typeof fn !== "function") throw new MachineError(MachineFailure.InvalidInput);
      if (key === next) selected = fn;
    }
    if (!selected) throw new MachineError(MachineFailure.InvalidInput);
    return selected() as ReturnType<A[FlowKey<N>]>;
  }
}
