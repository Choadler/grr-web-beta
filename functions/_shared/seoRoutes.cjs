// The Pages Git builder (Wrangler 3.114.17) cannot parse JSON import
// attributes. Node requires them for ESM, so use the shared JSON via CommonJS.
module.exports = require('../../seo-routes.json')
