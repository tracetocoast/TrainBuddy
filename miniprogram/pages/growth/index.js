const { syncRoleBar } = require('../../utils/role')
const { requireLogin } = require('../../utils/guard')
const growthApi = require('../../services/growthApi')
const diaryApi = require('../../services/diaryApi')
const trainingApi = require('../../services/trainingApi')
const bodyApi = require('../../services/bodyMeasurementApi')
const insights = require('../../utils/bodyInsights')
const time = require('../../utils/time')
const diaryRange = require('../../utils/diaryRange')
const { visible, trainingAreas, displayTrainingTitle } = require('../../utils/trainingReport')

Page({
  data: {
    role: 'student',
    monthLabel: '',
    calendarMonth: '',
    calendarMinMonth: '',
    calendarMaxMonth: '',
    canPrevMonth: true,
    canNextMonth: false,
    calendarCells: [],
    selectedDate: '',
    dayDetail: null,
    historyTab: 'training',
    dayLoading: false,
    dayError: '',
    bodyError: '',
    summary: null,
    rhythm: 'week',
    weekBars: [],
    monthBars: [],
    monthChartWidth: 0,
    monthStats: { sessionCount: 0, volumeKg: 0, emptySessions: true, emptyVolume: true },
    heatWeeks: [],
    heatMonths: [],
    heatWidth: 0,
    heatRange: '',
    heatTotal: 0,
    heatWeekdays: ['一', '二', '三', '四', '五', '六', '日'],
    heatTip: '',
    heatSelected: '',
    heatTodayIndex: -1,
    heatTodayCount: 0,
    heatScrollLeft: 0,
    weekGoal: {
      rate: null,
      sessions: 0,
      days: 0,
      streak: 0,
      ringDeg: 0,
      hasRate: false,
      empty: true
    },
    highlights: [],
    records: [],
    loading: false,
    error: '',
    chartReady: false,
    legend: [
      { key: 'workout', label: '训练', cls: 'dot-workout' },
      { key: 'rest', label: '休息（主动标记）', cls: 'dot-rest' },
      { key: 'meal', label: '饮食', cls: 'dot-meal' },
      { key: 'body', label: '日记状态', cls: 'dot-body' },
      { key: 'measure', label: '身体测量', cls: 'dot-measure' },
      { key: 'incomplete', label: '未完成', cls: 'dot-incomplete' }
    ]
  },

  onShow() {
    if (!requireLogin(this)) return
    syncRoleBar(this)
    const today = time.todayKey()
    const calendarMonth = diaryRange.clampViewMonth(this.data.calendarMonth || today.slice(0, 7), today)
    this.setData({
      calendarMonth,
      calendarMinMonth: diaryRange.viewStart(today).slice(0, 7),
      calendarMaxMonth: today.slice(0, 7),
      canPrevMonth: calendarMonth > diaryRange.viewStart(today).slice(0, 7),
      canNextMonth: calendarMonth < today.slice(0, 7),
      selectedDate: diaryRange.clampViewDate(this.data.selectedDate || today, today),
      chartReady: false
    })
    this.reload()
  },

  calendarRange() {
    const today = time.todayKey()
    const month = diaryRange.clampViewMonth(this.data.calendarMonth || today.slice(0, 7), today)
    return growthApi.monthRange(month + '-01')
  },

  clampSelected(range, today) {
    const selected = this.data.selectedDate
    const min = diaryRange.viewStart(today)
    const inMonth = (date) => date && date >= range.from && date <= range.to && date >= min && date <= today
    if (inMonth(selected)) return selected
    if (inMonth(today)) return today
    if (range.to < min) return min
    if (range.from > today) return today
    return range.from < min ? min : range.from
  },

  onRhythm(e) {
    const rhythm = e.currentTarget.dataset.rhythm
    if (!['week', 'month', 'year'].includes(rhythm) || rhythm === this.data.rhythm) return
    const patch = { rhythm: rhythm }
    if (rhythm === 'year') Object.assign(patch, this.heatTodayPatch())
    else Object.assign(patch, { heatTip: '', heatSelected: '' })
    this.setData(patch, () => {
      if (rhythm === 'year') this.scrollHeatToToday()
    })
  },

  heatTodayPatch() {
    const today = time.todayKey()
    const p = time.parseDateKey(today)
    const count = Number(this.data.heatTodayCount) || 0
    return {
      heatSelected: today,
      heatTip: p ? p.m + '月' + p.day + '日 · ' + (count ? count + ' 次训练' : '当天没有训练') : ''
    }
  },

  scrollHeatToToday() {
    const index = this.data.heatTodayIndex
    if (typeof index !== 'number' || index < 0 || !wx.createSelectorQuery) return
    const run = () => {
      wx.createSelectorQuery().select('.heat-scroll').boundingClientRect((rect) => {
        if (!rect || !rect.width) return
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const pxPerRpx = ((info && info.windowWidth) || 375) / 750
        const left = Math.max(0, Math.round(index * 34 * pxPerRpx - rect.width / 2 + 13 * pxPerRpx))
        this.setData({ heatScrollLeft: left === this.data.heatScrollLeft ? left + 1 : left })
      }).exec()
    }
    if (wx.nextTick) wx.nextTick(run)
    else run()
  },

  onHeatCell(e) {
    const date = e.currentTarget.dataset.date
    if (!date) return
    const count = Number(e.currentTarget.dataset.count) || 0
    const p = time.parseDateKey(date)
    this.setData({
      heatSelected: date,
      heatTip: p.m + '月' + p.day + '日 · ' + (count ? count + ' 次训练' : '当天没有训练')
    })
  },

  onMoveMonth(e) {
    const today = time.todayKey()
    const current = diaryRange.clampViewMonth(this.data.calendarMonth || today.slice(0, 7), today)
    const month = diaryRange.clampViewMonth(insights.moveMonth(current, Number(e.currentTarget.dataset.step)), today)
    if (month === current) return
    this.setData({
      calendarMonth: month,
      canPrevMonth: month > diaryRange.viewStart(today).slice(0, 7),
      canNextMonth: month < today.slice(0, 7)
    })
    this.reload()
  },

  goBodyData() {
    wx.navigateTo({ url: '/pages/body-data/index' })
  },

  goTool(e) {
    const tool = e.currentTarget.dataset.tool
    if (!['food', 'posture', 'goal'].includes(tool)) return
    wx.navigateTo({ url: '/pages/ai/index?tool=' + tool })
  },

  goRecord() {
    const app = getApp()
    if (app.globalData.role === 'coach' && !app.globalData.activeSubjectId) {
      app.toast('请先从学员页选择学员')
      wx.redirectTo({ url: '/pages/students/index' })
      return
    }
    wx.navigateTo({ url: '/pages/record/index' })
  },

  studentId() {
    return getApp().globalData.session?.user?.userId || ''
  },

  reload() {
    this.setData({ loading: true, error: '', dayDetail: null, dayError: '' })
    this._dayGeneration = (this._dayGeneration || 0) + 1
    const app = getApp()
    const studentId = this.studentId()
    const today = time.todayKey()
    const calendarMonth = diaryRange.clampViewMonth(this.data.calendarMonth || today.slice(0, 7), today)
    const range = this.calendarRange()
    const generation = this._monthGeneration = (this._monthGeneration || 0) + 1
    const isCurrent = () => this.studentId() === studentId && this.data.calendarMonth === calendarMonth && this._monthGeneration === generation

    return Promise.all([
      growthApi.getSummary(app, studentId),
      diaryApi.getCalendarMarkers(app, studentId, range.from, range.to),
      trainingApi.listSessions(app, {
        studentId,
        status: ['completed']
      }),
      bodyApi.list().catch(() => ({ data: [], failed: true }))
    ])
      .then(([sumRes, markRes, sessRes, bodyRes]) => {
        if (!isCurrent()) return
        const markerMap = {}
        ;(markRes.data || []).forEach((m) => {
          markerMap[m.date] = { ...m, hasWorkout: false }
        })
        const measureDates = {}
        ;(bodyRes.data || []).forEach((row) => {
          if (row.date && row.values && Object.keys(row.values).length) measureDates[row.date] = true
        })
        const seen = new Set()
        const sessions = (sessRes.data || []).filter(row => {
          if (!visible(row, studentId) || !row.session_id || seen.has(row.session_id)) return false
          seen.add(row.session_id)
          return true
        }).sort((a, b) => String(b.business_date).localeCompare(String(a.business_date)) || (b.ended_at || 0) - (a.ended_at || 0))
        const byDate = Object.create(null)
        for (const row of sessions) {
          const areas = trainingAreas(row)
          const doneSets = (row.exercises || []).reduce((sum, ex) => sum + (ex.sets || []).filter(set => set.state === 'done').length, 0)
          const dateRows = byDate[row.business_date] ||= []
          dateRows.push({ id: row.session_id, title: displayTrainingTitle(row, areas), areas: areas.join(' · '),
            exerciseCount: (row.exercises || []).length, doneSets })
        }
        for (const [date, rows] of Object.entries(byDate)) {
          markerMap[date] = { ...markerMap[date], hasWorkout: true,
            trainingLabel: rows.length > 1 ? rows.length + '次' : rows[0].areas.split(' · ')[0] || '训练' }
        }
        this._history = { studentId, byDate, measures: bodyRes.data || [] }
        const summary = sumRes.data
        const weekBars = insights.presentWeekBars(summary && summary.bars)
        const monthView = insights.presentMonthBars(sessions, today)
        const yearView = insights.presentYearHeat(sessions, today)
        const rate = summary && summary.planCompletionRate != null ? summary.planCompletionRate : null
        const weekGoal = {
          rate,
          sessions: summary ? summary.sessionCount || 0 : 0,
          days: summary ? summary.trainingDays || 0 : 0,
          streak: summary ? summary.diaryStreak || 0 : 0,
          hasRate: rate != null,
          ringDeg: rate != null ? Math.min(100, Math.max(0, rate)) * 3.6 : 0,
          empty: !summary || (!!summary.empty && summary.empty.sessionCount && summary.empty.planCompletionRate)
        }
        const selectedDate = this.clampSelected(range, today)
        const cells = this.buildCalendar(range.from, range.to, markerMap, measureDates, today, selectedDate)
        const p = time.parseDateKey(calendarMonth + '-01')
        const todayParts = time.parseDateKey(today)
        const yearTip = todayParts.m + '月' + todayParts.day + '日 · ' + (yearView.todayCount ? yearView.todayCount + ' 次训练' : '当天没有训练')
        const keepYear = this.data.rhythm === 'year'
        this.setData({
          summary,
          bodyError: bodyRes.failed ? '身体数据读取失败' : '',
          weekBars,
          monthBars: monthView.bars,
          monthChartWidth: monthView.bars.length * 48,
          monthStats: {
            sessionCount: monthView.sessionCount,
            volumeKg: monthView.volumeKg,
            emptySessions: monthView.emptySessions,
            emptyVolume: monthView.emptyVolume
          },
          heatWeeks: yearView.weeks,
          heatMonths: yearView.months,
          heatWidth: yearView.width,
          heatRange: yearView.rangeLabel,
          heatTotal: yearView.total,
          heatTodayIndex: yearView.todayIndex,
          heatTodayCount: yearView.todayCount,
          heatTip: keepYear ? yearTip : '',
          heatSelected: keepYear ? today : '',
          weekGoal,
          calendarMonth,
          calendarMinMonth: diaryRange.viewStart(today).slice(0, 7),
          calendarMaxMonth: today.slice(0, 7),
          canPrevMonth: calendarMonth > diaryRange.viewStart(today).slice(0, 7),
          canNextMonth: calendarMonth < today.slice(0, 7),
          selectedDate,
          monthLabel: p.y + '年' + p.m + '月',
          calendarCells: cells,
          highlights: insights.recentLoadHighlights(sessions),
          records: sessions.slice(0, 5).map((s) => ({
            id: s.session_id || s.id,
            text:
              s.business_date +
              ' · ' +
              displayTrainingTitle(s) +
              ' · ' +
              s.done_sets +
              '/' +
              s.total_sets +
              ' 组'
          })),
          chartReady: true
        }, () => {
          if (keepYear) this.scrollHeatToToday()
        })
        return this.loadDayDetail(selectedDate)
      })
      .catch((err) => { if (isCurrent()) this.setData({ error: err.message || '训练统计加载失败，请重试' }) })
      .then(() => { if (isCurrent()) this.setData({ loading: false }) })
  },

  buildCalendar(from, to, markerMap, measureDates, today, selectedDate) {
    const firstMs = time.shanghaiLocalToMs(from, '12:00')
    const startWd = time.toShanghaiParts(firstMs).weekday
    const pad = startWd === 0 ? 6 : startWd - 1
    const cells = []
    for (let i = 0; i < pad; i++) {
      cells.push({ empty: true, key: 'pad_' + i })
    }
    let cursor = from
    while (cursor <= to) {
      const m = markerMap[cursor] || {}
      const dots = []
      // 仅展示服务端真实标记；无记录日期不加休息点
      if (m.hasWorkout) dots.push('workout')
      if (m.restDay) dots.push('rest')
      if (m.hasMeal) dots.push('meal')
      if (m.hasBodyState) dots.push('body')
      if (measureDates[cursor]) dots.push('measure')
      if (m.planIncomplete) dots.push('incomplete')
      const d = time.parseDateKey(cursor)
      const outOfRange = cursor < diaryRange.viewStart(today)
      cells.push({
        empty: false,
        key: cursor,
        date: cursor,
        day: d.day,
        trainingLabel: outOfRange ? '' : (m.trainingLabel || ''),
        isToday: cursor === today,
        isSelected: cursor === selectedDate,
        outOfRange,
        dots: outOfRange ? [] : dots,
        hasAny: !outOfRange && dots.length > 0
      })
      cursor = time.addDays(cursor, 1)
    }
    return cells
  },

  onPickDay(e) {
    const date = e.currentTarget.dataset.date
    if (!date || date.slice(0, 7) !== this.data.calendarMonth || this.data.loading) return
    if (!diaryRange.withinViewWindow(date) && date <= time.todayKey()) return
    const cells = this.data.calendarCells.map((c) =>
      Object.assign({}, c, { isSelected: !c.empty && c.date === date })
    )
    this.setData({ selectedDate: date, calendarCells: cells })
    this.loadDayDetail(date)
  },

  onHistoryTab(e) {
    this.setData({ historyTab: e.currentTarget.dataset.tab })
    if (this.data.historyTab === 'meal' && this.data.selectedDate && !this.data.loading) this.loadDayDetail(this.data.selectedDate)
  },

  loadDayDetail(date) {
    const app = getApp()
    const studentId = this.studentId()
    const generation = this._dayGeneration = (this._dayGeneration || 0) + 1
    const current = () => this._dayGeneration === generation && this.studentId() === studentId && this.data.selectedDate === date
    const history = this._history?.studentId === studentId ? this._history : null
    const measures = (history?.measures || []).filter(row => row.date === date).map(row => ({
      id: row.id || row.date + '_' + (row.time || ''),
      time: row.time || row.timeLabel || '时间未记录',
      text: bodyApi.METRICS.filter(metric => row.values?.[metric.key] != null)
        .map(metric => metric.label + ' ' + row.values[metric.key] + metric.unit).join(' · ')
    }))
    this.setData({ dayError: '', dayLoading: this.data.historyTab === 'meal',
      dayDetail: { date, sessions: history?.byDate[date] || [], measures, meals: [] } })
    if (this.data.historyTab !== 'meal') return Promise.resolve()
    return diaryApi.getDailyView(app, studentId, date).then(({ data }) => {
      if (!current()) return
      const labels = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' }
      const meals = (data.meals || []).map(meal => {
        const macros = meal.macrosG || meal.macros_g || {}
        const nutrition = [['carbs', '碳水'], ['protein', '蛋白质'], ['fat', '脂肪']]
          .filter(([key]) => Number.isFinite(macros[key]))
          .map(([key, label]) => label + ' ' + macros[key] + 'g').join(' · ')
        return { id: meal.id, title: labels[meal.mealType] || '饮食', food: meal.foodText || '食物未记录', portion: meal.portionText || '', nutrition }
      })
      this.setData({ 'dayDetail.meals': meals, dayLoading: false })
    }).catch(err => {
      if (current()) this.setData({ dayError: err.message || '饮食读取失败', dayLoading: false })
    })
  },

  onRetryDay() { return this.loadDayDetail(this.data.selectedDate) },
  goHistoryReport(e) { wx.navigateTo({ url: '/pages/training-report/index?id=' + encodeURIComponent(e.currentTarget.dataset.id) }) },
  goDiary() {
    const date = diaryRange.clampViewDate(this.data.selectedDate || time.todayKey())
    wx.navigateTo({ url: '/pages/diary/index?date=' + encodeURIComponent(date) })
  },

  goPoints() {
    wx.navigateTo({ url: '/pages/points/index' })
  },

  goExercises() {
    wx.navigateTo({ url: '/pages/exercises/index' })
  },

  goWorkout() {
    wx.redirectTo({ url: '/pages/workout/index' })
  }
})
