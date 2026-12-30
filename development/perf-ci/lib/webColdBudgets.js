const RUNTIME_BUDGET_WARNING_RATIO = 0.2;
const RUNTIME_BUDGET_NAMES = new Set([
  'fcpMs',
  'firstTextMs',
  'businessReadyMs',
  'marketListReadyMs',
  'longTaskTotalMs',
]);

function checkBudgets(summary, budgets) {
  const checks = [
    ['fcpMs', summary.fcp],
    ['firstTextMs', summary.firstText],
    ['businessReadyMs', summary.businessReady],
    ['marketListReadyMs', summary.marketListReady],
    ['resourceCount', summary.resourceCount],
    ['scriptCount', summary.scriptCount],
    ['jsDecodedBytes', summary.jsDecodedBytes],
    ['initialScriptRawBytes', summary.initialScriptRawBytes],
    ['longTaskTotalMs', summary.longTaskTotalMs],
    [
      'largestPreLcpScriptDecodedBytes',
      summary.largestPreLcpScriptDecodedBytes,
    ],
  ];
  return checks
    .map(([name, actual]) => {
      const budget = budgets[name];
      const hasRuntimeTolerance =
        RUNTIME_BUDGET_NAMES.has(name) && Number.isFinite(budget);
      const failBudget = hasRuntimeTolerance
        ? budget * (1 + RUNTIME_BUDGET_WARNING_RATIO)
        : budget;
      const withinBudget = Number.isFinite(actual) && actual <= budget;
      const withinFailBudget = Number.isFinite(actual) && actual <= failBudget;
      let status = 'fail';
      if (withinBudget) {
        status = 'pass';
      } else if (withinFailBudget) {
        status = 'warn';
      }
      return {
        name,
        actual,
        budget,
        failBudget,
        toleranceRatio: hasRuntimeTolerance ? RUNTIME_BUDGET_WARNING_RATIO : 0,
        status,
        pass: status !== 'fail',
      };
    })
    .filter((check) => check.budget !== null && check.budget !== undefined);
}

module.exports = { checkBudgets };
