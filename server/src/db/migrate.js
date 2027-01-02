const fs = require('fs')
const path = require('path')

const SCHEMA_FILE = path.join(__dirname, 'schema.sql')

async function migrate(conn) {
  const sql = fs.readFileSync(SCHEMA_FILE, 'utf8')
  await conn.query(sql)
  const [cols] = await conn.query(
    "SHOW COLUMNS FROM training_plan_revision_exercises LIKE 'row_id'"
  )
  if (!cols.length) {
    await conn.query('SET FOREIGN_KEY_CHECKS=0')
    await conn.query('DROP TABLE IF EXISTS training_plan_revision_sets')
    await conn.query('DROP TABLE IF EXISTS training_plan_revision_exercises')
    await conn.query('DROP TABLE IF EXISTS training_session_sets')
    await conn.query('DROP TABLE IF EXISTS training_session_exercises')
    await conn.query('SET FOREIGN_KEY_CHECKS=1')
    await conn.query(sql)
  }
}

async function ensureDatabase(adminConn, database) {
  const name = String(database || '').replace(/[^a-zA-Z0-9_]/g, '')
  if (!name) throw new Error('invalid database name')
  await adminConn.query(
    'CREATE DATABASE IF NOT EXISTS `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
  )
}

module.exports = { migrate, ensureDatabase }
