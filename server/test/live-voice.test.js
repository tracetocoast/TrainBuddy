const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { WebSocket, WebSocketServer } = require('ws')
const { createTestApp } = require('./helpers')

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const inbox = []
    const waiters = []
    ws.on('message', (data) => {
      inbox.push(data)
      waiters.splice(0).forEach((fn) => fn())
    })
    ws.waitFor = (predicate, timeoutMs) => new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('等待消息超时')), timeoutMs || 4000)
      const check = () => {
        for (let i = 0; i < inbox.length; i++) {
          let msg = inbox[i]
          try { msg = JSON.parse(Buffer.isBuffer(msg) ? msg.toString() : String(msg)) } catch (_) { continue }
          if (!predicate(msg)) continue
          inbox.splice(i, 1)
          clearTimeout(timer)
          res(msg)
          return
        }
        waiters.push(check)
      }
      check()
    })
    ws.once('open', () => resolve(ws))
    ws.once('error', reject)
  })
}

describe('Qwen live ASR proxy', () => {
  let ctx
  let fake
  let fakeUrl
  const saved = {}
  const keys = ['VOICE_ASR_PROVIDER', 'QWEN_ASR_API_KEY', 'DASHSCOPE_API_KEY', 'QWEN_ASR_WS_URL', 'QWEN_ASR_MODEL']

  before(async () => {
    keys.forEach((key) => { saved[key] = process.env[key] })
    fake = http.createServer()
    const wss = new WebSocketServer({ server: fake })
    wss.on('connection', (socket) => {
      socket.on('message', (data, isBinary) => {
        if (isBinary) {
          socket.send(JSON.stringify({
            header: { event: 'result-generated' },
            payload: { output: { sentence: { sentence_id: 1, text: '深蹲' } } }
          }))
          return
        }
        let msg = null
        try { msg = JSON.parse(String(data)) } catch (_) { return }
        const action = msg && msg.header && msg.header.action
        if (action === 'run-task') {
          socket.send(JSON.stringify({ header: { event: 'task-started' } }))
          return
        }
        if (action === 'finish-task') {
          socket.send(JSON.stringify({
            header: { event: 'result-generated' },
            payload: { output: { sentence: { sentence_id: 1, text: '深蹲60公斤' } } }
          }))
          socket.send(JSON.stringify({ header: { event: 'task-finished' } }))
        }
      })
    })
    await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve))
    fakeUrl = 'ws://127.0.0.1:' + fake.address().port
    process.env.VOICE_ASR_PROVIDER = 'qwen'
    process.env.QWEN_ASR_API_KEY = 'test-live-key'
    process.env.QWEN_ASR_WS_URL = fakeUrl
    process.env.QWEN_ASR_MODEL = 'qwen-audio-3.1-asr-flash-streaming'
    ctx = await createTestApp()
    await ctx.ready
  })

  after(async () => {
    keys.forEach((key) => {
      if (saved[key] == null) delete process.env[key]
      else process.env[key] = saved[key]
    })
    if (ctx) await ctx.cleanup()
    if (fake) await new Promise((resolve) => fake.close(resolve))
  })

  it('未登录不能连接实时识别', async () => {
    const ws = await openClient('ws://127.0.0.1:' + ctx.getPort() + '/api/v1/voice/live')
    const msg = await ws.waitFor((row) => row && row.type === 'error')
    assert.equal(msg.code, 'UNAUTHORIZED')
    ws.close()
  })

  it('学员不能连接实时识别', async () => {
    const student = await ctx.login('student_only')
    const ws = await openClient('ws://127.0.0.1:' + ctx.getPort() + '/api/v1/voice/live?token=' + encodeURIComponent(student.sessionToken))
    const msg = await ws.waitFor((row) => row && row.type === 'error')
    assert.equal(msg.code, 'FORBIDDEN')
    ws.close()
  })

  it('教练说话过程中能收到中间结果，结束后拿到完整文本', async () => {
    const coach = await ctx.login('coach_approved')
    const providers = await ctx.request('GET', '/api/v1/voice/providers', { token: coach.sessionToken })
    assert.equal(providers.status, 200)
    assert.equal(providers.body.data.active, 'qwen')
    assert.equal(providers.body.data.live, true)

    const ws = await openClient('ws://127.0.0.1:' + ctx.getPort() + '/api/v1/voice/live?token=' + encodeURIComponent(coach.sessionToken))
    const ready = await ws.waitFor((row) => row && row.type === 'ready')
    assert.equal(ready.type, 'ready')
    ws.send(Buffer.from([0, 1, 2, 3]))
    const partial = await ws.waitFor((row) => row && row.type === 'partial')
    assert.equal(partial.text, '深蹲')
    ws.send(JSON.stringify({ type: 'finish' }))
    const finalMsg = await ws.waitFor((row) => row && row.type === 'final')
    assert.equal(finalMsg.text, '深蹲60公斤')
    ws.close()
  })
})
