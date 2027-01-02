const { loadEnv } = require('./lib/loadEnv')
loadEnv()

const { openMysqlStore } = require('./store/mysqlStore')
const { seed } = require('./seed')

async function main() {
  const store = await openMysqlStore()
  await store.reset()
  await seed(store)
  console.log('seeded → mysql')
  console.log('demo invite: LINYE7D')
  await store.close()
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err)
  process.exit(1)
})
