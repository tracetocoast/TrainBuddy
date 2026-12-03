function currentHost() {
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
  const page = pages[pages.length - 1]
  if (!page || typeof page.selectComponent !== 'function') return null
  return page.selectComponent('#ui-dialog')
}

function present(options) {
  const host = currentHost()
  if (!host || typeof host.show !== 'function') {
    return Promise.resolve({ confirm: false, tapIndex: -1, content: '' })
  }
  return host.show(options)
}

function alert(opts) {
  return present(Object.assign({ mode: 'alert' }, opts || {}))
}

function confirm(opts) {
  return present(Object.assign({ mode: 'confirm' }, opts || {}))
}

function prompt(opts) {
  return present(Object.assign({ mode: 'prompt' }, opts || {}))
}

function actionSheet(opts) {
  return present(Object.assign({ mode: 'actionSheet' }, opts || {}))
}

module.exports = {
  alert,
  confirm,
  prompt,
  actionSheet
}
