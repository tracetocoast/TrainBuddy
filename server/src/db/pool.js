const mysql = require('mysql2/promise')
const config = require('../config')

function mysqlConfig(overrides) {
  return Object.assign(
    {
      host: config.mysql.host,
      port: config.mysql.port,
      user: config.mysql.user,
      password: config.mysql.password,
      database: config.mysql.database,
      waitForConnections: true,
      connectionLimit: Number(process.env.MYSQL_POOL_SIZE || 2),
      charset: 'utf8mb4',
      timezone: 'Z',
      multipleStatements: true,
      allowPublicKeyRetrieval: true
    },
    overrides || {}
  )
}

function createPool(overrides) {
  return mysql.createPool(mysqlConfig(overrides))
}

async function createAdminConnection() {
  return mysql.createConnection(
    mysqlConfig({
      database: undefined,
      user: config.mysql.adminUser,
      password: config.mysql.adminPassword
    })
  )
}

module.exports = { createPool, createAdminConnection, mysqlConfig }
