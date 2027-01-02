const { WebSocketServer } = require('ws')
const time = require('../../lib/time')
const qwen = require('./adapters/qwen')
const { findSession } = require('../authService')

function readToken(req) {
  const header = req.headers.authorization || ''
  if (header.startsWith('Bearer ')) return header.slice(7)
  if (req.headers['x-session-token']) return String(req.headers['x-session-token'])
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    return url.searchParams.get('token') || ''
  } catch (_) {
    return ''
  }
}

function actorFromToken(store, token) {
  if (!token) return null
  const sess = findSession(store, token)
  if (!sess || sess.expiresAt < time.nowMs()) return null
  const user = store.users.find((u) => u.userId === sess.userId)
  if (!user || user.status !== 'active') return null
  const roles = store.userRoles
    .filter((r) => r.userId === user.userId && r.status === 'active')
    .map((r) => r.role)
  return { userId: user.userId, grantedRoles: roles }
}

function sendJson(ws, payload, done) {
  if (ws.readyState !== ws.OPEN) {
    if (done) done()
    return
  }
  ws.send(JSON.stringify(payload), done)
}

function rejectSocket(ws, payload) {
  sendJson(ws, payload, () => {
    try { ws.close() } catch (_) {}
  })
}

function attachLiveVoice(server, getStore) {
  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (req, socket, head) => {
    const path = String(req.url || '').split('?')[0]
    if (path !== '/api/v1/voice/live') return
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req)
    })
  })

  wss.on('connection', (ws, req) => {
    console.log('[voice-live] connected')
    const raw = getStore()
    const state = raw && raw.state ? raw.state : raw
    const actor = actorFromToken(state, readToken(req))
    if (!actor) {
      rejectSocket(ws, { type: 'error', code: 'UNAUTHORIZED', message: '未登录' })
      return
    }
    if (actor.grantedRoles.indexOf('coach') === -1) {
      rejectSocket(ws, { type: 'error', code: 'FORBIDDEN', message: '缺少角色权限' })
      return
    }
    if ((process.env.VOICE_ASR_PROVIDER || 'mock') !== 'qwen') {
      rejectSocket(ws, { type: 'error', code: 'LIVE_ASR_UNAVAILABLE', message: '当前语音通道不支持实时识别' })
      return
    }

    let session
    let audioBytes = 0
    let audioFrames = 0
    let finishing = false
    try {
      session = qwen.createLiveSession({
        onPartial: (text) => {
          console.log('[voice-live] partial chars=' + String(text || '').length)
          sendJson(ws, { type: 'partial', text })
        },
        onError: (err) => sendJson(ws, { type: 'error', code: err.code || 'ASR_FAILED', message: err.message || '实时识别失败' })
      })
    } catch (err) {
      rejectSocket(ws, { type: 'error', code: err.code || 'ASR_FAILED', message: err.message || '实时识别不可用' })
      return
    }

    const endSession = () => {
      if (!session || finishing) return
      finishing = true
      session.finish().then((text) => {
        sendJson(ws, { type: 'final', text: text || '' })
        try { ws.close() } catch (_) {}
      }).catch((err) => {
        sendJson(ws, { type: 'error', code: err.code || 'ASR_FAILED', message: err.message || '实时识别失败' })
        try { ws.close() } catch (_) {}
      })
    }

    session.ready.then(() => {
      console.log('[voice-live] ready')
      sendJson(ws, { type: 'ready' })
    }).catch((err) => {
      sendJson(ws, { type: 'error', code: err.code || 'ASR_FAILED', message: err.message || '实时识别启动失败' })
      try { ws.close() } catch (_) {}
    })

    ws.on('message', (data, isBinary) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data)
      let msg = null
      if (!isBinary) {
        try { msg = JSON.parse(buf.toString()) } catch (_) { msg = null }
      }
      if (!msg || !msg.type) {
        audioFrames += 1
        audioBytes += buf.length
        if (audioFrames === 1 || audioFrames % 20 === 0) {
          console.log('[voice-live] audio frames=' + audioFrames + ' bytes=' + audioBytes)
        }
        session.pushAudio(buf)
        return
      }
      if (msg.type !== 'finish') return
      console.log('[voice-live] finish frames=' + audioFrames + ' bytes=' + audioBytes)
      endSession()
    })

    ws.on('close', () => {
      if (session && !finishing) session.close()
      console.log('[voice-live] closed frames=' + audioFrames + ' bytes=' + audioBytes)
    })
  })

  return wss
}

module.exports = { attachLiveVoice }
