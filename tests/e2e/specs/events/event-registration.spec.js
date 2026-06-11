const path = require('path');
const { bindFeature } = require('../../gherkin/bind-feature');

bindFeature(path.resolve(__dirname, '../../../../docs/BDD/features/event-registration.feature'));
