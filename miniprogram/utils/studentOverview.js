const time = require('./time')
const { isOpenOnDate, scheduleLabel, scheduleType, weekdayMon1 } = require('./planSchedule')

// 只汇总接口返回的真实数据；读取失败显示「—」，不当作 0。
const FIXED_TYPES = ['once', 'weekly', 'monthly']

function weekKeys(today) {
  return time.listDateKeys(time.addDays(today, 1 - weekdayMon1(today)), 7)
}

function completedRows(sessions) {
  return (sessions || []).filter(
    (row) => row && row.status === 'completed' && row.source_type !== 'coach_post_session'
  )
}

function publishedPlans(plans) {
  return (plans || []).filter((plan) => plan && plan.published)
}

function scheduledCount(pub, days) {
  if (FIXED_TYPES.indexOf(scheduleType(pub)) < 0) return 0
  return days.filter((day) => isOpenOnDate(pub, day)).length
}

function percent(done, total) {
  return total ? Math.min(100, Math.round((done / total) * 100)) : 0
}

function metric(key, label, value, note) {
  return { key, label, value: value == null ? '—' : String(value), note: note || '', empty: value == null }
}

function bodyMetric(key, label, unit, body) {
  const state = (body && body.state) || 'loading'
  if (state === 'loading') return metric(key, label, null, '读取中')
  if (state === 'denied') return metric(key, label, null, '未授权')
  if (state === 'error') return metric(key, label, null, '读取失败')
  const row = body.data && body.data[key]
  if (!row || row.value == null) return metric(key, label, null, '暂无记录')
  let note = ''
  if (row.delta != null) {
    note = row.delta === 0 ? '持平' : (row.delta > 0 ? '↑ ' : '↓ ') + Math.abs(row.delta) + unit
  }
  return metric(key, label, row.value + unit, note)
}

function buildMetrics({ body, sessions, plans, classCount, today }) {
  const days = weekKeys(today)
  let week
  if (!sessions) {
    week = metric('week', '本周训练', null, '读取失败')
  } else {
    const done = completedRows(sessions).filter(
      (row) => row.business_date >= days[0] && row.business_date <= today
    ).length
    const target = publishedPlans(plans).reduce((sum, plan) => sum + scheduledCount(plan.published, days), 0)
    week = target ? metric('week', '本周训练', done + '/' + target) : metric('week', '本周训练', done, '次')
  }
  let classes
  if (classCount === undefined) classes = metric('classes', '累计上课次数', null, '读取中')
  else if (classCount === null) classes = metric('classes', '累计上课次数', null, '读取失败')
  else classes = metric('classes', '累计上课次数', classCount)
  return [bodyMetric('weight', '体重 kg', '', body), bodyMetric('bodyFat', '体脂率', '%', body), week, classes]
}

function isOngoing(pub, today, doneToday) {
  const type = scheduleType(pub)
  if (type === 'permanent' || type === 'weekly' || type === 'monthly') return true
  if (type === 'range') return isOpenOnDate(pub, today)
  return isOpenOnDate(pub, today) && !doneToday
}

function dayIndex(from, to) {
  return Math.round((time.shanghaiLocalToMs(to, '12:00') - time.shanghaiLocalToMs(from, '12:00')) / 86400000)
}

function buildPlans(plans, sessions, today) {
  const days = weekKeys(today)
  const rows = sessions || []
  const completed = completedRows(rows)
  return publishedPlans(plans)
    .map((plan) => {
      const pub = plan.published
      const type = scheduleType(pub)
      const done = completed.filter((row) => row.plan_id === plan.plan_id)
      const doneToday = done.some((row) => row.business_date === today)
      const live = rows.find(
        (row) => row && row.plan_id === plan.plan_id && row.status === 'in_progress'
      )
      if (!live && !isOngoing(pub, today, doneToday)) return null

      const exercises = pub.exercises || []
      const sets = exercises.reduce((sum, ex) => sum + (ex.sets || []).length, 0)
      const target = scheduledCount(pub, days)
      const weekDone = done.filter((row) => row.business_date >= days[0] && row.business_date <= today).length
      let badge = doneToday ? '今日已完成' : '进行中'
      let schedule = type === 'permanent' ? '长期' : type === 'once' ? '今日' : scheduleLabel(pub)
      if (type === 'range' && isOpenOnDate(pub, today)) {
        const start = pub.planned_date || pub.plannedDate
        const end = pub.schedule_end || pub.scheduleEnd || start
        const totalWeeks = Math.floor(dayIndex(start, end) / 7) + 1
        if (totalWeeks > 1) badge = '第 ' + (Math.floor(dayIndex(start, today) / 7) + 1) + ' / ' + totalWeeks + ' 周'
        schedule = time.formatDateLabel(start).label + '–' + time.formatDateLabel(end).label
      }

      let progress = null
      let summary
      if (live) {
        badge = '训练中'
        const total = live.total_sets || sets
        progress = percent(live.done_sets || 0, total)
        summary = '本次已完成 ' + (live.done_sets || 0) + ' / ' + total + ' 组'
      } else if (!sessions) {
        summary = exercises.length + ' 个动作 · ' + sets + ' 组'
      } else if (target) {
        progress = percent(weekDone, target)
        summary = '本周已完成 ' + weekDone + ' / ' + target + ' 次'
      } else {
        summary = '累计完成 ' + done.length + ' 次'
      }

      return {
        planId: plan.plan_id,
        title: pub.title || '训练计划',
        badge,
        hasProgress: progress != null,
        progress: progress || 0,
        summary: schedule + ' · ' + summary,
        exercises: exercises.map((ex) => ex.name).filter(Boolean).slice(0, 3).join(' / '),
        rank: live ? 0 : isOpenOnDate(pub, today) && !doneToday ? 1 : 2,
        publishedAt: pub.published_at || 0
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank || b.publishedAt - a.publishedAt)
}

module.exports = { buildMetrics, buildPlans }
