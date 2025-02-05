const sleep = (milisec) =>
  new Promise((resolve) => setTimeout(resolve, milisec));

module.exports = {
  sleep,
};
