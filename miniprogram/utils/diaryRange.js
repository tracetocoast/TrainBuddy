const time = require('./time')

const VIEW_YEARS = 1
const RETAIN_YEARS = 5
const EDIT_DAYS = 30

function todayOr(today) {
  return today || time.todayKey()
}

function viewStart(today) {
  return time.addYears(todayOr(today), -VIEW_YEARS)
}

function retainStart(today) {
  return time.addYears(todayOr(today), -RETAIN_YEARS)
}

function withinViewWindow(localDate, today) {
  const day = todayOr(today)
  return !!localDate && localDate >= viewStart(day) && localDate <= day
}

function withinRetainWindow(localDate, today) {
  const day = todayOr(today)
  return !!localDate && localDate >= retainStart(day) && localDate <= day
}

function clampViewDate(localDate, today) {
  const day = todayOr(today)
  if (!localDate || localDate > day) return day
  const min = viewStart(day)
  return localDate < min ? min : localDate
}

function clampViewMonth(month, today) {
  const day = todayOr(today)
  const minMonth = viewStart(day).slice(0, 7)
  const maxMonth = day.slice(0, 7)
  if (!month || month > maxMonth) return maxMonth
  return month < minMonth ? minMonth : month
}

module.exports = {
  VIEW_YEARS,
  RETAIN_YEARS,
  EDIT_DAYS,
  viewStart,
  retainStart,
  withinViewWindow,
  withinRetainWindow,
  clampViewDate,
  clampViewMonth
}
