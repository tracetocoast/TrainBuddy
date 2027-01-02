const { createPool, createAdminConnection } = require('../db/pool')
const { migrate, ensureDatabase } = require('../db/migrate')
const { saveState, loadState } = require('../db/stateMapper')
const { emptyState } = require('./emptyState')
const config = require('../config')

class MysqlStore {
  constructor(options = {}) {
    this.database = options.database || config.mysql.database
    this.pool = null
    this.state = emptyState()
    this._queue = Promise.resolve()
    this._inTx = false
    this.filePath = options.filePath || null
  }

  async init() {
    const admin = await createAdminConnection()
    try {
      await ensureDatabase(admin, this.database)
    } finally {
      await admin.end()
    }
    this.pool = createPool({ database: this.database })
    const conn = await this.pool.getConnection()
    try {
      await migrate(conn)
    } finally {
      conn.release()
    }
    await this.load()
    return this
  }

  async ping() {
    const conn = await this.pool.getConnection()
    try {
      await conn.query('SELECT 1')
      return true
    } finally {
      conn.release()
    }
  }

  async load() {
    const conn = await this.pool.getConnection()
    try {
      this.state = await loadState(conn)
    } finally {
      conn.release()
    }
  }

  async persist(existingConn) {
    if (this._inTx && !existingConn) return
    if (existingConn) {
      await saveState(existingConn, this.state)
      return
    }
    const run = this._queue.then(() => this._persistNow())
    this._queue = run.catch(() => {})
    return run
  }

  async _persistNow() {
    const conn = await this.pool.getConnection()
    try {
      await conn.beginTransaction()
      await saveState(conn, this.state)
      await conn.commit()
    } catch (err) {
      try {
        await conn.rollback()
      } catch (_) {}
      throw err
    } finally {
      conn.release()
    }
  }

  async tx(fn) {
    const run = this._queue.then(async () => {
      const snapshot = JSON.parse(JSON.stringify(this.state))
      const conn = await this.pool.getConnection()
      this._inTx = true
      try {
        await conn.beginTransaction()
        const result = await fn(this.state)
        await saveState(conn, this.state)
        await conn.commit()
        return result
      } catch (err) {
        try {
          await conn.rollback()
        } catch (_) {}
        this.state = snapshot
        throw err
      } finally {
        this._inTx = false
        conn.release()
      }
    })
    this._queue = run.catch(() => {})
    return run
  }

  async reset() {
    this.state = emptyState()
    await this.persist()
  }

  async close() {
    if (this.pool) {
      await this.pool.end()
      this.pool = null
    }
  }

  async dropDatabase() {
    await this.close()
    const admin = await createAdminConnection()
    try {
      const name = String(this.database || '').replace(/[^a-zA-Z0-9_]/g, '')
      if (name) {
        const [rows] = await admin.query(
          'SELECT ID FROM information_schema.PROCESSLIST WHERE DB = ?',
          [name]
        )
        for (const row of rows) {
          try {
            await admin.query('KILL ' + Number(row.ID))
          } catch (_) {}
        }
        await admin.query('DROP DATABASE IF EXISTS `' + name + '`')
      }
    } finally {
      await admin.end()
    }
  }
}

async function openMysqlStore(options) {
  const store = new MysqlStore(options)
  await store.init()
  return store
}

module.exports = { MysqlStore, openMysqlStore, emptyState }
