const { syncRoleBar } = require('../../utils/role')
const { requireCoachRole } = require('../../utils/guard')
const { canCoachReadStudent } = require('../../utils/permission')
const trainingApi = require('../../services/trainingApi')
const voiceApi = require('../../services/voiceApi')
const { createSpeechComposer, MOCK_DEMO } = require('../../utils/speechComposer')
const { createLiveAsr } = require('../../utils/liveAsr')
const interaction = require('../../utils/interaction')
const dialog = require('../../utils/dialog')
const time = require('../../utils/time')

function lastCharTrim(text) {
  const chars = Array.from(String(text || ''))
  chars.pop()
  return chars.join('')
}

Page({
  data: {
    role: 'coach',
    student: '',
    studentId: '',
    studentAvatar: '学',
    session: null,
    sessions: [],
    plans: [],
    selectedSessionId: '',
    exercises: [],
    selectedExerciseId: '',
    selectedExercise: null,
    publicNote: '',
    privateNote: '',
    published: false,
    loaded: false,
    doneSets: 0,
    totalSets: 0,
    exerciseCount: 0,
    syncing: false,
    reduced: false,
    saveOkHint: '',
    speechBanner: '',
    asrProvider: 'mock',
    asrLive: false,
    micDenied: false,
    noteRecording: false,
    voiceBusy: false,
    syncError: '',
    speechState: 'idle',
    speechTarget: 'note',
    speechSeconds: 0,
    canPause: false,
    saveError: '',
    savingFields: false,
    showPrivate: false,
    studentError: '',
    studentLoading: true,
    draftError: ''
  },

  noteSpeech: null,

  onLoad() {
    this._unloaded = false
    this.noteSpeech = createSpeechComposer(this.speechHooks())
    this.setData({ reduced: interaction.reducedMotion() })
  },

  onUnload() {
    this.saveLocalDraft()
    this._unloaded = true
    if (typeof clearInterval === 'function') {
      clearInterval(this._voiceClock)
      clearInterval(this._typeTimer)
    }
    if (this.noteSpeech) this.noteSpeech.destroy()
    this.closeLiveAsr()
  },

  onShow() {
    if (!requireCoachRole(this)) return
    const app = getApp()
    syncRoleBar(this)
    this.setData({ studentLoading: true, studentError: '' })
    voiceApi.listProviders().then((p) => {
      if (this._unloaded) return
      this.setData({ asrProvider: (p && p.active) || 'mock', asrLive: !!(p && p.live) })
    }).catch(() => {})

    const studentId = app.globalData.activeSubjectId || ''
    const student = app.globalData.student || ''
    if (!studentId) {
      this.setData({ studentLoading: false, studentId: '', student: '', studentAvatar: '学', sessions: [], session: null, loaded: true })
      return
    }
    const check = canCoachReadStudent(app, app.globalData.session.user.userId, studentId)
    if (!check.ok) {
      this.setData({ studentLoading: false, studentError: check.message || '无权访问该学员', studentId: '', sessions: [] })
      return
    }
    this.setData({ studentLoading: false, studentId, student, studentAvatar: String(student || '学').slice(0, 1) })
    this.loadTodaySessions(studentId)
  },

  speechHooks() {
    return {
      onRequest: () => this.setData({ speechTarget: 'note', speechState: 'requesting', speechBanner: '正在申请麦克风…' }),
      onStart: info => {
        this._tickAt = Date.now()
        this._elapsed = 0
        this.setData({ speechTarget: 'note', speechState: 'recording', canPause: !!info.canPause, speechSeconds: 0, noteRecording: true, speechBanner: this.data.asrLive ? '正在识别你说的话…' : '正在录音…' })
        if (typeof clearInterval === 'function') clearInterval(this._voiceClock)
        this._voiceClock = typeof setInterval === 'function' ? setInterval(() => {
          if (this._unloaded || this.data.speechState !== 'recording') return
          this._elapsed += Date.now() - this._tickAt
          this._tickAt = Date.now()
          this.setData({ speechSeconds: Math.floor(this._elapsed / 1000) })
        }, 1000) : null
      },
      onPause: info => {
        this._elapsed += Date.now() - this._tickAt
        const speechState = info && info.interrupted ? 'interrupted' : 'paused'
        this.setData({ speechState, speechBanner: speechState === 'interrupted' ? '录音被中断，可继续或结束' : '录音已暂停' })
      },
      onResume: () => { this._tickAt = Date.now(); this.setData({ speechState: 'recording', speechBanner: '正在录音…' }) },
      onStopping: () => {
        this.setData({ speechState: 'stopping', speechBanner: '正在结束录音…' })
        this.beginLiveFinish()
      },
      onProcessing: () => this.setData({ noteRecording: false, speechState: 'processing', voiceBusy: true, speechBanner: '正在识别…' }),
      onPartial: text => this.revealNote(text, true),
      onFinal: text => { this.revealNote(text, true); this.saveLocalDraft() },
      onEnd: info => {
        if (typeof clearInterval === 'function') clearInterval(this._voiceClock)
        const speechState = info.error ? 'error' : 'reviewing'
        this.setData({
          noteRecording: false,
          voiceBusy: false,
          speechState,
          speechBanner: speechState === 'error' ? '语音失败，请重试或手填' : '识别完成，请核对'
        })
      },
      onError: err => {
        this.setData({
          micDenied: !!(err && err.micDenied),
          syncError: (err && err.message) || '录音失败，请重试或手填',
          speechBanner: (err && err.message) || '语音录入失败'
        })
        getApp().toast((err && err.message) || '语音录入失败')
      },
      onNeedAsr: job => this.transcribeAudioToText(job),
      onLiveFrame: frame => { if (this._liveAsr) this._liveAsr.sendFrame(frame && frame.frameBuffer) },
      onLiveStop: job => this.finishLiveAsr(job)
    }
  },

  closeLiveAsr() {
    if (this._liveAsr) {
      try { this._liveAsr.close() } catch (_) {}
      this._liveAsr = null
    }
    this._liveFailed = false
  },

  startLiveAsr() {
    this.closeLiveAsr()
    this._liveFailed = false
    this._liveFinishing = false
    this._liveFinishPromise = null
    this._liveAsr = createLiveAsr({
      onPartial: (text) => {
        if (this.noteSpeech) this.noteSpeech.setLivePiece(text)
        else this.revealNote(text, true)
      },
      onError: (err) => {
        this._liveFailed = true
        if (!this._unloaded && this.data.speechState === 'recording') {
          this.setData({ speechBanner: (err && err.message) || '实时通道未连上，说完后会再识别' })
        }
      }
    })
    this._liveAsr.connect()
  },

  beginLiveFinish() {
    if (this._liveFinishPromise || !this._liveAsr || this._liveFailed) return this._liveFinishPromise
    this._liveFinishPromise = this._liveAsr.finish().catch(() => '')
    return this._liveFinishPromise
  },

  finishLiveAsr(job) {
    if (this._liveFinishing) return
    this._liveFinishing = true
    const fallback = () => {
      this.closeLiveAsr()
      this._liveFinishing = false
      this._liveFinishPromise = null
      if (job && job.tempFilePath) this.transcribeAudioToText(job)
      else if (job && job.finish) job.finish('')
      else if (job && job.fail) job.fail({ message: '实时识别失败，请重试或手填' })
    }
    const apply = (text) => {
      this.closeLiveAsr()
      this._liveFinishing = false
      this._liveFinishPromise = null
      if (text) job.finish && job.finish(text)
      else fallback()
    }
    if (this._liveFailed) {
      fallback()
      return
    }
    const pending = this.beginLiveFinish()
    if (!pending) {
      fallback()
      return
    }
    pending.then(apply).catch(() => fallback())
  },

  stopTypewriter() {
    if (this._typeTimer && typeof clearInterval === 'function') clearInterval(this._typeTimer)
    this._typeTimer = null
  },

  buzz() {
    if (this.data.reduced) return
    if (typeof wx.vibrateShort === 'function') wx.vibrateShort({ type: 'medium', fail() {} })
  },

  revealNote(target, immediate) {
    const next = String(target || '')
    this.stopTypewriter()
    if (immediate || this.data.reduced || typeof setInterval !== 'function') {
      this.setData({ publicNote: next })
      return
    }
    const goal = Array.from(next)
    let shown = Array.from(this.data.publicNote || '')
    if (goal.slice(0, shown.length).join('') !== shown.join('')) shown = []
    this._typeTimer = setInterval(() => {
      if (this._unloaded) { this.stopTypewriter(); return }
      if (shown.length >= goal.length) {
        this.stopTypewriter()
        this.setData({ publicNote: next })
        return
      }
      shown.push(goal[shown.length])
      this.setData({ publicNote: shown.join('') })
    }, 36)
  },

  planViews(sessions) {
    return (sessions || []).map((row) => ({
      session_id: row.session_id,
      title: row.title || (row.source_type === 'manual' ? '自主训练' : '训练计划')
    }))
  },

  syncSelection(session, exerciseId) {
    const exercises = (session && session.exercises) || []
    const selectedExercise = exercises.find((item) => item.id === exerciseId) || exercises[0] || null
    this.setData({
      session,
      selectedSessionId: session ? session.session_id : '',
      exercises,
      selectedExerciseId: selectedExercise ? selectedExercise.id : '',
      selectedExercise
    })
  },

  loadTodaySessions(studentId) {
    const app = getApp()
    this.setData({ draftError: '', loaded: false })
    const generation = this._loadGeneration = (this._loadGeneration || 0) + 1
    const today = time.todayKey()
    return trainingApi.listSessions(app, { studentId, status: ['draft', 'in_progress', 'completed'] }).then((res) => {
      if (this._unloaded || generation !== this._loadGeneration || this.data.studentId !== studentId) return
      const sessions = (res.data || [])
        .filter((row) => row.source_type !== 'coach_post_session' && row.business_date === today && row.status !== 'abandoned')
        .sort((a, b) => (a.started_at || 0) - (b.started_at || 0))
      this.applySessions(sessions)
    }).catch((err) => {
      if (!this._unloaded && generation === this._loadGeneration) this.setData({ draftError: (err && err.message) || '加载训练失败', loaded: true })
    })
  },

  applySessions(sessions) {
    const rows = sessions || []
    const session = rows.slice().sort((a, b) => (b.ended_at || b.started_at || 0) - (a.ended_at || a.started_at || 0))[0] || null
    const cached = session && this.localDraft(session.session_id)
    const published = !!(session && session.coach_reviewed_at)
    this.setData({
      sessions: rows,
      plans: this.planViews(rows),
      loaded: true,
      published,
      doneSets: rows.reduce((n, row) => n + (row.done_sets || 0), 0),
      totalSets: rows.reduce((n, row) => n + (row.total_sets || 0), 0),
      exerciseCount: rows.reduce((n, row) => n + ((row.exercises || []).length), 0),
      publicNote: cached ? cached.publicNote : (published ? session.public_note || '' : ''),
      privateNote: cached ? cached.privateNote : (published ? session.private_note || '' : '')
    })
    this.syncSelection(session)
  },

  applyReturnedSession(next) {
    if (!next) return
    const current = this.data.session
    const merged = next.session_id ? next : Object.assign({}, current || {}, next)
    const sessions = (this.data.sessions || []).map((row) => row.session_id === merged.session_id ? merged : row)
    const session = !current || !merged.session_id || current.session_id === merged.session_id ? merged : current
    this.setData({
      sessions: sessions.length ? sessions : (merged.session_id ? [merged] : sessions),
      plans: this.planViews(sessions.length ? sessions : (merged.session_id ? [merged] : sessions)),
      published: !!(session && session.coach_reviewed_at),
      doneSets: (sessions.length ? sessions : [session]).reduce((n, row) => n + ((row && row.done_sets) || 0), 0),
      totalSets: (sessions.length ? sessions : [session]).reduce((n, row) => n + ((row && row.total_sets) || 0), 0),
      exerciseCount: (sessions.length ? sessions : [session]).reduce((n, row) => n + (((row && row.exercises) || []).length), 0)
    })
    this.syncSelection(session, this.data.selectedExerciseId)
  },

  localDraft(sessionId) {
    const app = getApp()
    const user = app.globalData.session && app.globalData.session.user
    if (!user || !sessionId) return null
    return (app.globalData.drafts || {})['coach-review:' + user.userId + ':' + this.data.studentId + ':' + sessionId] || null
  },

  onRetryDraft() { if (this.data.studentId) this.loadTodaySessions(this.data.studentId) },
  goStudents() { wx.redirectTo({ url: '/pages/students/index' }) },

  onSelectPlan(e) {
    const id = e.currentTarget.dataset.id
    const session = (this.data.sessions || []).find((row) => row.session_id === id)
    if (!session) return
    this.saveLocalDraft()
    const cached = this.localDraft(session.session_id)
    const published = !!session.coach_reviewed_at
    this.setData({
      published,
      publicNote: cached ? cached.publicNote : (published ? session.public_note || '' : this.data.publicNote),
      privateNote: cached ? cached.privateNote : (published ? session.private_note || '' : this.data.privateNote)
    })
    this.syncSelection(session)
  },

  onSelectExercise(e) {
    const id = e.currentTarget.dataset.id
    this.syncSelection(this.data.session, id)
  },

  onNoteVoiceToggle() {
    this.buzz()
    if (this.data.speechState === 'stopping') return this.forceEndSpeech()
    if (['requesting', 'recording', 'paused', 'interrupted'].includes(this.data.speechState)) return this.stopSpeech()
    this.beginSpeech()
  },
  stopSpeech() { if (this.noteSpeech) this.noteSpeech.stop() },
  forceEndSpeech() {
    this.closeLiveAsr()
    if (typeof clearInterval === 'function') clearInterval(this._voiceClock)
    if (this.noteSpeech) this.noteSpeech.destroy()
    this.noteSpeech = createSpeechComposer(this.speechHooks())
    this.setData({ noteRecording: false, voiceBusy: false, speechState: 'reviewing', speechBanner: '录音已结束，请核对' })
  },
  onPauseSpeech() {
    if (!this.noteSpeech) return
    if (!this.data.canPause) return this.stopSpeech()
    if (['paused', 'interrupted'].includes(this.data.speechState)) this.noteSpeech.resume()
    else this.noteSpeech.pause()
  },
  canLeave() {
    if (!this.commitFieldInputs()) return false
    if (this.voiceActive() || this.data.savingFields || this.data.syncing || Object.keys(this._pendingWrites || {}).length) {
      getApp().toast('请先结束录音并保存当前内容')
      return false
    }
    this.saveLocalDraft()
    return true
  },
  voiceActive() { return ['requesting', 'recording', 'paused', 'interrupted', 'stopping', 'processing'].includes(this.data.speechState) || this.data.voiceBusy },
  onHide() { this.saveLocalDraft(); if (this.data.noteRecording) this.stopSpeech() },
  onPrivateToggle() { this.setData({ showPrivate: !this.data.showPrivate }) },

  saveLocalDraft() {
    if (!this.data.studentId || !this.data.session) return
    const app = getApp()
    const user = app.globalData.session && app.globalData.session.user
    if (!user) return
    app.globalData.drafts = app.globalData.drafts || {}
    app.globalData.drafts['coach-review:' + user.userId + ':' + this.data.studentId + ':' + this.data.session.session_id] = {
      publicNote: this.data.publicNote,
      privateNote: this.data.privateNote
    }
    if (typeof app.persist === 'function') app.persist()
  },

  queueWrite(key, operation) {
    this._pendingWrites = this._pendingWrites || {}
    this._pendingWrites[key] = operation
    return this.flushWrites()
  },
  flushWrites() {
    if (this._draining) return this._draining
    const run = async () => {
      this.setData({ savingFields: true, saveError: '', saveOkHint: '' })
      try {
        while (Object.keys(this._pendingWrites || {}).length) {
          const key = Object.keys(this._pendingWrites)[0]
          const operation = this._pendingWrites[key]
          const response = await operation()
          if (this._unloaded) return false
          this.applyReturnedSession(response.data)
          if (this._pendingWrites[key] === operation) delete this._pendingWrites[key]
        }
        if (!this._unloaded) {
          this.setData({ saveOkHint: '修正已保存' })
          if (typeof clearTimeout === 'function') clearTimeout(this._saveOkTimer)
          this._saveOkTimer = typeof setTimeout === 'function' ? setTimeout(() => { if (!this._unloaded) this.setData({ saveOkHint: '' }) }, 1800) : null
        }
        return true
      } catch (err) {
        if (!this._unloaded) this.setData({ saveError: err.message || '保存失败，输入已保留，请重试', saveOkHint: '' })
        return false
      } finally {
        if (!this._unloaded) this.setData({ savingFields: false })
      }
    }
    this._draining = Promise.resolve().then(run).finally(() => { this._draining = null })
    return this._draining
  },
  onRetrySave() { this.flushWrites() },

  onRequestMic() {
    wx.authorize({
      scope: 'scope.record',
      success: () => this.setData({ micDenied: false }),
      fail: () => {
        this.setData({ micDenied: true })
        getApp().toast('仍无麦克风权限，可继续文字录入')
      }
    })
  },

  beginSpeech() {
    if (!this.data.session || this.voiceActive() || this.data.syncing) return
    this.setData({ speechState: 'requesting', speechTarget: 'note' })
    const app = getApp()
    const start = () => {
      if (this._unloaded) return
      const live = !!this.data.asrLive || this.data.asrProvider === 'qwen'
      const simulatePartial = !live && (this.data.asrProvider || 'mock') === 'mock'
      if (live) this.startLiveAsr()
      if (!this.noteSpeech.start(this.data.publicNote, { simulatePartial, live })) this.setData({ speechState: 'error' })
    }
    const ready = this.data.asrLive || this.data.asrProvider === 'qwen'
      ? Promise.resolve()
      : voiceApi.listProviders().then((p) => {
        if (this._unloaded) return
        this.setData({ asrProvider: (p && p.active) || 'mock', asrLive: !!(p && p.live) })
      }).catch(() => {})
    ready.then(() => {
      wx.getSetting({
        success: (set) => {
          if (set.authSetting['scope.record'] === false) {
            this.setData({ micDenied: true, speechState: 'error' })
            app.toast('无麦克风权限，可改用文字录入')
            return
          }
          start()
        },
        fail: () => start()
      })
    })
  },

  transcribeAudioToText(job) {
    const session = this.data.session
    if (!session) {
      job.fail && job.fail({ message: '学员今天还没有训练记录' })
      return
    }
    const scope = session.session_id
    const current = () => !this._unloaded && this.data.session && this.data.session.session_id === scope
    this.setData({ voiceBusy: true })
    const fs = wx.getFileSystemManager()
    fs.readFile({
      filePath: job.tempFilePath,
      encoding: 'base64',
      success: (file) => {
        if (!current()) return
        const payload = {
          source: 'voice',
          base_revision: session.revision,
          audio_base64: file.data,
          name_hint: this.data.student,
          demo_phrase: '肩胛再稳定一些，下次先降一点重量。'
        }
        if ((this.data.asrProvider || 'mock') !== 'mock') delete payload.demo_phrase
        if (job.audioFormat) {
          payload.audio_format = job.audioFormat
          payload.sample_rate = job.sampleRate || 16000
        }
        voiceApi
          .createTask(session.session_id, payload, 'voice_asr_' + session.session_id + '_' + Date.now())
          .then((res) => {
            if (!current()) return
            const task = res.data
            const transcript = (task.transcript && task.transcript.text) || ((this.data.asrProvider || 'mock') === 'mock' ? payload.demo_phrase || MOCK_DEMO : '')
            if (task.status === 'failed') {
              this.setData({ voiceBusy: false })
              job.fail && job.fail(task.error || { message: '转写失败' })
              return
            }
            this.setData({ voiceBusy: false })
            job.finish && job.finish(transcript)
          })
          .catch((err) => {
            if (!current()) return
            this.setData({ voiceBusy: false })
            job.fail && job.fail(err || { message: '转写失败' })
          })
      },
      fail: () => {
        if (!current()) return
        this.setData({ voiceBusy: false })
        job.fail && job.fail({ message: '读取录音失败' })
      }
    })
  },

  onSetField(e) {
    if (this.data.syncing) return
    const app = getApp()
    const setId = e.currentTarget.dataset.sid
    const sessionId = e.currentTarget.dataset.session || (this.data.session && this.data.session.session_id)
    const field = e.currentTarget.dataset.field
    let val = e.detail.value
    if (val === '' || val == null) return
    val = Number(val)
    if (!Number.isFinite(val) || val < 0 || (field === 'actualReps' && !Number.isInteger(val))) {
      getApp().toast('请输入有效的非负数，次数须为整数')
      return
    }
    const patch = {}
    patch[field] = val
    if (this._fieldInputs) delete this._fieldInputs[setId + ':' + field]
    this.queueWrite('set:' + sessionId + ':' + setId + ':' + field, () => trainingApi.updateActualSet(app, sessionId, setId, patch))
  },
  onFieldInput(e) {
    this._fieldInputs = this._fieldInputs || {}
    const d = e.currentTarget.dataset
    this._fieldInputs[d.sid + ':' + d.field] = { sid: d.sid, session: d.session, field: d.field, value: e.detail.value }
  },
  commitFieldInputs() {
    const inputs = Object.values(this._fieldInputs || {})
    for (const item of inputs) {
      const n = Number(item.value)
      if (item.value === '' || !Number.isFinite(n) || n < 0 || (item.field === 'actualReps' && !Number.isInteger(n))) {
        getApp().toast('请先补全有效的重量和次数')
        return false
      }
    }
    for (const item of inputs) this.onSetField({ currentTarget: { dataset: item }, detail: { value: item.value } })
    return true
  },

  onPublicNote(e) {
    if (this.data.syncing) return
    this.stopTypewriter()
    const value = e.detail.value
    this.setData({ publicNote: value })
    if (this.noteSpeech && typeof this.noteSpeech.setBase === 'function' && this.voiceActive()) this.noteSpeech.setBase(value)
    this.saveLocalDraft()
  },
  onPrivateNote(e) {
    if (this.data.syncing) return
    this.setData({ privateNote: e.detail.value })
    this.saveLocalDraft()
  },
  onDeleteNoteChar() {
    if (this.data.syncing || !this.data.publicNote) return
    this.stopTypewriter()
    const publicNote = lastCharTrim(this.data.publicNote)
    this.setData({ publicNote })
    if (this.noteSpeech && typeof this.noteSpeech.setBase === 'function' && this.voiceActive()) this.noteSpeech.setBase(publicNote)
    this.saveLocalDraft()
  },

  trainingBrief() {
    const session = this.data.session || {}
    const lines = [(this.data.student || '学员') + ' · ' + (session.title || '当天训练')]
    ;(session.exercises || []).forEach((exercise) => {
      const sets = (exercise.sets || []).map((set) => {
        const weight = set.actualWeight == null ? '未记重量' : set.actualWeight + 'kg'
        const reps = set.actualReps == null ? '未记次数' : set.actualReps + '次'
        return weight + '×' + reps
      }).join('，')
      lines.push((exercise.name || '动作') + '：' + (sets || '无组次'))
    })
    if (this.data.publicNote) lines.push('教练口述：' + this.data.publicNote)
    return lines.join('\n')
  },

  appendAiSummary(summary) {
    const text = String(summary || '').trim()
    if (!text) return
    const current = String(this.data.publicNote || '').trim()
    const publicNote = current ? current + '\n\nAI总结：' + text : 'AI总结：' + text
    this.setData({ publicNote })
    this.saveLocalDraft()
  },

  onPublishReview() {
    if (this.data.syncing || this._publishModal || this.voiceActive()) return
    if (!this.commitFieldInputs()) return
    if (this._draining || Object.keys(this._pendingWrites || {}).length) {
      return this.flushWrites().then((ok) => {
        if (!ok) return
        if (this._draining || Object.keys(this._pendingWrites || {}).length) return
        return this.onPublishReview()
      })
    }
    const app = getApp()
    const session = this.data.session
    if (!session) {
      app.toast('学员今天还没有训练记录')
      return
    }
    this._publishModal = true
    return dialog.confirm({
      title: '生成模版报告',
      content: '是否通过 AI 生成一份模版报告？选择是后，会按现有提示词再补一段总结，你仍可继续修改。',
      confirmText: '生成',
      cancelText: '不用'
    }).then((ai) => {
      const next = ai && ai.confirm
        ? this.generateAiSummary()
        : Promise.resolve()
      return next.then(() => dialog.confirm({
        title: '确认并发布',
        content: '将把' + this.data.student + '当天的训练和教练点评一起发布给学员。私人备注不共享。',
        confirmText: '确认发布'
      }))
    }).then((res) => {
      this._publishModal = false
      if (!res || !res.confirm) return
      this.setData({ syncing: true, syncError: '' })
      return trainingApi.publishCoachReview(app, session.session_id, {
        publicNote: this.data.publicNote,
        privateNote: this.data.privateNote
      }).then((resp) => {
        this.applyReturnedSession(resp.data)
        this.setData({ syncing: false, published: true })
        return dialog.alert({ title: '已发布', content: '当天训练和教练点评已同步给学员。' })
      }).catch((err) => {
        this.setData({ syncing: false, syncError: (err && err.message) || '发布失败，请重试' })
        app.toast((err && err.message) || '发布失败')
      })
    }).catch(() => {
      this._publishModal = false
    })
  },

  generateAiSummary() {
    const session = this.data.session
    if (!session) return Promise.resolve()
    this.setData({ syncing: true, speechBanner: '正在生成 AI 总结…' })
    return voiceApi.parseText(session.session_id, this.trainingBrief()).then((res) => {
      const data = (res && res.data) || {}
      this.appendAiSummary(data.session_summary || data.coach_record || '')
      this.setData({ syncing: false, speechBanner: 'AI 总结已写入，请核对后发布' })
    }).catch((err) => {
      this.setData({ syncing: false, syncError: (err && err.message) || 'AI 总结生成失败，可继续手改后发布' })
      getApp().toast((err && err.message) || 'AI 总结生成失败')
    })
  },

  goEditPlan() {
    const studentId = this.data.studentId
    const query = studentId ? '?studentId=' + encodeURIComponent(studentId) : ''
    wx.navigateTo({ url: '/pages/plans/index' + query })
  }
})
