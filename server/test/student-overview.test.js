const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { createTestApp } = require('./helpers')
const { buildMetrics, buildPlans } = require('../../miniprogram/utils/studentOverview')
const time = require('../../miniprogram/utils/time')

const root = path.resolve(__dirname, '../../miniprogram')
const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

test('coach body summary needs its own consent and exposes only weight and body fat', async () => {
  const ctx = await createTestApp()
  try {
    const student = await ctx.login('student_only')
    const coach = await ctx.login('coach_approved')
    const other = await ctx.login('student_claim_coach')
    const binding = await ctx.bindStudent(student.sessionToken)
    const today = ctx.time.todayKey()
    const save = (date, values) =>
      ctx.request('PUT', '/api/v1/body-measurements/' + date, { token: student.sessionToken, body: { values, base_revision: 0 } })
    await save(ctx.time.addDays(today, -3), { weight: 72.8, waist: 80 })
    await save(today, { weight: 72, bodyFat: 15.2 })
    const read = (token) => ctx.request('GET', '/api/v1/coach/students/u_stu_001/body-summary', { token })
    const grant = (token, on) =>
      ctx.request('PATCH', '/api/v1/bindings/' + binding.id + '/scopes', { token, body: { scopes: { body_state: true, body_metrics: on } } })

    assert.equal((await read(coach.sessionToken)).status, 403)
    assert.equal((await grant(coach.sessionToken, true)).status, 403)
    assert.equal((await grant(student.sessionToken, true)).status, 200)
    const res = await read(coach.sessionToken)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data, {
      weight: { value: 72, date: today, delta: -0.8 },
      bodyFat: { value: 15.2, date: today, delta: null }
    })
    assert.equal((await read(other.sessionToken)).status, 403)
    assert.equal((await ctx.request('GET', '/api/v1/body-measurements?student_id=u_stu_001', { token: coach.sessionToken })).status, 403)
    await grant(student.sessionToken, false)
    assert.equal((await read(coach.sessionToken)).status, 403)
    await grant(student.sessionToken, true)
    await ctx.request('DELETE', '/api/v1/bindings/' + binding.id, { token: student.sessionToken })
    assert.equal((await read(coach.sessionToken)).status, 403)
  } finally {
    await ctx.cleanup()
  }
})

test('overview derives weekly progress and ongoing plans from real schedules', () => {
  const today = '2026-12-30' // 周三
  const plans = [
    { plan_id: 'w', published: { title: '增肌', schedule_type: 'weekly', weekdays: [1, 3, 5], exercises: [{ name: '深蹲', sets: [{}, {}] }] } },
    { plan_id: 'p', published: { title: '长期计划', schedule_type: 'permanent', planned_date: '2026-12-01', exercises: [] } },
    { plan_id: 'r', published: { title: '周期', schedule_type: 'range', planned_date: '2026-12-16', schedule_end: '2027-02-09' } },
    { plan_id: 'old', published: { title: '过期', schedule_type: 'once', planned_date: '2026-12-01' } },
    { plan_id: 'draft', published: null }
  ]
  const sessions = [
    { plan_id: 'w', status: 'completed', source_type: 'from_plan', business_date: '2026-12-28' },
    { plan_id: 'w', status: 'completed', source_type: 'from_plan', business_date: '2026-12-25' },
    { plan_id: 'w', status: 'abandoned', source_type: 'from_plan', business_date: '2026-12-29' }
  ]
  const metrics = buildMetrics({
    body: { state: 'ready', data: { weight: { value: 72, delta: -0.8 }, bodyFat: null } },
    sessions, plans, classCount: 46, today
  })
  assert.deepEqual(metrics.map((m) => m.value), ['72', '—', '1/3', '46'])
  assert.equal(metrics[0].note, '↓ 0.8')
  assert.equal(metrics[1].note, '暂无记录')

  const failed = buildMetrics({ body: { state: 'denied' }, sessions: null, plans: null, classCount: null, today })
  assert.deepEqual(failed.map((m) => m.value), ['—', '—', '—', '—'])
  assert.equal(buildMetrics({ sessions, plans: [plans[1]], classCount: 0, today })[2].value, '1')

  const view = buildPlans(plans, sessions, today)
  assert.equal(view.length, 3)
  assert.equal(view[0].planId, 'w')
  assert.equal(view[0].progress, 33)
  assert.equal(view[0].summary, '每周一、三、五 · 本周已完成 1 / 3 次')
  assert.equal(view.find((p) => p.planId === 'p').hasProgress, false)
  assert.equal(view.find((p) => p.planId === 'r').badge, '第 3 / 8 周')
})

test('students page loads the selected overview and opens the full review in a dialog', async () => {
  const today = time.todayKey()
  const long = '动作很稳定。'.repeat(80)
  const bodyCalls = []
  let resolveSlow
  const deps = {
    '../../services/bindingApi': {
      listBoundStudentsForCoachAsync: async () => [
        { studentId: 'a', name: '甲', scopes: { body_metrics: true } },
        { studentId: 'b', name: '乙', scopes: {} }
      ]
    },
    '../../services/bookingApi': {
      listBookings: async (app, q) => ({
        data: q.status[0] === 'completed' ? [{ student_id: 'a', status: 'completed' }, { student_id: 'a', status: 'completed' }] : []
      }),
      listPendingChanges: async () => ({ data: [] })
    },
    '../../services/trainingApi': {
      listSessions: async (app, q) => ({
        data: q.studentId === 'a'
          ? [
              { session_id: 's1', status: 'completed', business_date: today, title: '一', public_note: long },
              { session_id: 's2', status: 'completed', business_date: today, title: '二' }
            ]
          : []
      }),
      listPlansForStudent: async () => ({ data: [{ plan_id: 'p', published: { title: '计划', schedule_type: 'permanent' } }] })
    },
    '../../services/bodyMeasurementApi': {
      coachSummary: (id) => {
        bodyCalls.push(id)
        return new Promise((resolve) => { resolveSlow = resolve })
      }
    }
  }
  const file = path.join(root, 'pages/students/index.js')
  const real = createRequire(file)
  const app = { globalData: { session: { user: { userId: 'c', coachProfile: { coachId: 'c1' } } } }, toast() {}, persist() {} }
  let page
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    Page: (p) => { page = p }, getApp: () => app, wx: { navigateTo() {} }, require: (id) => deps[id] || real(id)
  })
  page.setData = function (v) { Object.assign(this.data, v) }
  page.reload()
  await flush()
  assert.equal(page.data.metrics[3].value, '2')
  assert.equal(page.data.plans.length, 1)

  page.onOpenDetail()
  assert.equal(page.data.detail.notePreview, long)
  assert.equal(page.data.detailHeight, 640)
  page.onCloseDetail()
  assert.equal(page.data.detail, null)
  page.onShiftCard({ currentTarget: { dataset: { dir: 1 } } })
  assert.equal(page.data.dayCard.session_id, 's2')
  page.onOpenDetail()
  assert.equal(page.data.detail, null)

  page.onPickStudent({ detail: { value: 'b' } })
  resolveSlow({ data: { weight: { value: 70 } } })
  await flush()
  assert.deepEqual(bodyCalls, ['a'])
  assert.equal(page.data.metrics[0].note, '未授权')
  assert.equal(page.data.metrics[3].value, '0')
  assert.equal(page.data.dayCard, null)

  const wxml = fs.readFileSync(path.join(root, 'pages/students/index.wxml'), 'utf8')
  const order = ['stu-metrics', '训练计划', 'stu-dates', '课后评价'].map((s) => wxml.indexOf(s))
  assert.ok(order[0] > 0 && order.every((at, i) => !i || at > order[i - 1]))
  const wxss = fs.readFileSync(path.join(root, 'pages/students/index.wxss'), 'utf8')
  assert.match(wxss, /\.day-card\s*\{[^}]*\sheight: \d+rpx/)
})
