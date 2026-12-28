const config = require('../config')

function getToken() {
  try {
    const app = getApp()
    return (app.globalData.session && app.globalData.session.sessionToken) || ''
  } catch (_) {
    return ''
  }
}

function liveUrl(token) {
  const base = String(config.API_BASE_URL || '').replace(/\/$/, '')
  if (!base) return ''
  const wsBase = base.replace(/^http/i, 'ws')
  return wsBase + '/voice/live?token=' + encodeURIComponent(token || '')
}

function copyFrame(frame) {
  if (!frame) return null
  if (typeof frame.slice === 'function') return frame.slice(0)
  return frame
}

function decodeMessage(raw) {
  if (raw == null) return ''
  if (typeof raw === 'string') return raw
  try {
    const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw
    if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes)
    return String.fromCharCode.apply(null, Array.prototype.slice.call(bytes))
  } catch (_) {
    return ''
  }
}

function createLiveAsr(hooks) {
  const h = hooks || {}
  let socket = null
  let opened = false
  let ready = false
  let closed = false
  let finished = false
  let finishing = false
  const pending = []
  let finishPromise = null
  let finishResolve = null
  let finishReject = null

  function fail(err) {
    if (closed) return
    closed = true
    if (finishReject) {
      finishReject(err || { message: '实时识别失败' })
      finishResolve = null
      finishReject = null
    }
    h.onError && h.onError(err || { message: '实时识别失败' })
    try { if (socket) socket.close({}) } catch (_) {}
  }

  function flush() {
    if (!opened || !socket || closed) return
    while (pending.length) socket.send({ data: pending.shift() })
  }

  function connect() {
    const token = getToken()
    const url = liveUrl(token)
    if (!url || typeof wx === 'undefined' || typeof wx.connectSocket !== 'function') {
      fail({ message: '当前环境无法连接实时识别' })
      return false
    }
    socket = wx.connectSocket({
      url,
      header: { Authorization: 'Bearer ' + token }
    })
    if (!socket || typeof socket.onMessage !== 'function') {
      fail({ message: '当前环境无法连接实时识别' })
      return false
    }
    socket.onOpen(() => {
      opened = true
      flush()
    })
    socket.onMessage((res) => {
      if (closed) return
      let msg = null
      try { msg = JSON.parse(decodeMessage(res && res.data)) } catch (_) { return }
      if (!msg || !msg.type) return
      if (msg.type === 'ready') {
        ready = true
        flush()
        h.onReady && h.onReady()
        return
      }
      if (msg.type === 'partial') {
        h.onPartial && h.onPartial(msg.text || '')
        return
      }
      if (msg.type === 'final') {
        finished = true
        const text = msg.text || ''
        h.onFinal && h.onFinal(text)
        if (finishResolve) {
          finishResolve(text)
          finishResolve = null
          finishReject = null
        }
        close()
        return
      }
      if (msg.type === 'error') fail(msg)
    })
    socket.onError((err) => fail(err || { message: '实时识别连接失败' }))
    socket.onClose(() => {
      if (closed || finished) return
      fail({ message: '实时识别连接已断开' })
    })
    return true
  }

  function sendFrame(frame) {
    const copy = copyFrame(frame)
    if (closed || finished || !copy) return
    if (!opened || !socket) {
      pending.push(copy)
      return
    }
    socket.send({ data: copy })
  }

  function finish() {
    if (finishPromise) return finishPromise
    if (finished) return Promise.resolve('')
    if (closed) return Promise.reject({ message: '实时识别已结束' })
    finishing = true
    finishPromise = new Promise((resolve, reject) => {
      finishResolve = resolve
      finishReject = reject
      const started = Date.now()
      const timer = setInterval(() => {
        if (finished) {
          clearInterval(timer)
          return
        }
        if (closed) {
          clearInterval(timer)
          reject({ message: '实时识别连接失败' })
          return
        }
        if (opened && socket) {
          clearInterval(timer)
          flush()
          socket.send({ data: JSON.stringify({ type: 'finish' }) })
          setTimeout(() => {
            if (finished || !finishReject) return
            const failFinish = finishReject
            finishResolve = null
            finishReject = null
            failFinish({ message: '实时识别结束超时' })
          }, 6000)
          return
        }
        if (Date.now() - started > 8000) {
          clearInterval(timer)
          reject({ message: '实时识别启动超时' })
        }
      }, 40)
    })
    return finishPromise
  }

  function close() {
    closed = true
    opened = false
    ready = false
    pending.length = 0
    try { if (socket) socket.close({}) } catch (_) {}
    socket = null
  }

  return { connect, sendFrame, finish, close, isReady: () => ready, isFinishing: () => finishing }
}

module.exports = { createLiveAsr, liveUrl }
