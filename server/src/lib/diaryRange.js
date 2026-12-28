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

function withinEditWindow(localDate, today) {
  const day = todayOr(today)
  return !!localDate && localDate >= time.addDays(day, -EDIT_DAYS) && localDate <= day
}

module.exports = {
  VIEW_YEARS,
  RETAIN_YEARS,
  EDIT_DAYS,
  viewStart,
  retainStart,
  withinViewWindow,
  withinRetainWindow,
  withinEditWindow
}
