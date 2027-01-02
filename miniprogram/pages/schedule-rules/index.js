const { requireCoachRole } = require('../../utils/guard')
const bookingApi = require('../../services/bookingApi')
const time = require('../../utils/time')
const dialog = require('../../utils/dialog')
const interaction = require('../../utils/interaction')
const { SCHEDULE_CONFIG } = require('../../utils/scheduleConfig')

const WD = ['日', '一', '二', '三', '四', '五', '六']
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

function clone(value) {
  return JSON.parse(JSON.stringify(value || []))
}

function hmToMin(hm) {
  const parts = String(hm || '').split(':')
  return Number(parts[0]) * 60 + Number(parts[1] || 0)
}

function weekdayLabel(weekday) {
  return '周' + WD[weekday]
}

function presentRule(rule) {
  const course = (SCHEDULE_CONFIG.courseTypes || []).find((item) => item.id === rule.courseTypeId) || SCHEDULE_CONFIG.courseTypes[0]
  return Object.assign({}, rule, {
    weekdayLabel: WD[rule.weekday],
    courseName: course ? course.name : '私教课'
  })
}

function presentException(ex) {
  return Object.assign({}, ex, {
    typeLabel: ex.type === 'open' ? '临时开放' : '关闭',
    rangeText: time.isoShanghai(ex.startAt).replace('T', ' ').slice(0, 16) + ' – ' + time.isoShanghai(ex.endAt).replace('T', ' ').slice(11, 16)
  })
}

function emptyDraft(weekday) {
  return {
    id: '',
    weekday: weekday,
    startLocal: '09:00',
    endLocal: '12:00',
    durationMin: SCHEDULE_CONFIG.defaultDurationMin,
    bufferMin: SCHEDULE_CONFIG.defaultBufferMin,
    location: '私教工作室',
    courseTypeId: 'private_strength_60'
  }
}

Page({
  data: {
    demoTools: false,
    reduced: false,
    loading: true,
    loadError: '',
    saving: false,
    dirty: false,
    rules: [],
    exceptions: [],
    weekDays: [],
    selectedWeekday: 1,
    selectedWeekdayLabel: '一',
    dayRules: [],
    baseRevision: 0,
    minBook: SCHEDULE_CONFIG.minBookAheadMin,
    cancelH: SCHEDULE_CONFIG.cancelOrChangeAheadMin / 60,
    pendingH: SCHEDULE_CONFIG.pendingExpireMin / 60,
    courseTypes: SCHEDULE_CONFIG.courseTypes,
    editorOpen: false,
    editorMode: 'create',
    draft: emptyDraft(1),
    exceptionOpen: false,
    exceptionDraft: {
      type: 'closed',
      dateKey: '',
      startLocal: '09:00',
      endLocal: '12:00',
      reason: ''
    },
    conflictOpen: false,
    conflicts: [],
    pendingSave: ''
  },

  onLoad(query) {
    let develop = false
    try { develop = wx.getAccountInfoSync().miniProgram.envVersion === 'develop' } catch (_) {}
    this.setData({
      demoTools: develop && !!query && query.demo === '1',
      reduced: interaction.reducedMotion(),
      selectedWeekday: time.toShanghaiParts(Date.now()).weekday
    })
  },

  onShow() {
    if (!requireCoachRole(this)) return
    if (this.data.dirty) return
    this.reload()
  },

  coachId() {
    const app = getApp()
    return (
      (app.globalData.session.user.coachProfile &&
        app.globalData.session.user.coachProfile.coachId) ||
      'coach_001'
    )
  },

  syncView(rules, extra) {
    const selected = extra && extra.selectedWeekday != null ? extra.selectedWeekday : this.data.selectedWeekday
    const weekDays = WEEK_ORDER.map((weekday) => ({
      weekday,
      label: WD[weekday],
      count: (rules || []).filter((item) => item.weekday === weekday).length
    }))
    const dayRules = (rules || [])
      .filter((item) => item.weekday === selected)
      .sort((a, b) => hmToMin(a.startLocal) - hmToMin(b.startLocal))
      .map(presentRule)
    this.setData(Object.assign({
      rules,
      weekDays,
      selectedWeekday: selected,
      selectedWeekdayLabel: WD[selected],
      dayRules
    }, extra || {}))
  },

  reload() {
    const app = getApp()
    this.setData({ loading: true, loadError: '' })
    bookingApi.getAvailability(app, this.coachId()).then((res) => {
      const rules = (res.data.rules || []).map(presentRule)
      const exceptions = (res.data.exceptions || []).map(presentException)
      this._savedRules = clone(rules)
      this.syncView(rules, {
        exceptions,
        baseRevision: res.data.base_revision,
        dirty: false,
        loading: false,
        loadError: ''
      })
    }).catch((err) => {
      this.setData({ loading: false, loadError: (err && err.message) || '上课时间加载失败' })
    })
  },

  onPickWeekday(e) {
    this.syncView(this.data.rules, { selectedWeekday: Number(e.currentTarget.dataset.weekday) })
  },

  onAddRule() {
    this.setData({
      editorOpen: true,
      editorMode: 'create',
      draft: emptyDraft(this.data.selectedWeekday)
    })
  },

  onEditRule(e) {
    const id = e.currentTarget.dataset.id
    const rule = (this.data.rules || []).find((item) => item.id === id)
    if (!rule) return
    this.setData({
      editorOpen: true,
      editorMode: 'edit',
      draft: {
        id: rule.id,
        weekday: rule.weekday,
        startLocal: rule.startLocal,
        endLocal: rule.endLocal,
        durationMin: rule.durationMin,
        bufferMin: rule.bufferMin,
        location: rule.location,
        courseTypeId: rule.courseTypeId
      }
    })
  },

  onCloseEditor() {
    this.setData({ editorOpen: false })
  },

  onDraftField(e) {
    const field = e.currentTarget.dataset.field
    const draft = Object.assign({}, this.data.draft)
    draft[field] = e.detail.value
    this.setData({ draft })
  },

  onDraftNumber(e) {
    const field = e.currentTarget.dataset.field
    const draft = Object.assign({}, this.data.draft)
    draft[field] = Number(e.currentTarget.dataset.value)
    this.setData({ draft })
  },

  onDraftCourse(e) {
    const draft = Object.assign({}, this.data.draft)
    draft.courseTypeId = e.currentTarget.dataset.id
    const course = (SCHEDULE_CONFIG.courseTypes || []).find((item) => item.id === draft.courseTypeId)
    if (course) {
      draft.durationMin = course.durationMin
      if (!draft.location) draft.location = course.location
    }
    this.setData({ draft })
  },

  validateDraft(draft, rules, ignoreId) {
    if (hmToMin(draft.startLocal) >= hmToMin(draft.endLocal)) return '结束时间要晚于开始时间'
    if (hmToMin(draft.endLocal) - hmToMin(draft.startLocal) < Number(draft.durationMin)) return '时段长度不能短于一节课时'
    const overlap = (rules || []).some((item) => {
      if (ignoreId && item.id === ignoreId) return false
      if (item.weekday !== draft.weekday) return false
      return hmToMin(draft.startLocal) < hmToMin(item.endLocal) && hmToMin(draft.endLocal) > hmToMin(item.startLocal)
    })
    if (overlap) return '同一天的上课时段不能重叠'
    return ''
  },

  onSaveDraft() {
    const draft = this.data.draft
    const message = this.validateDraft(draft, this.data.rules, draft.id)
    if (message) {
      getApp().toast(message)
      return
    }
    const next = presentRule(Object.assign({}, draft, { id: draft.id || ('local_' + Date.now()) }))
    const rules = (this.data.rules || []).filter((item) => item.id !== next.id).concat([next])
    this.syncView(rules, { dirty: true, editorOpen: false, selectedWeekday: next.weekday })
  },

  onDeleteRule() {
    const id = this.data.draft.id
    dialog.confirm({
      title: '删除这个时段',
      content: '删除后，这一天对应空档将不再开放给学员预约。已有课程仍会保留。',
      confirmText: '删除',
      danger: true
    }).then((res) => {
      if (!res.confirm) return
      const rules = (this.data.rules || []).filter((item) => item.id !== id)
      this.syncView(rules, { dirty: true, editorOpen: false })
    })
  },

  payloadRules() {
    return (this.data.rules || []).map((rule) => ({
      id: String(rule.id || '').indexOf('local_') === 0 ? undefined : rule.id,
      weekday: rule.weekday,
      startLocal: rule.startLocal,
      endLocal: rule.endLocal,
      durationMin: rule.durationMin,
      bufferMin: rule.bufferMin,
      location: rule.location,
      courseTypeId: rule.courseTypeId
    }))
  },

  openConflicts(conflicts, pendingSave) {
    this.setData({
      conflictOpen: true,
      pendingSave,
      conflicts: (conflicts || []).map((item) => Object.assign({}, item, {
        statusLabel: bookingApi.statusLabel(item.status)
      }))
    })
  },

  onSaveRules() {
    if (this.data.saving || !this.data.dirty) return
    const app = getApp()
    this.setData({ saving: true })
    bookingApi.previewAvailability(app, this.coachId(), {
      rules: this.payloadRules(),
      exceptions: this.data.exceptions
    }).then((res) => {
      const conflicts = (res.data && res.data.conflicts) || []
      this.setData({ saving: false })
      if (conflicts.length) {
        this.openConflicts(conflicts, 'rules')
        return
      }
      return this.commitRules()
    }).catch((err) => {
      this.setData({ saving: false })
      app.toast((err && err.message) || '核对冲突失败')
    })
  },

  commitRules() {
    const app = getApp()
    this.setData({ saving: true, conflictOpen: false })
    return bookingApi.patchAvailability(app, this.coachId(), {
      rules: this.payloadRules(),
      baseRevision: this.data.baseRevision
    }).then(() => {
      app.toast('上课时间已保存')
      this.reload()
    }).catch((err) => {
      app.toast((err && err.message) || '保存失败')
    }).then(() => {
      this.setData({ saving: false, pendingSave: '' })
    })
  },

  onAddException() {
    this.setData({
      exceptionOpen: true,
      exceptionDraft: {
        type: 'closed',
        dateKey: time.addDays(time.todayKey(), 1),
        startLocal: '09:00',
        endLocal: '12:00',
        reason: ''
      }
    })
  },

  onCloseException() {
    this.setData({ exceptionOpen: false })
  },

  onExceptionField(e) {
    const field = e.currentTarget.dataset.field
    const draft = Object.assign({}, this.data.exceptionDraft)
    draft[field] = e.detail.value
    this.setData({ exceptionDraft: draft })
  },

  onExceptionType(e) {
    const draft = Object.assign({}, this.data.exceptionDraft)
    draft.type = e.currentTarget.dataset.type
    this.setData({ exceptionDraft: draft })
  },

  exceptionPayload(draft) {
    return {
      coachId: this.coachId(),
      startAt: time.shanghaiLocalToMs(draft.dateKey, draft.startLocal),
      endAt: time.shanghaiLocalToMs(draft.dateKey, draft.endLocal),
      type: draft.type,
      reason: draft.reason || ''
    }
  },

  onSaveException() {
    const draft = this.data.exceptionDraft
    if (!draft.dateKey || hmToMin(draft.startLocal) >= hmToMin(draft.endLocal)) {
      getApp().toast('请填写有效的日期和时段')
      return
    }
    const payload = this.exceptionPayload(draft)
    const nextExceptions = (this.data.exceptions || []).concat([payload])
    const app = getApp()
    this.setData({ saving: true })
    bookingApi.previewAvailability(app, this.coachId(), {
      rules: this.payloadRules(),
      exceptions: nextExceptions
    }).then((res) => {
      const conflicts = (res.data && res.data.conflicts) || []
      this.setData({ saving: false })
      if (conflicts.length) {
        this._pendingException = payload
        this.openConflicts(conflicts, 'exception')
        return
      }
      return this.commitException(payload)
    }).catch((err) => {
      this.setData({ saving: false })
      app.toast((err && err.message) || '核对冲突失败')
    })
  },

  commitException(payload) {
    const app = getApp()
    this.setData({ saving: true, conflictOpen: false, exceptionOpen: false })
    return bookingApi.addException(app, payload || this._pendingException).then(() => {
      app.toast(payload && payload.type === 'open' ? '已临时开放' : '已添加日期例外')
      this.reload()
    }).catch((err) => {
      app.toast((err && err.message) || '保存失败')
    }).then(() => {
      this._pendingException = null
      this.setData({ saving: false, pendingSave: '' })
    })
  },

  onDeleteException(e) {
    const id = e.currentTarget.dataset.id
    const current = (this.data.exceptions || []).find((item) => item.id === id)
    if (!current) return
    dialog.confirm({
      title: '删除这条例外',
      content: '删除后，这一天会重新按周规则开放或关闭。',
      confirmText: '删除',
      danger: true
    }).then((res) => {
      if (!res.confirm) return
      const nextExceptions = (this.data.exceptions || []).filter((item) => item.id !== id)
      const app = getApp()
      return bookingApi.previewAvailability(app, this.coachId(), {
        rules: this.payloadRules(),
        exceptions: nextExceptions
      }).then((preview) => {
        const conflicts = (preview.data && preview.data.conflicts) || []
        if (conflicts.length) {
          this._pendingDeleteException = id
          this.openConflicts(conflicts, 'delete-exception')
          return
        }
        return this.commitDeleteException(id)
      })
    }).catch((err) => {
      getApp().toast((err && err.message) || '删除失败')
    })
  },

  commitDeleteException(id) {
    const app = getApp()
    this.setData({ saving: true, conflictOpen: false })
    return bookingApi.removeException(app, this.coachId(), id || this._pendingDeleteException).then(() => {
      app.toast('已删除例外')
      this.reload()
    }).catch((err) => {
      app.toast((err && err.message) || '删除失败')
    }).then(() => {
      this._pendingDeleteException = ''
      this.setData({ saving: false, pendingSave: '' })
    })
  },

  onCloseConflict() {
    this.setData({ conflictOpen: false, pendingSave: '' })
    this._pendingException = null
    this._pendingDeleteException = ''
  },

  onKeepAndSave() {
    if (this.data.pendingSave === 'rules') return this.commitRules()
    if (this.data.pendingSave === 'exception') return this.commitException(this._pendingException)
    if (this.data.pendingSave === 'delete-exception') return this.commitDeleteException(this._pendingDeleteException)
  },

  onOpenConflictBooking(e) {
    const id = e.currentTarget.dataset.id
    if (id) wx.navigateTo({ url: '/pages/booking-detail/index?id=' + id })
  },

  onAddSunday() {
    if (!this.data.demoTools) return
    const app = getApp()
    const rules = this.payloadRules().concat([{
      weekday: 0,
      startLocal: '10:00',
      endLocal: '14:00',
      durationMin: 60,
      bufferMin: 0,
      location: '私教工作室',
      courseTypeId: 'private_strength_60'
    }])
    bookingApi.patchAvailability(app, this.coachId(), {
      rules,
      baseRevision: this.data.baseRevision
    }).then(() => {
      app.toast('已更新周规则')
      this.reload()
    }).catch((err) => app.toast((err && err.message) || '保存失败'))
  },

  onCloseTomorrowMorning() {
    if (!this.data.demoTools) return
    const app = getApp()
    const tomorrow = time.addDays(time.todayKey(), 1)
    bookingApi.addException(app, {
      coachId: this.coachId(),
      startAt: time.shanghaiLocalToMs(tomorrow, '09:00'),
      endAt: time.shanghaiLocalToMs(tomorrow, '12:00'),
      type: 'closed',
      reason: '临时休息'
    }).then(() => {
      app.toast('已添加关闭例外')
      this.reload()
    })
  },

  swallow() {}
})
