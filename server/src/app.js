const path = require('path')
const express = require('express')
const cors = require('cors')
const { seed, ensureDemoRoster } = require('./seed')
const { attachRequestId, errorHandler } = require('./middleware/errors')
const { buildRouter } = require('./routes')
const objectStorage = require('./lib/objectStorage')

function createApp(options = {}) {
  const store = options.store
  if (!store) {
    throw new Error('createApp requires an initialized MySQL store')
  }

  const app = express()
  app.locals.store = store

  app.use(cors())
  // 饮食识别会附带压缩后的照片 base64
  app.use(express.json({ limit: '8mb' }))
  app.use(attachRequestId)

  app.get('/health', async (req, res) => {
    let dbOk = false
    try {
      dbOk = store.ping ? await store.ping() : true
    } catch (_) {
      dbOk = false
    }
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      timezone: 'Asia/Shanghai',
      service: 'trainbuddy-api',
      db: 'mysql',
      media_storage: require('./config').mediaStorage.mode,
      payment_enabled: require('./config').features.paymentEnabled
    })
  })

  // 最小运营后台静态页
  const opsPage = path.join(__dirname, '..', 'public', 'admin.html')
  app.get(['/ops', '/ops/'], (req, res) => {
    res.sendFile(opsPage)
  })
  app.use('/ops', express.static(path.join(__dirname, '..', 'public')))

  objectStorage.attachPublicRoutes(app)

  app.use('/api/v1', buildRouter())

  app.use(errorHandler)
  return app
}

async function prepareStore(store) {
  if (!store.state.seeded) await seed(store)
  if (ensureDemoRoster(store.state)) await store.persist()
  return store
}

module.exports = { createApp, prepareStore }
