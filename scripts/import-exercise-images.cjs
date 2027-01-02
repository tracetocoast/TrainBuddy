#!/usr/bin/env node
/**
 * 把公开动作示范图同步到本地对象目录或腾讯云 COS。
 * 不读取、不打印任何密钥。
 */
const { loadEnv } = require('../server/src/lib/loadEnv')
loadEnv()

const catalog = require('../server/src/data/exercise-catalog.json')
const objectStorage = require('../server/src/lib/objectStorage')

const SOURCE =
  'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@b0eed061e1c832b3ed815fbaa4b45b3cdc14df49/exercises/'
const CONCURRENCY = 4

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchImage(mediaRef) {
  let lastError = null
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(SOURCE + mediaRef)
      if (res.ok) return res
      lastError = new Error('HTTP ' + res.status)
    } catch (err) {
      lastError = err
    }
    await sleep(400 * attempt)
  }
  throw lastError || new Error('fetch failed')
}

async function syncOne(row) {
  const key = 'exercises/' + String(row.mediaRef).replace(/^\//, '')
  const existing = await objectStorage.getObject(key).catch(() => null)
  if (existing) return true
  const res = await fetchImage(row.mediaRef)
  const buffer = Buffer.from(await res.arrayBuffer())
  await objectStorage.putObject(key, buffer, res.headers.get('content-type') || 'image/jpeg')
  return true
}

async function main() {
  const items = (catalog.items || []).filter((row) => row && row.mediaRef)
  let ok = 0
  let failed = 0
  let done = 0
  let index = 0

  async function worker() {
    while (index < items.length) {
      const current = index
      index += 1
      try {
        const success = await syncOne(items[current])
        if (success) ok += 1
        else failed += 1
      } catch (_) {
        failed += 1
      }
      done += 1
      if (done % 50 === 0 || done === items.length) {
        console.log('exercise images progress:', done + '/' + items.length)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker()))
  console.log('exercise images ready:', ok, 'failed:', failed)
  if (failed) process.exitCode = 1
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err)
  process.exit(1)
})
