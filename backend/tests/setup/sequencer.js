// Runs the integration test files in name order (01-..., 02-..., ...).
// They share one seeded database, and the simulator tests (which close open
// check-ins on reset) must come after the tests that read the seeded state.
const Sequencer = require('@jest/test-sequencer').default;

class ByName extends Sequencer {
  sort(tests) {
    return [...tests].sort((a, b) => a.path.localeCompare(b.path));
  }
}

module.exports = ByName;
