const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const config = require('../config')

const SIGN_SECRET =
  process.env.MEDIA_SIGN_SECRET ||
  crypto.createHash('sha256').update('trainbuddy-local-media').digest('hex')

function mode() {
  const wanted = String(config.mediaStorage.mode || 'local').toLowerCase()
  if (
    wanted === 'cos' &&
    config.mediaStorage.secretId &&
    config.mediaStorage.secretKey &&
    config.mediaStorage.bucket &&
    config.mediaStorage.region
  ) {
    return 'cos'
  }
  return 'local'
}

function localRoot() {
  const dir = config.mediaStorage.localDir
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

function objectPath(objectKey) {
  const safe = String(objectKey || '').replace(/\.\./g, '')
  return path.join(localRoot(), safe)
}

function publicBase(req) {
  if (config.mediaStorage.cdnHost) {
    return 'https://' + String(config.mediaStorage.cdnHost).replace(/^https?:\/\//, '')
  }
  if (config.mediaStorage.publicBaseUrl) {
    return String(config.mediaStorage.publicBaseUrl).replace(/\/$/, '')
  }
  if (req) {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http'
    return proto + '://' + req.headers.host
  }
  return 'http://127.0.0.1:' + config.port
}

function sign(objectKey, expiresAt) {
  return crypto
    .createHmac('sha256', SIGN_SECRET)
    .update(objectKey + '|' + expiresAt)
    .digest('hex')
}

function verify(objectKey, expiresAt, sig) {
  if (!expiresAt || Number(expiresAt) < Date.now()) return false
  const expected = sign(objectKey, expiresAt)
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(sig || '')))
  } catch (_) {
    return false
  }
}

function objectKeyFor(mediaId, mime) {
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  return 'media/' + mediaId + '.' + ext
}

function createUploadTarget(asset, req) {
  const objectKey = asset.objectKey || objectKeyFor(asset.id, asset.mime)
  const expiresAt = Date.now() + 600 * 1000
  if (mode() === 'cos') {
    return {
      objectKey,
      method: 'PUT',
      url: cosPresign('PUT', objectKey, 600),
      headers: { 'Content-Type': asset.mime },
      expires_in: 600
    }
  }
  const sig = sign(objectKey, expiresAt)
  return {
    objectKey,
    method: 'PUT',
    url:
      publicBase(req) +
      '/media/objects/' +
      encodeURIComponent(objectKey) +
      '?exp=' +
      expiresAt +
      '&sig=' +
      sig,
    headers: { 'Content-Type': asset.mime },
    expires_in: 600
  }
}

function accessUrl(asset, req) {
  const objectKey = asset.objectKey || objectKeyFor(asset.id, asset.mime)
  const expiresAt = Date.now() + config.media.accessTtlSec * 1000
  if (mode() === 'cos' && config.mediaStorage.cdnHost) {
    return {
      url: publicBase(req) + '/' + objectKey,
      expires_in: config.media.accessTtlSec
    }
  }
  if (mode() === 'cos') {
    return {
      url: cosPresign('GET', objectKey, config.media.accessTtlSec),
      expires_in: config.media.accessTtlSec
    }
  }
  const sig = sign(objectKey, expiresAt)
  return {
    url:
      publicBase(req) +
      '/media/objects/' +
      encodeURIComponent(objectKey) +
      '?exp=' +
      expiresAt +
      '&sig=' +
      sig,
    expires_in: config.media.accessTtlSec
  }
}

async function headObject(objectKey) {
  if (mode() === 'cos') {
    return cosHead(objectKey)
  }
  const file = objectPath(objectKey)
  if (!fs.existsSync(file)) return null
  const stat = fs.statSync(file)
  return { size: stat.size, mime: null }
}

async function putObject(objectKey, buffer, mime) {
  if (mode() === 'cos') {
    await cosPut(objectKey, buffer, mime)
    return
  }
  const file = objectPath(objectKey)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, buffer)
}

async function getObject(objectKey) {
  if (mode() === 'cos') {
    return cosGet(objectKey)
  }
  const file = objectPath(objectKey)
  if (!fs.existsSync(file)) return null
  return fs.readFileSync(file)
}

async function deleteObject(objectKey) {
  if (!objectKey) return
  if (mode() === 'cos') {
    await cosDelete(objectKey)
    return
  }
  const file = objectPath(objectKey)
  if (fs.existsSync(file)) fs.unlinkSync(file)
}

async function putDataUrl(objectKey, dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/)
  if (!match) return null
  const buffer = Buffer.from(match[2], 'base64')
  await putObject(objectKey, buffer, match[1])
  return { size: buffer.length, mime: match[1] }
}

function exercisePublicUrl(mediaRef, req) {
  if (!mediaRef) return ''
  if (/^https?:\/\//i.test(mediaRef)) return mediaRef
  const clean = String(mediaRef).replace(/^\//, '')
  if (config.mediaStorage.cdnHost) {
    return publicBase(req) + '/exercises/' + clean
  }
  return publicBase(req) + '/media/public/exercises/' + clean
}

function attachPublicRoutes(app) {
  app.put('/media/objects/*', (req, res) => {
    const objectKey = decodeURIComponent(req.path.replace(/^\/media\/objects\//, ''))
    if (!verify(objectKey, req.query.exp, req.query.sig)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: '上传凭证无效' } })
      return
    }
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      try {
        const buffer = Buffer.concat(chunks)
        if (!buffer.length || buffer.length > config.media.maxBytes) {
          res.status(422).json({ error: { code: 'VALIDATION', message: '文件大小须在 1B–10MB' } })
          return
        }
        await putObject(objectKey, buffer, req.headers['content-type'])
        res.status(200).json({ ok: true, size: buffer.length })
      } catch (err) {
        res.status(500).json({ error: { code: 'INTERNAL', message: '写入对象失败' } })
      }
    })
  })

  app.get('/media/objects/*', async (req, res) => {
    const objectKey = decodeURIComponent(req.path.replace(/^\/media\/objects\//, ''))
    if (!verify(objectKey, req.query.exp, req.query.sig)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: '访问凭证无效' } })
      return
    }
    const buffer = await getObject(objectKey)
    if (!buffer) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: '对象不存在' } })
      return
    }
    res.setHeader('Content-Type', 'image/jpeg')
    res.send(buffer)
  })

  app.get('/media/public/exercises/*', async (req, res) => {
    const mediaRef = decodeURIComponent(req.path.replace(/^\/media\/public\/exercises\//, ''))
    const localFile = path.join(localRoot(), 'exercises', mediaRef)
    try {
      if (fs.existsSync(localFile)) {
        res.sendFile(localFile)
        return
      }
      const source =
        'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@b0eed061e1c832b3ed815fbaa4b45b3cdc14df49/exercises/' +
        mediaRef
      const fetched = await fetch(source)
      if (!fetched.ok) {
        res.status(404).end()
        return
      }
      const buffer = Buffer.from(await fetched.arrayBuffer())
      fs.mkdirSync(path.dirname(localFile), { recursive: true })
      fs.writeFileSync(localFile, buffer)
      res.setHeader('Content-Type', fetched.headers.get('content-type') || 'image/jpeg')
      res.send(buffer)
    } catch (_) {
      res.status(404).end()
    }
  })
}

function cosModule() {
  return require('cos-nodejs-sdk-v5')
}

function cosClient() {
  const COS = cosModule()
  return new COS({
    SecretId: config.mediaStorage.secretId,
    SecretKey: config.mediaStorage.secretKey
  })
}

function cosPresign(method, objectKey, expires) {
  const COS = cosModule()
  const client = cosClient()
  return client.getObjectUrl({
    Bucket: config.mediaStorage.bucket,
    Region: config.mediaStorage.region,
    Key: objectKey,
    Method: method,
    Sign: true,
    Expires: expires
  })
}

function cosHead(objectKey) {
  const client = cosClient()
  return new Promise((resolve, reject) => {
    client.headObject(
      {
        Bucket: config.mediaStorage.bucket,
        Region: config.mediaStorage.region,
        Key: objectKey
      },
      (err, data) => {
        if (err) {
          if (err.statusCode === 404) resolve(null)
          else reject(err)
          return
        }
        resolve({
          size: Number((data && data.headers && data.headers['content-length']) || 0),
          mime: data && data.headers && data.headers['content-type']
        })
      }
    )
  })
}

function cosPut(objectKey, buffer, mime) {
  const client = cosClient()
  return new Promise((resolve, reject) => {
    client.putObject(
      {
        Bucket: config.mediaStorage.bucket,
        Region: config.mediaStorage.region,
        Key: objectKey,
        Body: buffer,
        ContentType: mime
      },
      (err) => (err ? reject(err) : resolve())
    )
  })
}

function cosGet(objectKey) {
  const client = cosClient()
  return new Promise((resolve, reject) => {
    client.getObject(
      {
        Bucket: config.mediaStorage.bucket,
        Region: config.mediaStorage.region,
        Key: objectKey
      },
      (err, data) => {
        if (err) reject(err)
        else resolve(data && data.Body)
      }
    )
  })
}

function cosDelete(objectKey) {
  const client = cosClient()
  return new Promise((resolve, reject) => {
    client.deleteObject(
      {
        Bucket: config.mediaStorage.bucket,
        Region: config.mediaStorage.region,
        Key: objectKey
      },
      (err) => (err ? reject(err) : resolve())
    )
  })
}

module.exports = {
  mode,
  objectKeyFor,
  createUploadTarget,
  accessUrl,
  headObject,
  putObject,
  getObject,
  deleteObject,
  putDataUrl,
  exercisePublicUrl,
  attachPublicRoutes,
  publicBase
}
