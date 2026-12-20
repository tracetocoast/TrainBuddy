const { syncRoleBar } = require('../../utils/role')
const { requireLogin } = require('../../utils/guard')
const bindingApi = require('../../services/bindingApi')
const bookingApi = require('../../services/bookingApi')
const time = require('../../utils/time')
const { SCHEDULE_CONFIG } = require('../../utils/scheduleConfig')
const interaction = require('../../utils/interaction')
const dialog = require('../../utils/dialog')

function presentBookingRow(row) {
  const tone = bookingApi.statusTone(row.status)
  return Object.assign({}, row, {
    statusLabel: bookingApi.statusLabel(row.status),
    statusTone: tone,
    statusPillClass: 'statuspill-' + tone
  })
}

function recentMyBookings(list, limit) {
  return (list || [])
    .slice()
    .sort((a, b) => (Number(b.startAt) || 0) - (Number(a.startAt) || 0))
    .slice(0, limit)
}

const SCOPE_DAYS = { week: 7, month: 30 }
const SCOPE_LABEL = { week: '近一周', month: '近一个月' }
const KIND_LABEL = { work: '工作日', rest: '休息日', custom: '自定义' }
const WEEK_OPTIONS = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 0, label: '日' }
]

function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

function weekdayOf(dateKey) {
  return time.toShanghaiParts(time.shanghaiLocalToMs(dateKey, '12:00')).weekday
}

function shiftMonth(monthKey, delta) {
  const parts = String(monthKey || '').split('-').map(Number)
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1 + delta, 1))
  return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1)
}

function weekdaysFor(kind, custom) {
  if (kind === 'work') return [1, 2, 3, 4, 5]
  if (kind === 'rest') return [0, 6]
  return (custom || []).slice()
}

function draftDayList(selected) {
  const on = {}
  ;(selected || []).forEach((value) => { on[value] = true })
  return WEEK_OPTIONS.map((item) => Object.assign({}, item, { on: !!on[item.value] }))
}

function datesForStrategy(today, scope, weekdays) {
  const count = SCOPE_DAYS[scope] || 7
  const allow = {}
  ;(weekdays || []).forEach((value) => { allow[value] = true })
  return time.listDateKeys(today, count).filter((key) => allow[weekdayOf(key)])
}

function monthChoices(today) {
  const horizon = time.addDays(today, 29)
  const list = []
  let cur = today.slice(0, 7)
  const end = horizon.slice(0, 7)
  while (cur <= end) {
    const parts = cur.split('-')
    list.push({ key: cur, label: parts[0] + '年' + Number(parts[1]) + '月' })
    cur = shiftMonth(cur, 1)
  }
  return list
}

function buildCalendar(monthKey, today, pickMode, selectedDates) {
  const choices = monthChoices(today)
  const first = choices[0] ? choices[0].key : today.slice(0, 7)
  const last = choices.length ? choices[choices.length - 1].key : first
  let month = monthKey && monthKey >= first && monthKey <= last ? monthKey : first
  const parts = month.split('-').map(Number)
  const firstKey = parts[0] + '-' + pad2(parts[1]) + '-01'
  const lead = weekdayOf(firstKey)
  const days = new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate()
  const horizon = time.addDays(today, 29)
  const selected = {}
  if (pickMode === 'dates') (selectedDates || []).forEach((key) => { selected[key] = true })
  const locked = pickMode === 'fixed'
  const cells = []
  for (let i = 0; i < lead; i++) cells.push({ empty: true, key: 'pad-' + i })
  for (let day = 1; day <= days; day++) {
    const dateKey = parts[0] + '-' + pad2(parts[1]) + '-' + pad2(day)
    const inWindow = dateKey >= today && dateKey <= horizon
    cells.push({
      empty: false,
      key: dateKey,
      dateKey,
      day: String(day),
      isToday: dateKey === today,
      selected: !!selected[dateKey],
      selectable: !locked && inWindow,
      muted: locked || !inWindow
    })
  }
  return {
    calendarMonth: month,
    calendarTitle: parts[0] + '年' + parts[1] + '月',
    calendarCells: cells,
    canPrevMonth: month > first,
    canNextMonth: month < last
  }
}

function patternKey(slot) {
  return String(slot.startLabel || '') + '|' + String(slot.endLabel || '') + '|' + String(slot.courseTypeId || '')
}

function groupSlots(slots) {
  const groups = []
  const index = {}
  ;(slots || []).forEach((slot) => {
    const dateKey = slot.dateKey || ''
    if (!index[dateKey]) {
      const lab = dateKey ? time.formatDateLabel(dateKey) : null
      index[dateKey] = {
        dateKey,
        label: lab ? lab.month + '月' + Number(lab.day) + '日 ' + lab.weekday : '已选日期',
        slots: []
      }
      groups.push(index[dateKey])
    }
    index[dateKey].slots.push(slot)
  })
  return groups
}

function presentSlot(slot, selected) {
  const available = slot.status === 'open' && Number(slot.startAt) > Date.now()
  let displayStatus = slot.displayStatus || ''
  if (!displayStatus) {
    if (available) displayStatus = '可预约'
    else if (slot.status === 'open') displayStatus = '已过期'
    else displayStatus = bookingApi.statusLabel(slot.status) || '不可约'
  }
  return Object.assign({}, slot, {
    available,
    selected: !!(available && selected),
    displayStatus,
    stateMark: available && selected ? '已选 ✓' : available ? '可约' : '不可约'
  })
}

/** 自然周：周一为一周起点 */
function mondayOf(dateKey) {
  const wd = time.toShanghaiParts(time.shanghaiLocalToMs(dateKey, '12:00')).weekday
  return time.addDays(dateKey, -((wd + 6) % 7))
}

function weekRangeLabel(mondayKey) {
  const start = time.formatDateLabel(mondayKey)
  const end = time.formatDateLabel(time.addDays(mondayKey, 6))
  return (
    start.month +
    '月' +
    Number(start.day) +
    '日 – ' +
    end.month +
    '月' +
    Number(end.day) +
    '日'
  )
}

function coachDayHeading(dateKey, bookings) {
  const lab = time.formatDateLabel(dateKey)
  const list = bookings || []
  const pending = list.filter((b) => b.status === 'pending').length
  let text =
    lab.month + '月' + Number(lab.day) + '日 · ' + lab.weekday + ' · 共 ' + list.length + ' 节'
  if (pending) text += ' · ' + pending + ' 待确认'
  return text
}

function presentWeekLesson(row) {
  const presented = presentBookingRow(row)
  return {
    booking_id: row.booking_id,
    startLabel: row.startLabel,
    endLabel: row.endLabel,
    student_name: row.student_name || '学员',
    course_name: row.course_name || '',
    statusLabel: presented.statusLabel,
    statusPillClass: presented.statusPillClass,
    isPending: row.status === 'pending'
  }
}

Page({
  data: {
    role: 'student',
    hasBinding: false,
    coachName: '',
    coachId: '',
    dateList: [],
    selectedDate: '',
    todayKey: '',
    monthTitle: '',
    openDays: SCHEDULE_CONFIG.openDaysAhead,
    daySlots: [],
    availableSlotCount: 0,
    myBookings: [],
    submitting: false,
    actionState: 'idle', bookingError: '', slotsError: '', slotsLoading: false,
    timeOptions: [], timeIndex: 0, selectedSlots: [], selectedCount: 0, selectedSummary: '', reduced: false,
    coachTab: 'day', coachLoading: false, showScheduleTools: false, showOpenSlots: false,
    pendingList: [],
    changeList: [],
    pendingCount: 0,
    coachDayBookings: [],
    coachDayHeading: '',
    openSlotsPreview: [],
    weekSummary: [],
    weekAnchor: '',
    weekRangeLabel: '',
    selectedDateLabel: '',
    pickMode: '',
    selectedDates: null,
    fixedSummary: '',
    fixedScope: '',
    fixedKind: '',
    fixedWeekdays: [],
    strategyOpen: false,
    draftScope: 'week',
    draftKind: 'work',
    draftDays: draftDayList([]),
    calendarMonth: '',
    calendarTitle: '',
    calendarCells: [],
    canPrevMonth: false,
    canNextMonth: false,
    slotGroups: [],
    batchCount: 0
  },

  onLoad(query) { if (query && ['day','week','pending'].includes(query.tab)) this.setData({ coachTab:query.tab }) },
  onShow() {
    if (!requireLogin(this)) return
    syncRoleBar(this)
    this.setData({ reduced: interaction.reducedMotion() })
    const app = getApp()
    wx.setNavigationBarTitle({
      title: app.globalData.role === 'coach' ? '日程' : '约课'
    })
    this.initDates()
    this.refresh()
  },
  onUnload() { this._refreshGeneration = (this._refreshGeneration || 0) + 1 },

  enrichDates(dateList, selectedDate, today, dayMeta, options) {
    const meta = dayMeta || {}
    const coachMode = !!(options && options.coachMode)
    return (dateList || []).map((item) => {
      const m = meta[item.dateKey] || {}
      const isToday = item.dateKey === today
      const isSelected = item.dateKey === selectedDate
      let availClass = ''
      let availMark = ''
      if (!coachMode && m.loaded) {
        if (m.hasOpen) {
          availClass = 'is-open'
          availMark = '可约'
        } else {
          availClass = 'is-closed'
          availMark = '满/无'
        }
      }
      return Object.assign({}, item, {
        isToday,
        isSelected,
        availClass,
        availMark,
        mark: isToday ? '今天' : availMark
      })
    })
  },

  coachDateOptions() {
    return { coachMode: this.data.role === 'coach' || getApp().globalData.role === 'coach' }
  },

  initDates() {
    const today = time.todayKey()
    const keys = time.listDateKeys(today, SCHEDULE_CONFIG.openDaysAhead)
    const raw = keys.map((k) => time.formatDateLabel(k))
    const selectedDate = this.data.selectedDate || today
    const role = this.data.role || 'student'
    let selectedDates = this.data.selectedDates
    if (!Array.isArray(selectedDates) && role !== 'coach') selectedDates = []
    const lab = time.formatDateLabel(selectedDate)
    this._dayMeta = this._dayMeta || {}
    const calendar = buildCalendar(
      this.data.calendarMonth || selectedDate.slice(0, 7),
      today,
      this.data.pickMode,
      Array.isArray(selectedDates) ? selectedDates : []
    )
    const weekAnchor = mondayOf(selectedDate)
    this.setData(Object.assign({
      todayKey: today,
      dateList: this.enrichDates(raw, selectedDate, today, this._dayMeta, this.coachDateOptions()),
      selectedDate,
      selectedDates,
      selectedDateLabel: lab.month + '/' + Number(lab.day) + ' · ' + lab.weekday,
      monthTitle: lab.year + ' 年 ' + lab.month + ' 月',
      openDays: SCHEDULE_CONFIG.openDaysAhead,
      weekAnchor,
      weekRangeLabel: weekRangeLabel(weekAnchor)
    }, calendar))
  },

  markSelectedDayMeta(hasOpen) {
    const key = this.data.selectedDate
    if (!key) return
    this._dayMeta = this._dayMeta || {}
    this._dayMeta[key] = { loaded: true, hasOpen: !!hasOpen }
    this.setData({
      dateList: this.enrichDates(
        this.data.dateList,
        key,
        this.data.todayKey || time.todayKey(),
        this._dayMeta,
        this.coachDateOptions()
      )
    })
  },

  refresh() {
    const app = getApp()
    if (app.globalData.role === 'coach') {
      this.refreshCoach()
    } else {
      this.refreshStudent()
    }
  },

  chosenDates() {
    const chosen = this.data.selectedDates
    if (Array.isArray(chosen)) return chosen.slice().sort()
    return this.data.selectedDate ? [this.data.selectedDate] : []
  },

  slotQuery(dates) {
    if (!dates.length) return null
    let fromDate = dates[0]
    let toDate = dates[dates.length - 1]
    let allow = null
    if (dates.length > 1) {
      const today = this.data.todayKey || time.todayKey()
      const openEnd = time.addDays(today, Math.max(SCHEDULE_CONFIG.openDaysAhead - 1, 0))
      const capped = dates.filter((key) => key >= today && key <= openEnd)
      if (!capped.length) return null
      allow = {}
      capped.forEach((key) => { allow[key] = true })
      fromDate = capped[0]
      toDate = capped[capped.length - 1]
    }
    return { fromDate, toDate, allow }
  },

  refreshStudent() {
    const generation = this._refreshGeneration = (this._refreshGeneration || 0) + 1
    const dates = this.chosenDates()
    const owner = this.studentOwner()
    this.setData({ slotsLoading: true, slotsError: '' })
    const app = getApp()
    const user = app.globalData.session.user
    bindingApi.refreshMe(app).then((me) => {
      if (generation !== this._refreshGeneration || getApp().globalData.role !== 'student' || owner !== this.studentOwner()) return
      const primary =
        (me && me.primaryBinding) || bindingApi.getActivePrimaryCoach(app, user.userId)
      if (!primary) {
        this.setData({
          hasBinding: false,
          coachName: '',
          coachId: '',
          daySlots: [],
          slotGroups: [],
          myBookings: []
          , slotsLoading: false, selectedSlots: [], selectedCount: 0, selectedSummary: '', timeOptions: []
        })
        return
      }
      this.setData({
        hasBinding: true,
        coachName: primary.coachName,
        coachId: primary.coachId
      })
      const query = this.slotQuery(dates)
      const slotTask = query
        ? bookingApi.getSlots(app, {
          coachId: primary.coachId,
          fromDate: query.fromDate,
          toDate: query.toDate
        }).then((res) => {
          if (generation !== this._refreshGeneration || owner !== this.studentOwner()) return
          const previous = this.data.selectedSlots || []
          const fixed = this.data.pickMode === 'fixed' && dates.length > 1
          const prevKeys = {}
          const prevPatterns = {}
          previous.forEach((slot) => {
            prevKeys[this.slotKey(slot)] = true
            prevPatterns[patternKey(slot)] = true
          })
          const matched = (res.data.slots || []).filter((slot) => !query.allow || query.allow[slot.dateKey]).map((slot) => {
            const key = this.slotKey(slot)
            const picked = fixed ? !!(prevPatterns[patternKey(slot)] && slot.status === 'open' && Number(slot.startAt) > Date.now()) : !!prevKeys[key]
            const row = presentSlot(slot, picked)
            row.rowKey = key
            return row
          })
          this._strategySlots = fixed ? matched.filter((slot) => slot.available) : null
          let daySlots = matched
          if (fixed) {
            const sampleKey = dates.find((key) => matched.some((slot) => slot.dateKey === key && slot.available)) || dates[0]
            daySlots = matched.filter((slot) => slot.dateKey === sampleKey)
          }
          const timeOptions = daySlots.filter((slot) => slot.available).map((slot) => ({
            label: slot.startLabel + '–' + slot.endLabel + ' · ' + slot.courseName,
            slot
          }))
          const selectedSlots = daySlots.filter((slot) => slot.selected)
          const availableSlotCount = daySlots.filter((slot) => slot.available).length
          this.setData(Object.assign({
            daySlots,
            slotGroups: groupSlots(daySlots),
            availableSlotCount,
            timeOptions,
            timeIndex: 0,
            slotsLoading: false
          }, this.selectionState(selectedSlots)))
          this.markSelectedDayMeta(availableSlotCount > 0)
        })
        : Promise.resolve().then(() => {
          if (generation !== this._refreshGeneration || owner !== this.studentOwner()) return
          this._strategySlots = null
          this.setData(Object.assign({
            daySlots: [],
            slotGroups: [],
            availableSlotCount: 0,
            timeOptions: [],
            timeIndex: 0,
            slotsLoading: false,
            batchCount: 0
          }, this.selectionState([])))
        })

      return Promise.all([slotTask, bookingApi
        .listBookings(app, { studentId: user.userId })
        .then((res) => {
          if (generation !== this._refreshGeneration || owner !== this.studentOwner()) return
          const myBookings = recentMyBookings((res.data || []).map(presentBookingRow), 5)
          this.setData({ myBookings })
        })])
    }).catch(err => {
      if (generation === this._refreshGeneration) this.setData({ slotsLoading: false, slotsError: err.message || '时段加载失败，请重试' })
    })
  },

  refreshCoach() {
    const generation = this._refreshGeneration = (this._refreshGeneration || 0) + 1
    const owner = this.studentOwner()
    this.setData({ slotsError: '', coachLoading: true })
    const app = getApp()
    const coachId =
      (app.globalData.session.user.coachProfile &&
        app.globalData.session.user.coachProfile.coachId) ||
      'coach_001'

    return Promise.all([
      bookingApi.listBookings(app, {
        coachId,
        status: ['pending']
      }),
      bookingApi.listPendingChanges(app, coachId),
      bookingApi.listBookings(app, { coachId, dateKey: this.data.selectedDate }),
      bookingApi.getSlots(app, {
        coachId,
        fromDate: this.data.selectedDate,
        toDate: this.data.selectedDate
      })
    ]).then(([pendingRes, changeRes, dayRes, slotsRes]) => {
      if (generation !== this._refreshGeneration || owner !== this.studentOwner()) return
      const pendingList = (pendingRes.data || []).map(presentBookingRow)
      const changeList = changeRes.data || []
      const now = Date.now()
      let upcomingMarked = false
      const coachDayBookings = (dayRes.data || [])
        .slice()
        .sort((a, b) => Number(a.startAt) - Number(b.startAt))
        .map((b) => {
          const row = presentBookingRow(b)
          const start = Number(b.startAt) || 0
          const end = Number(b.endAt) || start
          const isLive = b.status === 'in_progress' || (start <= now && end > now && (b.status === 'confirmed' || b.status === 'pending'))
          const isUpcoming =
            !upcomingMarked &&
            !isLive &&
            start > now &&
            (b.status === 'confirmed' || b.status === 'pending' || b.status === 'in_progress')
          if (isUpcoming) upcomingMarked = true
          return Object.assign(row, {
            isLive,
            isUpcoming,
            timelineMark: isLive ? '进行中' : isUpcoming ? '即将开始' : ''
          })
        })
      const openSlotsPreview = (slotsRes.data.slots || [])
        .filter((s) => s.status === 'open')
        .slice(0, 8)
      const openCount = (slotsRes.data.slots || []).filter((s) => s.status === 'open').length
      this.markSelectedDayMeta(openCount > 0)

      const weekAnchor = this.data.weekAnchor || mondayOf(this.data.selectedDate)
      this.setData({
        pendingList,
        changeList,
        pendingCount: pendingList.length + changeList.length,
        coachDayBookings,
        coachDayHeading: coachDayHeading(this.data.selectedDate, coachDayBookings),
        openSlotsPreview,
        weekAnchor,
        weekRangeLabel: weekRangeLabel(weekAnchor),
        coachLoading: false
      })
      return this.buildWeekSummary(coachId, generation)
    }).catch(err => {
      if (generation === this._refreshGeneration && owner === this.studentOwner()) this.setData({ coachLoading: false, slotsError: err.message || '排课加载失败，请重试' })
    })
  },

  buildWeekSummary(coachId, generation) {
    const app = getApp()
    const today = this.data.todayKey || time.todayKey()
    const selected = this.data.selectedDate || today
    const weekAnchor = this.data.weekAnchor || mondayOf(selected)
    const keys = time.listDateKeys(weekAnchor, 7)
    return Promise.all(
      keys.map((k) =>
        bookingApi.listBookings(app, { coachId, dateKey: k }).then((res) => {
          const rows = res.data || []
          const active = rows
            .filter((b) => {
              const s = b.status
              return s === 'pending' || s === 'confirmed' || s === 'in_progress'
            })
            .slice()
            .sort((a, b) => Number(a.startAt) - Number(b.startAt))
          const pending = active.filter((b) => b.status === 'pending').length
          const lab = time.formatDateLabel(k)
          return {
            dateKey: k,
            weekday: lab.weekday,
            weekdayShort: String(lab.weekday || '').replace(/^周/, ''),
            day: String(Number(lab.day)),
            count: active.length,
            pendingCount: pending,
            isToday: k === today,
            isSelected: k === selected,
            isEmpty: !active.length,
            lessons: active.map(presentWeekLesson)
          }
        })
      )
    ).then((weekSummary) => {
      if (generation === this._refreshGeneration) {
        this.setData({
          weekSummary,
          weekAnchor,
          weekRangeLabel: weekRangeLabel(weekAnchor)
        })
      }
    })
  },

  slotKey(slot) {
    return String(slot.startAt) + ':' + String(slot.courseTypeId)
  },
  onScheduleTools() { this.setData({ showScheduleTools: !this.data.showScheduleTools }) },
  onOpenSlotsToggle() { this.setData({ showOpenSlots: !this.data.showOpenSlots }) },

  selectionState(selectedSlots) {
    const list = (selectedSlots || []).slice().sort((a, b) => a.startAt - b.startAt)
    if (this.data.pickMode === 'fixed') {
      const expanded = this.expandFixedSelection(list)
      const seen = {}
      const times = []
      list.forEach((slot) => {
        const key = patternKey(slot)
        if (seen[key]) return
        seen[key] = true
        times.push(slot.startLabel + '–' + slot.endLabel + ' ' + slot.courseName)
      })
      const days = {}
      expanded.forEach((slot) => { if (slot.dateKey) days[slot.dateKey] = true })
      return {
        selectedSlots: list,
        selectedCount: list.length,
        selectedSummary: times.join('、'),
        batchCount: expanded.length,
        batchDayCount: Object.keys(days).length
      }
    }
    const summary = list.length
      ? list.map((s) => s.startLabel + ' ' + s.courseName).join('、')
      : ''
    return {
      selectedSlots: list,
      selectedCount: list.length,
      selectedSummary: summary,
      batchCount: 0,
      batchDayCount: 0
    }
  },

  expandFixedSelection(sampleSlots) {
    const patterns = {}
    ;(sampleSlots || []).forEach((slot) => { patterns[patternKey(slot)] = true })
    return (this._strategySlots || []).filter((slot) =>
      slot.available &&
      patterns[patternKey(slot)] &&
      Number(slot.startAt) > Date.now()
    )
  },

  applySlotSelection(selectedSlots) {
    const keys = {}
    ;(selectedSlots || []).forEach((slot) => { keys[this.slotKey(slot)] = true })
    const daySlots = (this.data.daySlots || []).map((slot) => {
      const row = presentSlot(slot, !!(slot.available && keys[this.slotKey(slot)]))
      row.rowKey = slot.rowKey || this.slotKey(slot)
      return row
    })
    this.setData(Object.assign({
      daySlots,
      slotGroups: groupSlots(daySlots),
      actionState: 'idle',
      bookingError: ''
    }, this.selectionState(daySlots.filter((slot) => slot.selected))))
  },

  onOpenStrategy() {
    if (this._bookingBusy || this.data.actionState === 'error') return
    if (this.data.pickMode === 'dates') {
      getApp().toast('已选择单独日期，请先清除后再选固定日期')
      return
    }
    this.setData({
      strategyOpen: true,
      draftScope: SCOPE_DAYS[this.data.fixedScope] ? this.data.fixedScope : 'week',
      draftKind: this.data.fixedKind || 'work',
      draftDays: draftDayList(this.data.fixedKind === 'custom' ? this.data.fixedWeekdays : [])
    })
  },

  onCloseStrategy() {
    this.setData({ strategyOpen: false })
  },

  onDraftScope(e) {
    this.setData({ draftScope: e.currentTarget.dataset.scope })
  },

  onDraftKind(e) {
    this.setData({ draftKind: e.currentTarget.dataset.kind })
  },

  onToggleDraftDay(e) {
    const value = Number(e.currentTarget.dataset.value)
    this.setData({
      draftDays: (this.data.draftDays || []).map((item) =>
        item.value === value ? Object.assign({}, item, { on: !item.on }) : item
      )
    })
  },

  onApplyStrategy() {
    const scope = this.data.draftScope
    const kind = this.data.draftKind
    const custom = (this.data.draftDays || []).filter((item) => item.on).map((item) => item.value)
    const days = weekdaysFor(kind, custom)
    if (!SCOPE_DAYS[scope] || !days.length) {
      getApp().toast(kind === 'custom' ? '请选择每周几' : '请选择固定日期')
      return
    }
    const today = this.data.todayKey || time.todayKey()
    const keys = datesForStrategy(today, scope, days)
    const kindText = kind === 'custom'
      ? '每周' + WEEK_OPTIONS.filter((item) => days.indexOf(item.value) >= 0).map((item) => item.label).join('、')
      : KIND_LABEL[kind]
    this.setData(Object.assign({
      strategyOpen: false,
      pickMode: 'fixed',
      fixedScope: scope,
      fixedKind: kind,
      fixedWeekdays: days,
      fixedSummary: SCOPE_LABEL[scope] + ' · ' + kindText,
      selectedDates: keys,
      selectedDate: keys[0] || today,
      selectedSlots: [],
      selectedCount: 0,
      selectedSummary: '',
      daySlots: [],
      slotGroups: [],
      batchCount: 0,
      actionState: 'idle',
      bookingError: ''
    }, buildCalendar(this.data.calendarMonth, today, 'fixed', keys)))
    this.refresh()
  },

  clearStudentDates() {
    const today = this.data.todayKey || time.todayKey()
    this.setData(Object.assign({
      pickMode: '',
      fixedSummary: '',
      fixedScope: '',
      fixedKind: '',
      fixedWeekdays: [],
      selectedDates: [],
      selectedDate: '',
      selectedDateLabel: '',
      selectedSlots: [],
      selectedCount: 0,
      selectedSummary: '',
      daySlots: [],
      slotGroups: [],
      timeOptions: [],
      availableSlotCount: 0,
      batchCount: 0,
      actionState: 'idle',
      bookingError: ''
    }, buildCalendar(this.data.calendarMonth, today, '', [])))
    this.refresh()
  },

  onClearFixed() {
    if (this._bookingBusy) return
    this.clearStudentDates()
  },

  onClearDates() {
    if (this._bookingBusy) return
    this.clearStudentDates()
  },

  onShiftMonth(e) {
    const delta = Number(e.currentTarget.dataset.delta)
    if (delta < 0 && !this.data.canPrevMonth) return
    if (delta > 0 && !this.data.canNextMonth) return
    const today = this.data.todayKey || time.todayKey()
    this.setData(buildCalendar(
      shiftMonth(this.data.calendarMonth, delta),
      today,
      this.data.pickMode,
      this.data.selectedDates || []
    ))
  },

  onOpenMonth() {
    const today = this.data.todayKey || time.todayKey()
    const choices = monthChoices(today)
    dialog.actionSheet({ itemList: choices.map((item) => item.label) }).then((res) => {
      if (!res || res.tapIndex < 0 || !choices[res.tapIndex]) return
      this.setData(buildCalendar(
        choices[res.tapIndex].key,
        today,
        this.data.pickMode,
        this.data.selectedDates || []
      ))
    })
  },

  onCalendarDay(e) {
    if (this._bookingBusy || this._bookingModal || this.data.actionState === 'error') return
    if (this.data.pickMode === 'fixed') {
      getApp().toast('已选择固定日期，请先清除后再选单独日期')
      return
    }
    const dateKey = e.currentTarget.dataset.key
    const cell = (this.data.calendarCells || []).find((item) => item.dateKey === dateKey)
    if (!cell || cell.empty || !cell.selectable) return
    if (this.data.pickMode === 'dates' && (this.data.selectedDates || [])[0] === dateKey) {
      this.clearStudentDates()
      return
    }
    const today = this.data.todayKey || time.todayKey()
    const lab = time.formatDateLabel(dateKey)
    this.setData(Object.assign({
      pickMode: 'dates',
      fixedSummary: '',
      fixedScope: '',
      fixedKind: '',
      fixedWeekdays: [],
      selectedDates: [dateKey],
      selectedDate: dateKey,
      selectedDateLabel: lab.month + '/' + Number(lab.day) + ' · ' + lab.weekday,
      selectedSlots: [],
      selectedCount: 0,
      selectedSummary: '',
      daySlots: [],
      slotGroups: [],
      timeOptions: [],
      actionState: 'idle',
      bookingError: ''
    }, buildCalendar(this.data.calendarMonth, today, 'dates', [dateKey])))
    this.refresh()
  },

  swallow() {},

  onPickDate(e) {
    if (this._bookingBusy || this._bookingModal || this.data.actionState === 'error') return
    const key = e.detail.value || e.currentTarget.dataset.key
    if (!key || !time.parseDateKey(key)) return
    const inStrip = this.data.dateList.some((item) => item.dateKey === key)
    const coach = this.data.role === 'coach' || getApp().globalData.role === 'coach'
    if (!inStrip && !coach) return
    const lab = time.formatDateLabel(key)
    const today = this.data.todayKey || time.todayKey()
    const weekAnchor = mondayOf(key)
    this.setData({
      selectedDate: key,
      selectedDateLabel: lab.month + '/' + Number(lab.day) + ' · ' + lab.weekday,
      selectedSlots: [],
      selectedCount: 0,
      selectedSummary: '',
      timeOptions: [],
      daySlots: [],
      availableSlotCount: 0,
      actionState: 'idle',
      bookingError: '',
      monthTitle: lab.year + ' 年 ' + lab.month + ' 月',
      weekAnchor,
      weekRangeLabel: weekRangeLabel(weekAnchor),
      dateList: this.enrichDates(this.data.dateList, key, today, this._dayMeta, this.coachDateOptions())
    })
    this.refresh()
  },

  onPickWeekDay(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    this.setData({ coachTab: 'day' })
    this.onPickDate({ currentTarget: { dataset: { key } }, detail: {} })
  },

  onShiftCoachWeek(e) {
    const dir = Number(e.currentTarget.dataset.dir) || 0
    if (!dir) return
    const today = this.data.todayKey || time.todayKey()
    const currentAnchor = this.data.weekAnchor || mondayOf(this.data.selectedDate || today)
    const weekAnchor = time.addDays(currentAnchor, dir * 7)
    const keys = time.listDateKeys(weekAnchor, 7)
    let selectedDate = this.data.selectedDate
    if (keys.indexOf(selectedDate) === -1) {
      selectedDate = keys.indexOf(today) !== -1 ? today : weekAnchor
    }
    const lab = time.formatDateLabel(selectedDate)
    this.setData({
      weekAnchor,
      weekRangeLabel: weekRangeLabel(weekAnchor),
      selectedDate,
      selectedDateLabel: lab.month + '/' + Number(lab.day) + ' · ' + lab.weekday,
      monthTitle: lab.year + ' 年 ' + lab.month + ' 月',
      dateList: this.enrichDates(
        this.data.dateList,
        selectedDate,
        today,
        this._dayMeta,
        this.coachDateOptions()
      )
    })
    this.refresh()
  },

  onTimePick(e) {
    if (this._bookingBusy || this._bookingModal || this.data.actionState === 'error') return
    const timeIndex = Number(e.detail.value)
    const item = this.data.timeOptions[timeIndex]
    if (!item || !item.slot) return
    this.setData({ timeIndex })
    this.toggleSlot(item.slot)
  },
  studentOwner() { const app = getApp(); return app.globalData.session.user.userId + ':' + app.globalData.role },
  onResetBooking() { if (!this._bookingBusy) { this._retryBookingList = null; this.setData({ actionState: 'idle', bookingError: '' }); this.refresh() } },

  toggleSlot(slot) {
    if (!slot || !slot.available) return
    const key = this.slotKey(slot)
    const current = this.data.selectedSlots || []
    const exists = current.some((item) => this.slotKey(item) === key)
    const next = exists
      ? current.filter((item) => this.slotKey(item) !== key)
      : current.concat([slot])
    this.applySlotSelection(next)
  },

  onSelectSlot(e) {
    if (this._bookingBusy || this._bookingModal || this.data.actionState === 'error') return
    const startAt = Number(e.currentTarget.dataset.start)
    const courseTypeId = e.currentTarget.dataset.course
    const slot = (this.data.daySlots || []).find(
      (item) => item.startAt === startAt && item.courseTypeId === courseTypeId
    )
    if (slot) this.toggleSlot(slot)
  },

  onBookSelected() {
    const picked = this.data.selectedSlots || []
    if (!picked.length || this.data.slotsLoading) return
    const slots = this.data.pickMode === 'fixed' ? this.expandFixedSelection(picked) : picked
    if (!slots.length) {
      getApp().toast('这些时段在策略日期里暂不可约')
      return
    }
    this.onRequestBookMulti(slots)
  },

  onCoachTab(e) {
    this.setData({ coachTab: e.currentTarget.dataset.tab })
  },

  goBind() {
    wx.navigateTo({ url: '/pages/bind/index' })
  },

  goRules() {
    wx.navigateTo({ url: '/pages/schedule-rules/index' })
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: '/pages/booking-detail/index?id=' + id })
  },

  /**
   * 交互：仅打开确认框，确认后才调用 createBooking（修复原型先写 booked）
   * 支持一次提交多个已选时段。
   */
  onRequestBookMulti(slots) {
    if (this._bookingBusy || this._bookingModal || this.data.slotsLoading) return
    if (this.data.actionState === 'error' && this._retryBookingList && this._retryBookingList.length) {
      return this.submitBookings(this._retryBookingList)
    }
    const pool = this.data.pickMode === 'fixed' ? (this._strategySlots || []) : (this.data.daySlots || [])
    const valid = (slots || []).filter((slot) =>
      pool.some(
        (row) =>
          row.startAt === slot.startAt &&
          row.courseTypeId === slot.courseTypeId &&
          row.available &&
          Number(row.startAt) > Date.now()
      )
    )
    if (!valid.length) return
    const dateKey = this.data.selectedDate
    const ordered = valid.slice().sort((a, b) => a.startAt - b.startAt)
    let title = valid.length > 1 ? '批量预约确认' : '预约确认'
    let content
    if (this.data.pickMode === 'fixed') {
      const times = []
      const seen = {}
      const days = []
      ordered.forEach((slot) => {
        const key = patternKey(slot)
        if (!seen[key]) {
          seen[key] = true
          times.push(slot.startLabel + '–' + slot.endLabel + '「' + slot.courseName + '」')
        }
        if (slot.dateKey && days.indexOf(slot.dateKey) < 0) days.push(slot.dateKey)
      })
      title = '批量预约确认'
      content =
        '按「' + (this.data.fixedSummary || '固定日期') + '」预约以下时段，共 ' +
        valid.length + ' 节、' + days.length + ' 天：\n' +
        times.join('\n') +
        '\n生效日期：' + days.join('、') +
        '\n提交后为待确认，教练接受前可撤回。取消弹层不会创建预约。'
    } else {
      const linesText = ordered
        .map((s) => s.startLabel + '「' + s.courseName + '」')
        .join('\n')
      content =
        '预约 ' +
        (ordered[0] && ordered[0].dateKey ? ordered[0].dateKey : dateKey) +
        ' 共 ' +
        valid.length +
        ' 个时段：\n' +
        linesText +
        '\n提交后为待确认，教练接受前可撤回。取消弹层不会创建预约。'
    }
    this._bookingModal = true
    dialog.confirm({
      title,
      content,
      confirmText: '提交预约'
    }).then((res) => {
      this._bookingModal = false
      if (!res.confirm) return
      this.submitBookings(valid)
    })
  },

  submitBookings(slots) {
    if (this._bookingBusy) return Promise.resolve()
    const list = (slots || []).slice().sort((a, b) => a.startAt - b.startAt)
    if (!list.length) return Promise.resolve()
    this._bookingBusy = true
    const app = getApp()
    const user = app.globalData.session.user
    const owner = this.studentOwner()
    this._retryBookingList = list
    this.setData({ submitting: true, actionState: 'submitting', bookingError: '' })

    const created = []
    const failed = []

    const runNext = (index) => {
      if (owner !== this.studentOwner()) return Promise.resolve()
      if (index >= list.length) return Promise.resolve()
      const slot = list[index]
      const idem =
        'book_' + user.userId + '_' + this.data.coachId + '_' + slot.startAt + '_' + slot.courseTypeId
      return bookingApi
        .createBooking(
          app,
          {
            coachId: this.data.coachId,
            studentId: user.userId,
            studentName: user.displayName,
            startAt: slot.startAt,
            courseTypeId: slot.courseTypeId,
            acceptedRulesVersion: SCHEDULE_CONFIG.rulesVersion
          },
          idem
        )
        .then((resp) => {
          created.push(resp.data)
          return runNext(index + 1)
        })
        .catch((err) => {
          failed.push({ slot, err })
          // Independent slots continue after a conflict so later selections are not lost.
          return runNext(index + 1)
        })
    }

    return runNext(0)
      .then(() => {
        if (owner !== this.studentOwner()) return
        this._bookingBusy = false
        this.setData({ submitting: false })
        if (!failed.length && created.length) {
          this._retryBookingList = null
          const actionState = interaction.bookingState(created[0])
          this.setData(Object.assign({ actionState }, this.selectionState([])))
          dialog.alert({
            title:
              created.length > 1
                ? '已提交 ' + created.length + ' 个预约'
                : actionState === 'confirmed'
                  ? '预约成功'
                  : '已提交，等待教练确认',
            content:
              '成功 ' +
              created.length +
              ' 个。状态以待确认为主，超时未确认将自动失效。'
          }).then(() => {
            if (created[0] && created[0].booking_id) {
              wx.navigateTo({
                url: '/pages/booking-detail/index?id=' + created[0].booking_id
              })
            }
          })
          this.refresh()
          return
        }
        if (created.length && failed.length) {
          const remain = failed.map((row) => row.slot)
          this._retryBookingList = remain
          const bookingError =
            '已成功 ' + created.length + ' 个，失败 ' + failed.length + ' 个。可重试剩余时段。'
          this.setData(
            Object.assign(
              { actionState: 'error', bookingError },
              this.selectionState(remain)
            )
          )
          dialog.alert({
            title: '部分预约失败',
            content: bookingError
          }).then(() => this.refresh())
          return
        }
        const err = failed[0] && failed[0].err
        const msg = (err && err.message) || '预约失败'
        if (err && ['SLOT_CONFLICT', 'BOOKING_WINDOW_CLOSED'].includes(err.code)) {
          this._retryBookingList = null
          this.setData(
            Object.assign(
              {
                actionState: 'idle',
                bookingError: msg + '。请重新选择并确认时段。'
              },
              this.selectionState([])
            )
          )
          dialog.alert({
            title: '时段冲突',
            content: msg + '，已刷新可约时段。'
          }).then(() => this.refresh())
          return
        }
        this.setData({
          actionState: 'error',
          bookingError: msg + '。可重试；网络中断时将沿用同一请求编号。'
        })
        app.toast(msg)
      })
      .catch(() => {
        this._bookingBusy = false
        this.setData({ submitting: false, actionState: 'error' })
      })
  },

  onAccept(e) {
    this.decide(e, 'accept')
  },

  onReject(e) {
    const id = e.currentTarget.dataset.id
    const rev = Number(e.currentTarget.dataset.rev)
    dialog.confirm({
      title: '拒绝预约',
      content: '确认拒绝？拒绝后时段释放。点取消不会改动预约。',
      confirmText: '确认拒绝',
      danger: true
    }).then((res) => {
      if (!res.confirm) return
      this.decide({ currentTarget: { dataset: { id, rev } } }, 'reject', '教练拒绝')
    })
  },

  decide(e, action, reason) {
    const app = getApp()
    const id = e.currentTarget.dataset.id
    const revision = Number(e.currentTarget.dataset.rev)
    const coachId =
      (app.globalData.session.user.coachProfile &&
        app.globalData.session.user.coachProfile.coachId) ||
      'coach_001'
    bookingApi
      .decideBooking(app, id, {
        action,
        reason: reason || '',
        revision,
        coachId
      })
      .then(() => {
        app.toast(action === 'accept' ? '已确认' : '已拒绝')
        this.refresh()
      })
      .catch((err) => app.toast((err && err.message) || '操作失败'))
  },

  onAcceptChange(e) {
    const app = getApp()
    const coachId =
      (app.globalData.session.user.coachProfile &&
        app.globalData.session.user.coachProfile.coachId) ||
      'coach_001'
    bookingApi
      .decideChange(app, e.currentTarget.dataset.id, { action: 'accept', coachId })
      .then(() => {
        app.toast('改期已生效')
        this.refresh()
      })
      .catch((err) => app.toast((err && err.message) || '失败'))
  },

  onRejectChange(e) {
    const app = getApp()
    const coachId =
      (app.globalData.session.user.coachProfile &&
        app.globalData.session.user.coachProfile.coachId) ||
      'coach_001'
    bookingApi
      .decideChange(app, e.currentTarget.dataset.id, { action: 'reject', coachId })
      .then(() => {
        app.toast('已拒绝改期，原课保留')
        this.refresh()
      })
      .catch((err) => app.toast((err && err.message) || '失败'))
  }
})
