const path = require('path');
const { bindFeature } = require('../../gherkin/bind-feature');

bindFeature(path.resolve(__dirname, '../../../../docs/BDD/features/admin-event-list.feature'));
