const path = require('path');
const { bindFeature } = require('../../gherkin/bind-feature');

bindFeature(path.resolve(__dirname, '../../../../docs/BDD/features/ui-invariants.feature'), { timeout: 300000 });
