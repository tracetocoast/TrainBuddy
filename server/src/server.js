const os = require('os')
const http = require('http')
const { loadEnv } = require('./lib/loadEnv')
loadEnv()

const { createApp, prepareStore } = require('./app')
const config = require('./config')
const llm = require('./services/llm')
const { attachLiveVoice } = require('./services/voice/liveVoiceServer')
const { openMysqlStore } = require('./store/mysqlStore')

function lanIPv4() {
  const ifs = os.networkInterfaces()
  for (const list of Object.values(ifs)) {
    for (const row of list || []) {
      if (row && row.family === 'IPv4' && !row.internal) return row.address
    }
  }
  return null
}

async function main() {
  const store = await openMysqlStore()
  await prepareStore(store)
  const app = createApp({ store })
  const server = http.createServer(app)
  attachLiveVoice(server, () => app.locals.store)
  // 0.0.0.0：允许真机经局域网访问（不仅限本机回环）
  server.listen(config.port, '0.0.0.0', () => {
    const lan = lanIPv4()
    console.log(`[trainbuddy-api] http://127.0.0.1:${config.port}/api/v1`)
    if (lan) {
      console.log(`[trainbuddy-api] LAN  http://${lan}:${config.port}/api/v1`)
      console.log(`[trainbuddy-api] health http://${lan}:${config.port}/health`)
    } else {
      console.log(`[trainbuddy-api] health http://127.0.0.1:${config.port}/health`)
    }
    console.log(`[trainbuddy-api] timezone Asia/Shanghai · demo invite LINYE7D`)
    console.log(`[trainbuddy-api] db mysql ${config.mysql.host}:${config.mysql.port}/${config.mysql.database}`)
    const st = llm.publicStatus()
    console.log(
      `[trainbuddy-api] llm configured=${st.configured} model=${st.model}`
    )
  })
}

main().catch((err) => {
  console.error('[trainbuddy-api] failed to start:', err && err.message ? err.message : err)
  process.exit(1)
})
