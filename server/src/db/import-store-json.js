const fs = require('fs')
const path = require('path')
const { loadEnv } = require('../lib/loadEnv')
loadEnv()

const config = require('../config')
const { openMysqlStore } = require('../store/mysqlStore')
const { emptyState } = require('../store/emptyState')
const objectStorage = require('../lib/objectStorage')

function asDataUrl(value, mime) {
  if (!value || typeof value !== 'string') return null
  if (value.indexOf('data:') === 0) return value
  return 'data:' + (mime || 'image/jpeg') + ';base64,' + value
}

async function writeAssetDataUrl(asset, dataUrl) {
  if (!asset || !dataUrl) return
  if (!asset.objectKey) {
    asset.objectKey = objectStorage.objectKeyFor(asset.id, asset.mime || 'image/jpeg')
  }
  const stored = await objectStorage.putDataUrl(asset.objectKey, dataUrl)
  if (stored) {
    asset.size = stored.size
    asset.mime = stored.mime || asset.mime
  }
  delete asset.dataUrl
}

async function materializeImportedBlobs(state) {
  const media = state.media || { assets: [], cleanupTasks: [] }
  if (!media.assets) media.assets = []
  const byId = {}
  for (const asset of media.assets) {
    byId[asset.id] = asset
    if (asset.dataUrl) await writeAssetDataUrl(asset, asset.dataUrl)
  }

  const groups = (state.goals && state.goals.groups) || []
  for (const group of groups) {
    const sourceData = asDataUrl(group.sourcePreviewUrl, 'image/jpeg')
    if (sourceData && sourceData.indexOf('data:') === 0) {
      const asset = group.sourceMediaId && byId[group.sourceMediaId]
      if (asset) {
        const head = asset.objectKey ? await objectStorage.headObject(asset.objectKey) : null
        if (!head) await writeAssetDataUrl(asset, sourceData)
      }
      group.sourcePreviewUrl = null
    }
    for (const node of group.nodes || []) {
      const result = node.result || {}
      const nodeData =
        asDataUrl(result.image_data_url, 'image/jpeg') ||
        asDataUrl(result.image_base64, 'image/jpeg') ||
        asDataUrl(node.previewUrl, 'image/jpeg')
      if (nodeData && nodeData.indexOf('data:') === 0 && node.resultMediaId && byId[node.resultMediaId]) {
        const asset = byId[node.resultMediaId]
        const head = asset.objectKey ? await objectStorage.headObject(asset.objectKey) : null
        if (!head) await writeAssetDataUrl(asset, nodeData)
      }
      if (typeof node.previewUrl === 'string' && node.previewUrl.indexOf('data:') === 0) {
        node.previewUrl = null
      }
      if (node.result) {
        delete node.result.image_data_url
        delete node.result.image_base64
      }
    }
  }

  const tasks = (state.ai && state.ai.tasks) || []
  for (const task of tasks) {
    for (const node of task.nodes || []) {
      if (typeof node.previewUrl === 'string' && node.previewUrl.indexOf('data:') === 0) {
        node.previewUrl = null
      }
      if (node.result) {
        delete node.result.image_data_url
        delete node.result.image_base64
      }
    }
  }
}

async function main() {
  const file = process.argv[2] || config.storeFile
  if (!fs.existsSync(file)) {
    throw new Error('找不到 JSON 存储文件')
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  const store = await openMysqlStore()
  store.state = Object.assign(emptyState(), raw)
  await materializeImportedBlobs(store.state)
  await store.persist()
  await store.close()
  console.log('imported JSON store into MySQL; source file kept:', path.basename(file))
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err)
  process.exit(1)
})
