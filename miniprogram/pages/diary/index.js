const pageDef = require('./page-def')
if (typeof wx !== 'undefined') pageDef.bindHostWx(wx)
Page(pageDef)
