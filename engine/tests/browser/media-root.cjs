const path = require('node:path');

function resolveMediaRoot(configured, fallback) {
  return path.resolve(configured || fallback);
}

module.exports = { resolveMediaRoot };
