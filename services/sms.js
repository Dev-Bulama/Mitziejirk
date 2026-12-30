'use strict';
/** Text messages are off by default. To connect a provider, make `provider` an object with send({to, body}). */
const provider = null;
module.exports = { ready: () => Boolean(provider), send: (message) => provider.send(message) };
