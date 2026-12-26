const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('pages follow the current light or dark skin instead of a wine Field Notes window', () => {
  const native = [], writes = []
  const context = { module: { exports: {} }, wx: {
    getStorageSync: () => 'dark', setStorageSync: (...args) => writes.push(args),
    setNavigationBarColor: value => native.push(value), setBackgroundColor() {}
  } }
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../miniprogram/utils/theme.js'), 'utf8'), context)
  const theme = context.module.exports
  const page = { data: { visualTheme: 'fieldNotes' }, setData(v) { Object.assign(this.data, v) } }
  theme.applyToPage(page)
  assert.equal(page.data.skinClass, 'skin-dark')
  assert.equal(page.data.pageBg, '#090909')
  assert.equal(native.at(-1).backgroundColor, '#090909')
  const other = { data: {}, setData: page.setData }
  theme.applyToPage(other)
  assert.equal(other.data.skinClass, 'skin-dark')
  assert.equal(native.at(-1).backgroundColor, '#090909')
  assert.equal(writes.length, 0)
})

test('shared page accents use black-gold and bronze instead of wine clay', () => {
  const notes = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/styles/field-notes.wxss'), 'utf8')
  const voice = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/components/voice-input/index.wxss'), 'utf8')
  const dark = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/styles/skin-dark.wxss'), 'utf8')
  assert.match(notes, /--fn-clay:\s*#c7a45a/)
  assert.match(notes, /--bronze:\s*#9a7142/)
  assert.doesNotMatch(notes, /#AB584A/i)
  assert.doesNotMatch(voice, /#AB584A/i)
  assert.doesNotMatch(dark, /#cf8d7d/i)
  assert.match(voice, /var\(--accent\)/)
  assert.match(voice, /var\(--bronze\)/)
})

test('rose gold skin remaps window colors and keeps the light paper structure', () => {
  const native = []
  const context = { module: { exports: {} }, wx: {
    getStorageSync: () => 'rose', setStorageSync() {},
    setNavigationBarColor: value => native.push(value), setBackgroundColor() {}
  } }
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../miniprogram/utils/theme.js'), 'utf8'), context)
  const theme = context.module.exports
  const page = { data: {}, setData(v) { Object.assign(this.data, v) } }
  theme.applyToPage(page)
  assert.equal(theme.getSkin(), 'rose')
  assert.equal(page.data.skinClass, 'skin-rose')
  assert.equal(page.data.pageBg, '#fffafa')
  assert.equal(native.at(-1).backgroundColor, '#fffafa')
  const rose = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/styles/skin-rose.wxss'), 'utf8')
  const profile = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/pages/profile/index.wxml'), 'utf8')
  assert.match(rose, /--accent:\s*#c4898e/)
  assert.match(rose, /--bronze:\s*#9d6670/)
  assert.match(rose, /--paper:\s*#fffafa/)
  assert.match(rose, /\.field-notes\.skin-rose/)
  assert.ok(profile.includes('data-skin="rose"'))
  assert.ok(profile.includes('玫瑰金'))
})

test('report detail expansion only changes presentation, not the authorized report', () => {
  let config
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../miniprogram/pages/training-report/index.js'), 'utf8'), {
    Page: value => { config = value }, require: () => ({})
  })
  config.setData = function(value) { Object.assign(this.data, value) }
  const report = { exercises: [{ id: 'e', sets: [{ weight: '未记录' }] }] }
  config.data.report = report
  config.onToggleSets()
  assert.equal(config.data.showSets, true)
  config.onToggleSets()
  assert.equal(config.data.showSets, false)
  assert.equal(config.data.report, report)
  assert.equal(report.exercises[0].sets[0].weight, '未记录')
})
