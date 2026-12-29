const { syncRoleBar, goProfile } = require('../../utils/role')
const { requireLogin } = require('../../utils/guard')
const { canActivateRole } = require('../../utils/permission')
const bindingApi = require('../../services/bindingApi')
const bookingApi = require('../../services/bookingApi')
const growthApi = require('../../services/growthApi')
const trainingApi = require('../../services/trainingApi')
const time = require('../../utils/time')
const { trainingOverview, upcoming } = require('../../utils/homePresenter')
const { pickDailyQuote } = require('../../utils/quotes')
const { reducedMotion } = require('../../utils/interaction')
const dialog = require('../../utils/dialog')

const COMPANIONS = [
  { type: 'shrimp', name: '增肌虾', goal: '力量与增肌', emoji: '🦐' },
  { type: 'bear', name: '减脂熊', goal: '减脂与习惯', emoji: '🐻' },
  { type: 'donkey', name: '站直驴', goal: '体态与动作', emoji: '🫏' },
  { type: 'snail', name: '耐力蜗', goal: '耐力与坚持', emoji: '🐌' },
  { type: 'general', name: '健身搭子', goal: '综合训练', emoji: '🏋️' }
]

Page({
  onToggleHomeTools() { this.setData({ showHomeTools: !this.data.showHomeTools }) },
  data: {
    role: 'student',
    canSwitchCoach: false,
    streak: 0,
    weekCount: 0,
    planRateText: '暂无',
    nextBooking: null,
    pendingCoachCount: 0,
    sessions: [],
    hasBinding: false,
    coachName: '教练',
    boundCount: 0,
    avatarChar: '我',
    hasStats: false, loading: false, syncError: '', trainingError: '', bookingError: '',
    trainingTitle: '正在读取训练计划', trainingSubtitle: '', trainingAction: '查看训练',
    exerciseCount: 0, totalSets: 0, doneSets: 0, progressPercent: 0,
    activeSession: null, todayPlan: null, todayPlanDone: false, planCount: 0, recentSessions: [],
    todayCourses: [], todayCourseCount: 0, todayDoneCourseCount: 0, trainingDays: 0, volumeText: '—', todayLabel: '',
    followupCount: 0, inactiveCount: 0, newStudentCount: 0, studentCards: [], studentOverviewError: '',
    greetName: '你好', planRate: null, recentSummary: null, dailyQuote: null,
    companion: COMPANIONS[4], companionStatus: '今天也来一起动一动吧，训练记录会帮我们看见每一步进步。',
    reduced: false
  },

  onShow() {
    this.setData({ reduced: reducedMotion() })
    if (!requireLogin(this)) return
    this.refreshPage()
  },
  onUnload() { this._generation = (this._generation || 0) + 1 },

  refreshPage() {
    const app = getApp()
    const generation = this._generation = (this._generation || 0) + 1
    syncRoleBar(this)
    const user = app.globalData.session.user
    const companion = readCompanion(user.userId)
    const owner = user.userId + ':' + app.globalData.role
    const current = () => generation === this._generation && app.globalData.session && owner === app.globalData.session.user.userId + ':' + app.globalData.role
    const today = time.todayKey(), label = time.formatDateLabel(today)
    this._studentSessionRows = null
    this._todayCompletedBookings = []
    this.setData({
      canSwitchCoach: canActivateRole(app, 'coach'),
      avatarChar: (user.displayName || '我').slice(0, 1),
      greetName: user.displayName || '你好',
      companion,
      loading: true, syncError: '', trainingError: '', bookingError: '',
      todayLabel: label.month + '月' + Number(label.day) + '日 · ' + label.weekday,
      hasStats: false, weekBar: 0, dayBar: 0, sessions: [], todayCourses: [], todayCourseCount: 0, todayDoneCourseCount: 0, pendingCoachCount: 0,
      followupCount: 0, inactiveCount: 0, newStudentCount: 0, studentCards: [], studentOverviewError: '',
      boundCount: 0, nextBooking: null, recentSessions: [], recentSummary: null, activeSession: null,
      todayPlan: null, todayPlanDone: false, trainingTitle: '正在读取训练计划', trainingSubtitle: '', trainingAction: '查看训练',
      exerciseCount: 0, totalSets: 0, doneSets: 0, progressPercent: 0, planCount: 0, planRateText: '—', planRate: null,
      dailyQuote: app.globalData.role === 'student' ? pickDailyQuote(today) : null
    })

    const profile = bindingApi.refreshMe(app)
      .then((me) => {
        if (!current()) return null
        if (me && me.grantedRoles) {
          app.globalData.session.grantedRoles = me.grantedRoles
          app.globalData.grantedRoles = me.grantedRoles
          syncRoleBar(this)
        }
        const primary = bindingApi.getActivePrimaryCoach(app, user.userId)
        this.setData({ hasBinding: !!primary, coachName: primary ? primary.coachName : '教练' })
        return primary
      })
      .catch(err => { if (current()) this.setData({ syncError: err.message || '关系同步失败，请重试' }) })

    let tasks
    if (app.globalData.role === 'student') {
      tasks = [profile,
        growthApi.getSummary(app, user.userId).then((res) => {
          if (!current()) return
          const s = res.data
          this.setData({
            streak: s.diaryStreak || 0,
            weekCount: s.sessionCount,
            weekBar: Math.min(100, Math.round(((s.sessionCount || 0) / 7) * 100)),
            dayBar: Math.min(100, Math.round(((s.trainingDays || 0) / 7) * 100)),
            hasStats: true, trainingDays: s.trainingDays || 0,
            volumeText: s.empty && s.empty.volume ? '—' : String(s.volumeKg),
            planRate: s.planCompletionRate != null ? s.planCompletionRate : null,
            planRateText:
              s.planCompletionRate != null ? s.planCompletionRate + '%' : '暂无'
          })
        }),
        profile.then(primary => {
          if (!primary || !current()) return
          return bookingApi
            .listBookings(app, {
              studentId: user.userId,
              status: ['pending', 'confirmed']
            })
            .then((res) => {
              if (!current()) return
              const next = upcoming(res.data, Date.now())
              this.setData({ nextBooking: next ? presentBooking(next) : null })
            })
            .catch(err => { if (current()) this.setData({ bookingError: err.message || '预约加载失败' }) })
        }),
        Promise.all([
          trainingApi.listPlansForStudent(app, user.userId),
          trainingApi.listSessions(app, { studentId: user.userId, status: ['draft', 'in_progress', 'completed'] })
        ]).then(([plans, sessions]) => {
          if (!current()) return
          const rows = sessions.data || []
          const active = rows.find(row => row.source_type === 'from_plan' && ['draft', 'in_progress'].includes(row.status)) || rows.find(row => ['draft', 'in_progress'].includes(row.status))
          const recentSessions = rows.filter(row => row.status === 'completed').sort((a, b) => String(b.business_date).localeCompare(String(a.business_date))).slice(0, 3)
          const latest = recentSessions[0]
          this.setData(Object.assign(trainingOverview(active, plans.data, today, rows), {
            recentSessions,
            recentSummary: latest
              ? {
                  title: latest.title || '最近训练',
                  date: latest.business_date || '',
                  sets: latest.done_sets || 0
                }
              : null
          }))
        }).catch(err => { if (current()) this.setData({ trainingError: err.message || '训练计划加载失败' }) })
      ]
    } else {
      const coachId = user.coachProfile && user.coachProfile.coachId
      tasks = [profile,
        bindingApi.listBoundStudentsForCoachAsync(app).then((bound) => {
          if (!current()) return
          const students = bound || []
          this.setData({ sessions: students.map(student => Object.assign({}, student, { initial: (student.name || '?').slice(0, 1) })), boundCount: students.length })
          return this.loadStudentOverview(app, students, today, current)
        }),
        coachId ? Promise.all([
          bookingApi.listBookings(app, { coachId, status: ['pending'] }),
          bookingApi.listBookings(app, { coachId, dateKey: today })
        ]).then(([pending, day]) => {
          if (!current()) return
          const todayCourses = (day.data || [])
            .filter(row => ['pending', 'confirmed', 'in_progress', 'completed'].includes(row.status))
            .sort((a, b) => a.startAt - b.startAt)
            .map(presentBooking)
          this._todayCompletedBookings = (day.data || []).filter((row) => row.status === 'completed')
          this.applyStudentOverview(today, current)
          this.setData({
            pendingCoachCount: (pending.data || []).length,
            todayCourses,
            todayCourseCount: todayCourses.length,
            todayDoneCourseCount: todayCourses.filter((row) => row.status === 'completed').length
          })
        }).catch(err => { if (current()) this.setData({ bookingError: err.message || '课程加载失败' }) }) : Promise.reject(Error('教练档案尚未配置，请前往个人中心核对'))
      ]
    }
    return Promise.all(tasks.map(task => Promise.resolve(task).catch(err => { if (current()) this.setData({ syncError: err.message || '部分内容加载失败，请重试' }) })))
      .then(() => {
        if (!current()) return
        this.updateCompanionStatus()
        this.setData({ loading: false })
      })
  },

  loadStudentOverview(app, students, today, current) {
    const list = students || []
    if (!list.length) {
      if (current()) this.setData({ followupCount: 0, inactiveCount: 0, newStudentCount: 0, studentCards: [], studentOverviewError: '' })
      return Promise.resolve()
    }
    return Promise.all(list.map((student) => trainingApi.listSessions(app, {
      studentId: student.studentId,
      status: ['draft', 'in_progress', 'completed']
    }).then((res) => ({ student, sessions: res.data || [] })).catch(() => ({ student, failed: true })))).then((rows) => {
      if (!current()) return
      this._studentSessionRows = rows
      this._studentOverviewToday = today
      this.applyStudentOverview(today, current)
    })
  },

  applyStudentOverview(today, current) {
    if (current && !current()) return
    const rows = this._studentSessionRows
    if (!rows) return
    const ready = rows.filter((row) => !row.failed).map((row) => summarizeStudent(row.student, row.sessions, today || this._studentOverviewToday, this._todayCompletedBookings || []))
    this.setData({
      followupCount: ready.filter((row) => row.pendingReview).length,
      inactiveCount: ready.filter((row) => row.inactive).length,
      newStudentCount: ready.filter((row) => row.newThisMonth).length,
      studentCards: ready.slice().sort(compareStudents).slice(0, 3),
      studentOverviewError: rows.some((row) => row.failed) ? '学员训练统计加载失败，请重试' : ''
    })
  },

  updateCompanionStatus() {
    let status = '今天也来一起动一动吧，训练记录会帮我们看见每一步进步。'
    if (this.data.activeSession) status = '训练正在进行中，准备好后继续完成今天的计划。'
    else if (this.data.todayPlanDone) status = '今天的计划已经完成，记得给自己一点肯定。'
    else if (this.data.todayPlan) status = '今天有训练安排，打开计划看看从哪组开始。'
    else if (this.data.weekCount > 0) status = '本周已完成 ' + this.data.weekCount + ' 次训练，保持自己的节奏。'
    this.setData({ companionStatus: status })
  },

  goProfile,
  goPlans() { wx.navigateTo({ url: '/pages/plans/index' }) },
  goCompanionChat() { wx.navigateTo({ url: '/pages/ai/index' }) },
  goPoints() { wx.navigateTo({ url: '/pages/points/index' }) },
  chooseCompanion() {
    const labels = COMPANIONS.map(item => item.name)
    dialog.actionSheet({ itemList: labels }).then((result) => {
      const next = COMPANIONS[result.tapIndex]
      const session = getApp().globalData.session
      if (!next || !session || !session.user) return
      try { wx.setStorageSync(companionStorageKey(session.user.userId), next.type) } catch (err) {}
      this.setData({ companion: next })
      getApp().toast('已切换为' + next.name)
    })
  },
  goCoach() { wx.redirectTo({ url: '/pages/coach/index' }) },
  goStudents() { wx.redirectTo({ url: '/pages/students/index' }) },
  goCourse(e) { const id = e.currentTarget.dataset.id; if (id) wx.navigateTo({ url: '/pages/booking-detail/index?id=' + id }) },

  goBind() {
    wx.navigateTo({ url: '/pages/bind/index' })
  },

  onMsg() {
    getApp().toast('暂时没有新消息')
  },

  goWorkout() {
    wx.redirectTo({ url: '/pages/workout/index' })
  },

  onTrainingCta() {
    if (this.data.trainingError) return this.refreshPage()
    if (this.data.todayPlanDone && !this.data.activeSession) return this.goGrowth()
    return this.goWorkout()
  },

  goGrowth() {
    wx.redirectTo({ url: '/pages/growth/index' })
  },

  goDiary() {
    wx.navigateTo({ url: '/pages/diary/index' })
  },

  goExercises() {
    wx.navigateTo({ url: '/pages/exercises/index' })
  },

  goStudent(e) {
    const studentId = e.currentTarget.dataset.id
    if (!studentId) return
    const app = getApp()
    app.globalData.activeSubjectId = studentId
    app.globalData.student = e.currentTarget.dataset.student || ''
    this.goStudents()
  },

  goBooking() {
    wx.redirectTo({ url: '/pages/booking/index' })
  },
  goBookingEntry() {
    if (this.data.hasBinding) return this.goBooking()
    return this.goBind()
  },
  goPendingBooking() { wx.redirectTo({ url:'/pages/booking/index?tab=pending' }) },

  goNextBooking() {
    const b = this.data.nextBooking
    if (!b) {
      this.goBooking()
      return
    }
    wx.navigateTo({ url: '/pages/booking-detail/index?id=' + b.booking_id })
  },

  goRecord() {
    wx.navigateTo({ url: '/pages/record/index?pick=1' })
  },

  goPosture() { wx.navigateTo({ url: '/pages/ai/index?tool=posture' }) },
  goInvite() { wx.navigateTo({ url: '/pages/profile/index?invite=1' }) },
  goCourseRecord(e) {
    const course = this.data.todayCourses.find(row => row.booking_id === e.currentTarget.dataset.id)
    if (!course) return
    this.goRecordFor({ currentTarget: { dataset: { id: course.student_id, student: course.student_name } } })
  },
  goRecordFor(e) {
    const app = getApp()
    const studentId = e.currentTarget.dataset.id
    const check = require('../../utils/permission').canCoachReadStudent(
      app,
      app.globalData.session.user.userId,
      studentId
    )
    if (!check.ok) {
      app.toast(check.message || '无权访问')
      return
    }
    app.globalData.student = e.currentTarget.dataset.student
    app.globalData.activeSubjectId = studentId
    app.persist()
    wx.redirectTo({ url: '/pages/record/index' })
  }
})

function presentBooking(row) {
  const dateKey = row.dateKey || ''
  const label = dateKey ? time.formatDateLabel(dateKey) : null
  const tone = bookingApi.statusTone ? bookingApi.statusTone(row.status) : 'muted'
  const icon = bookingApi.statusIcon ? bookingApi.statusIcon(row.status) : 'booking'
  return Object.assign({}, row, {
    statusLabel: bookingApi.statusLabel(row.status),
    statusTone: tone,
    statusIcon: icon,
    statusTagClass: tone === 'ok' ? 'tag-ok' : tone === 'warn' ? 'tag-warn' : tone === 'err' ? 'tag-err' : 'tag',
    dateDisplay: label ? label.month + '/' + Number(label.day) : dateKey,
    weekdayDisplay: label ? label.weekday : ''
  })
}

function weekStart(today) {
  const weekday = time.toShanghaiParts(time.shanghaiLocalToMs(today, '12:00')).weekday
  return time.addDays(today, -((weekday + 6) % 7))
}

function dayGap(fromKey, toKey) {
  const start = time.shanghaiLocalToMs(fromKey, '12:00')
  const end = time.shanghaiLocalToMs(toKey, '12:00')
  if (start == null || end == null) return null
  return Math.round((end - start) / 86400000)
}

function activityText(lastDate, today) {
  if (!lastDate) return '尚未训练'
  const gap = dayGap(lastDate, today)
  if (gap === 0) return '今天训练过'
  if (gap === 1) return '1 天前训练'
  if (gap > 1) return gap + ' 天前训练'
  return '最近训练 ' + lastDate
}

function summarizeStudent(student, sessions, today, completedBookings) {
  const rows = (sessions || []).filter((row) => row.source_type !== 'coach_post_session' && row.status !== 'abandoned')
  const completed = rows.filter((row) => row.status === 'completed')
  const todayRows = completed.filter((row) => row.business_date === today)
  const classDone = (completedBookings || []).some((row) => (row.student_id || row.studentId) === student.studentId)
  const pendingReview = (todayRows.length > 0 && todayRows.some((row) => !row.coach_reviewed_at)) || (classDone && !todayRows.some((row) => row.coach_reviewed_at))
  const last = completed.slice().sort((a, b) => String(b.business_date || '').localeCompare(String(a.business_date || '')))[0]
  const lastDate = last && last.business_date
  const boundDate = student.boundAt ? time.shanghaiDateKey(student.boundAt) : ''
  const reference = lastDate || boundDate
  const gap = reference ? dayGap(reference, today) : null
  const inactive = gap != null && gap > 7
  const weekFrom = weekStart(today)
  const weekCount = completed.filter((row) => row.business_date >= weekFrom && row.business_date <= today).length
  const tone = pendingReview ? 'warn' : inactive ? 'risk' : 'ok'
  const tag = pendingReview ? '待点评' : inactive ? '超一周未上' : weekCount ? '本周已练' : '已绑定'
  return {
    studentId: student.studentId,
    name: student.name || '学员',
    avatar: (student.name || '?').slice(0, 1),
    tag,
    tone,
    meta: activityText(lastDate, today),
    weekCount,
    weekBar: Math.min(100, weekCount * 25),
    pendingReview,
    inactive,
    lastDate: lastDate || '',
    newThisMonth: !!boundDate && boundDate.slice(0, 7) === String(today || '').slice(0, 7)
  }
}

function compareStudents(a, b) {
  const aDate = a.lastDate || ''
  const bDate = b.lastDate || ''
  if (aDate !== bDate) {
    if (!aDate) return 1
    if (!bDate) return -1
    return String(bDate).localeCompare(String(aDate))
  }
  const rank = (row) => (row.pendingReview ? 0 : row.inactive ? 1 : 2)
  return rank(a) - rank(b) || String(a.name).localeCompare(String(b.name), 'zh')
}

function companionStorageKey(userId) { return 'trainbuddy-home-companion:' + String(userId || '') }

function readCompanion(userId) {
  let saved = ''
  try { saved = wx.getStorageSync(companionStorageKey(userId)) } catch (err) {}
  return COMPANIONS.find(item => item.type === saved) || COMPANIONS[4]
}
