const mainnet = require("./mainnet.json");
const goerli = require("./goerli.json");
const optimism = require("./optimism.json");
const base = require("./base.json");

const configs = { "1": mainnet, "31337": mainnet, "5": goerli, 10: optimism, 8453: base };

const getConfig = (network)=>{
    return configs[network];
}

module.exports = {
    getConfig
}
