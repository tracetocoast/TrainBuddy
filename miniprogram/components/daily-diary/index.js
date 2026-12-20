const pageDef = require('../../pages/diary/page-def')
const theme = require('../../utils/theme')

const methods = {}
Object.keys(pageDef).forEach((key) => {
  if (typeof pageDef[key] === 'function') methods[key] = pageDef[key]
})

function paintSkin() {
  const conf = theme.colors(theme.getSkin())
  this.setData({ skinClass: conf.skinClass, pageBg: conf.winBg })
}

Component({
  data: Object.assign(
    { embedded: true, skinClass: '', pageBg: '#ffffff' },
    JSON.parse(JSON.stringify(pageDef.data))
  ),
  lifetimes: {
    attached() {
      paintSkin.call(this)
      pageDef.onLoad.call(this, {})
      pageDef.onShow.call(this)
    }
  },
  pageLifetimes: {
    show() {
      if (!this._loadedOnce) return
      paintSkin.call(this)
      pageDef.onShow.call(this)
    }
  },
  methods
})
