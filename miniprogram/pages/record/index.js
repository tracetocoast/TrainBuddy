const { syncRoleBar } = require('../../utils/role')
const { requireCoachRole } = require('../../utils/guard')
const { canCoachReadStudent } = require('../../utils/permission')
const trainingApi = require('../../services/trainingApi')
const voiceApi = require('../../services/voiceApi')
const { createSpeechComposer, MOCK_DEMO } = require('../../utils/speechComposer')
const interaction = require('../../utils/interaction')
const dialog = require('../../utils/dialog')
const time = require('../../utils/time')

Page({
  data: {
    role: 'coach',
    student: '',
    studentId: '',
    session: null,
    sessions: [],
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
    clearInterval(this._voiceClock)
    if (this.noteSpeech) this.noteSpeech.destroy()
  },

  onShow() {
    if (!requireCoachRole(this)) return
    const app = getApp()
    syncRoleBar(this)
    this.setData({ studentLoading: true, studentError: '' })
    voiceApi.listProviders().then((p) => {
      if (this._unloaded) return
      this.setData({ asrProvider: (p && p.active) || 'mock' })
    }).catch(() => {})

    const studentId = app.globalData.activeSubjectId || ''
    const student = app.globalData.student || ''
    if (!studentId) {
      this.setData({ studentLoading: false, studentId: '', student: '', sessions: [], session: null, loaded: true })
      return
    }
    const check = canCoachReadStudent(app, app.globalData.session.user.userId, studentId)
    if (!check.ok) {
      this.setData({ studentLoading: false, studentError: check.message || '无权访问该学员', studentId: '', sessions: [] })
      return
    }
    this.setData({ studentLoading: false, studentId, student })
    this.loadTodaySessions(studentId)
  },

  speechHooks() {
    return {
      onRequest: () => this.setData({ speechTarget: 'note', speechState: 'requesting', speechBanner: '正在申请麦克风…' }),
      onStart: info => {
        this._tickAt = Date.now()
        this._elapsed = 0
        this.setData({ speechTarget: 'note', speechState: 'recording', canPause: !!info.canPause, speechSeconds: 0, noteRecording: true, speechBanner: '正在录音…' })
        clearInterval(this._voiceClock)
        this._voiceClock = setInterval(() => {
          if (this._unloaded || this.data.speechState !== 'recording') return
          this._elapsed += Date.now() - this._tickAt
          this._tickAt = Date.now()
          this.setData({ speechSeconds: Math.floor(this._elapsed / 1000) })
        }, 1000)
      },
      onPause: info => {
        this._elapsed += Date.now() - this._tickAt
        const speechState = info && info.interrupted ? 'interrupted' : 'paused'
        this.setData({ speechState, speechBanner: speechState === 'interrupted' ? '录音被中断，可继续或结束' : '录音已暂停' })
      },
      onResume: () => { this._tickAt = Date.now(); this.setData({ speechState: 'recording', speechBanner: '正在录音…' }) },
      onStopping: () => this.setData({ speechState: 'stopping', speechBanner: '正在结束录音…' }),
      onProcessing: () => this.setData({ noteRecording: false, speechState: 'processing', voiceBusy: true, speechBanner: '正在识别…' }),
      onPartial: text => this.setData({ publicNote: text }),
      onFinal: text => { this.setData({ publicNote: text }); this.saveLocalDraft() },
      onEnd: info => {
        clearInterval(this._voiceClock)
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
      onNeedAsr: job => this.transcribeAudioToText(job)
    }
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
      session,
      loaded: true,
      published,
      doneSets: rows.reduce((n, row) => n + (row.done_sets || 0), 0),
      totalSets: rows.reduce((n, row) => n + (row.total_sets || 0), 0),
      exerciseCount: rows.reduce((n, row) => n + ((row.exercises || []).length), 0),
      publicNote: cached ? cached.publicNote : (published ? session.public_note || '' : ''),
      privateNote: cached ? cached.privateNote : (published ? session.private_note || '' : '')
    })
  },

  applyReturnedSession(next) {
    if (!next) return
    const current = this.data.session
    const merged = next.session_id ? next : Object.assign({}, current || {}, next)
    const sessions = (this.data.sessions || []).map((row) => row.session_id === merged.session_id ? merged : row)
    const session = !current || !merged.session_id || current.session_id === merged.session_id ? merged : current
    this.setData({
      sessions: sessions.length ? sessions : (merged.session_id ? [merged] : sessions),
      session,
      published: !!(session && session.coach_reviewed_at),
      doneSets: (sessions.length ? sessions : [session]).reduce((n, row) => n + ((row && row.done_sets) || 0), 0),
      totalSets: (sessions.length ? sessions : [session]).reduce((n, row) => n + ((row && row.total_sets) || 0), 0),
      exerciseCount: (sessions.length ? sessions : [session]).reduce((n, row) => n + (((row && row.exercises) || []).length), 0)
    })
  },

  localDraft(sessionId) {
    const app = getApp()
    const user = app.globalData.session && app.globalData.session.user
    if (!user || !sessionId) return null
    return (app.globalData.drafts || {})['coach-review:' + user.userId + ':' + this.data.studentId + ':' + sessionId] || null
  },

  onRetryDraft() { if (this.data.studentId) this.loadTodaySessions(this.data.studentId) },
  goStudents() { wx.redirectTo({ url: '/pages/students/index' }) },

  onNoteVoiceToggle() {
    if (['requesting', 'recording', 'paused', 'interrupted'].includes(this.data.speechState)) return this.stopSpeech()
    this.beginSpeech()
  },
  stopSpeech() { if (this.noteSpeech) this.noteSpeech.stop() },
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
          clearTimeout(this._saveOkTimer)
          this._saveOkTimer = setTimeout(() => { if (!this._unloaded) this.setData({ saveOkHint: '' }) }, 1800)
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
      const simulatePartial = (this.data.asrProvider || 'mock') === 'mock'
      if (!this.noteSpeech.start(this.data.publicNote, { simulatePartial })) this.setData({ speechState: 'error' })
    }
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
    this.setData({ publicNote: e.detail.value })
    this.saveLocalDraft()
  },
  onPrivateNote(e) {
    if (this.data.syncing) return
    this.setData({ privateNote: e.detail.value })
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
      title: '确认并发布',
      content: '将把' + this.data.student + '当天的训练和教练点评一起发布给学员。私人备注不共享。',
      confirmText: '确认发布'
    }).then((res) => {
      this._publishModal = false
      if (!res.confirm) return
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
    })
  },

  goEditPlan() {
    const studentId = this.data.studentId
    const query = studentId ? '?studentId=' + encodeURIComponent(studentId) : ''
    wx.navigateTo({ url: '/pages/plans/index' + query })
  }
})
