const { checkBudgets } = require('./webColdBudgets');

test.each([
  ['fcpMs', 'fcp'],
  ['firstTextMs', 'firstText'],
  ['businessReadyMs', 'businessReady'],
  ['marketListReadyMs', 'marketListReady'],
  ['longTaskTotalMs', 'longTaskTotalMs'],
])(
  '%s allows 20%% timing variance and still reports overruns',
  (name, field) => {
    const check = (actual) =>
      checkBudgets({ [field]: actual }, { [name]: 1300 })[0];

    expect(check(1300)).toMatchObject({ status: 'pass', pass: true });
    expect(check(1436)).toEqual({
      name,
      actual: 1436,
      budget: 1300,
      failBudget: 1560,
      toleranceRatio: 0.2,
      status: 'warn',
      pass: true,
    });
    expect(check(1560).status).toBe('warn');
    expect(check(1561)).toMatchObject({ status: 'fail', pass: false });
    expect(check(Number.NaN).status).toBe('fail');
  },
);

test.each([
  'resourceCount',
  'scriptCount',
  'jsDecodedBytes',
  'initialScriptRawBytes',
  'largestPreLcpScriptDecodedBytes',
])('%s still fails one unit over budget', (name) => {
  const [check] = checkBudgets({ [name]: 101 }, { [name]: 100 });
  expect(check).toMatchObject({
    failBudget: 100,
    toleranceRatio: 0,
    status: 'fail',
    pass: false,
  });
});
