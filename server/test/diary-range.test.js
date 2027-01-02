const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createTestApp } = require('./helpers')
const time = require('../src/lib/time')
const diaryRange = require('../src/lib/diaryRange')
const clientRange = require('../../miniprogram/utils/diaryRange')

describe('diary retain / view / edit windows', () => {
  it('keeps leap-day year shifts on the last valid day', () => {
    assert.equal(time.addYears('2024-02-29', -1), '2023-02-28')
    assert.equal(time.addYears('2026-12-27', -1), '2025-12-27')
    assert.equal(time.addYears('2026-12-27', -5), '2021-12-27')
  })

  it('separates one-year viewing from five-year retention and 30-day edits', () => {
    const today = '2026-12-27'
    assert.equal(diaryRange.viewStart(today), '2025-12-27')
    assert.equal(diaryRange.retainStart(today), '2021-12-27')
    assert.equal(diaryRange.withinViewWindow('2025-12-27', today), true)
    assert.equal(diaryRange.withinViewWindow('2025-12-26', today), false)
    assert.equal(diaryRange.withinRetainWindow('2021-12-27', today), true)
    assert.equal(diaryRange.withinRetainWindow('2021-12-26', today), false)
    assert.equal(diaryRange.withinEditWindow(time.addDays(today, -30), today), true)
    assert.equal(diaryRange.withinEditWindow(time.addDays(today, -31), today), false)
    assert.equal(clientRange.clampViewDate('2024-01-01', today), '2025-12-27')
    assert.equal(clientRange.clampViewMonth('2024-01', today), '2025-12')
  })
})

describe('diary lookback API', () => {
  let ctx
  let student
  let coach

  before(async () => {
    ctx = await createTestApp()
    student = await ctx.login('student_only')
    coach = await ctx.login('coach_approved')
    await ctx.bindStudent(student.sessionToken, { meal: true, body_state: true, special: false, workout_self: true })
  })
  after(async () => {
    await ctx.cleanup()
  })

  it('lets students read the last year and keeps older meals stored', async () => {
    const today = ctx.time.todayKey()
    const yearAgo = diaryRange.viewStart(today)
    const tooOldToView = time.addDays(yearAgo, -1)
    const retainEdge = diaryRange.retainStart(today)
    await ctx.store.tx((state) => {
      state.diary = state.diary || { dailyLogs: [], meals: [], waters: [], bodyStates: [], feedbacks: [], dayShares: {} }
      state.diary.meals.push(
        { id: 'meal_year', studentId: 'u_stu_001', localDate: yearAgo, mealType: 'lunch', foodText: '一年前午餐', deletedAt: null },
        { id: 'meal_old', studentId: 'u_stu_001', localDate: tooOldToView, mealType: 'lunch', foodText: '超过一年', deletedAt: null },
        { id: 'meal_retain', studentId: 'u_stu_001', localDate: retainEdge, mealType: 'dinner', foodText: '五年边界', deletedAt: null }
      )
    })

    const visible = await ctx.request('GET', '/api/v1/daily-logs?date=' + yearAgo, { token: student.sessionToken })
    assert.equal(visible.status, 200)
    assert.equal(visible.body.data.meals[0].foodText, '一年前午餐')
    assert.equal(visible.body.data.canEdit, false)

    const hidden = await ctx.request('GET', '/api/v1/daily-logs?date=' + tooOldToView, { token: student.sessionToken })
    assert.equal(hidden.status, 422)
    assert.equal(hidden.body.error.code, 'VIEW_CLOSED')

    const coachView = await ctx.request(
      'GET',
      '/api/v1/daily-logs?student_id=u_stu_001&date=' + tooOldToView,
      { token: coach.sessionToken }
    )
    assert.equal(coachView.status, 200)

    const expired = await ctx.request(
      'GET',
      '/api/v1/daily-logs?student_id=u_stu_001&date=' + time.addDays(retainEdge, -1),
      { token: coach.sessionToken }
    )
    assert.equal(expired.status, 422)
    assert.equal(expired.body.error.code, 'VIEW_CLOSED')
  })

  it('keeps the 30-day edit window for meals', async () => {
    const today = ctx.time.todayKey()
    const editable = await ctx.request('POST', '/api/v1/meals', {
      token: student.sessionToken,
      body: { date: time.addDays(today, -30), mealType: 'lunch', foodText: '补录窗口内' }
    })
    assert.equal(editable.status, 200)
    const closed = await ctx.request('POST', '/api/v1/meals', {
      token: student.sessionToken,
      body: { date: time.addDays(today, -31), mealType: 'lunch', foodText: '超出补录' }
    })
    assert.equal(closed.status, 422)
    assert.equal(closed.body.error.code, 'BACKFILL_CLOSED')
  })
})

describe('diary and growth lookback UI', () => {
  it('adds a one-year date picker on daily records and clamps growth months', () => {
    const diary = fs.readFileSync(path.join(__dirname, '../../miniprogram/pages/diary/index.wxml'), 'utf8')
    const growth = fs.readFileSync(path.join(__dirname, '../../miniprogram/pages/growth/index.wxml'), 'utf8')
    assert.match(diary, /start="\{\{dateMin\}\}"/)
    assert.match(diary, /近一年/)
    assert.match(growth, /disabled="\{\{!canPrevMonth\}\}"/)
    assert.match(growth, /近一年暂无训练/)
  })
})
