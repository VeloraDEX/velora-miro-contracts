const mainnet = require('./mainnet.json');
const goerli = require('./goerli.json');
const optimismTest = require('./optimism_test.json');
const baseTest = require('./base_test.json');

// const testFlowConfig = require('./test_flow.json');

const configs = {
  1: mainnet,
  31337: mainnet,
  5: goerli,
  10: optimismTest,
  8453: baseTest,
};

const getConfig = network => {
  return configs[network];
};

// const getTestFlowConfig = network => {
//   return testFlowConfig[network];
// };

module.exports = {
  getConfig,
  // getTestFlowConfig,
};
