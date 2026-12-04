const { appendFileSync } = require('node:fs');
const { relative } = require('node:path');

class JestTimelineReporter {
  constructor(globalConfig) {
    this.rootDir = globalConfig.rootDir;
    this.timelinePath = process.env.JEST_TIMELINE_PATH;
  }

  record(event, details = {}) {
    if (!this.timelinePath) return;
    try {
      appendFileSync(
        this.timelinePath,
        `${JSON.stringify({ event, at: Date.now(), ...details })}\n`,
      );
    } catch (error) {
      this.timelinePath = undefined;
      console.warn(
        `[jest-diagnostics] Timeline unavailable after ${event}: ${error.code || error.name}`,
      );
    }
  }

  onRunStart(results) {
    this.record('run-start', { total: results.numTotalTestSuites });
  }

  onTestFileStart(test) {
    this.record('suite-dispatch', { path: relative(this.rootDir, test.path) });
  }

  onTestFileResult(test, result) {
    const { perfStats } = result;
    let verdict = result.skipped ? 'skipped' : 'passed';
    if (result.testExecError || result.numFailingTests) {
      verdict = 'failed';
    }
    this.record('suite-result', {
      path: relative(this.rootDir, test.path),
      verdict,
      durationMs: perfStats ? perfStats.end - perfStats.start : undefined,
    });
  }

  onRunComplete() {
    this.record('finalization-start');
  }
}

module.exports = JestTimelineReporter;
