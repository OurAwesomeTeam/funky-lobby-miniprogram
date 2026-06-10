const fs = require('fs');
const path = require('path');
const { bindFeature } = require('../../gherkin/bind-feature');
const { generateFlowsFeature } = require('../../../../tools/gen-flows-feature');

const FEATURE = path.resolve(__dirname, '../../../../docs/BDD/features/flows.feature');

bindFeature(FEATURE);

describe('flows.feature 生成产物', () => {
  test('与 tests/e2e/flows.js SPECS 同步(漂移检查)', () => {
    const expected = generateFlowsFeature();
    const actual = fs.readFileSync(FEATURE, 'utf8');
    if (expected !== actual) {
      throw new Error('docs/BDD/features/flows.feature 与 flows.js SPECS 不同步。请运行: npm run gen:features:flows');
    }
  });
});
