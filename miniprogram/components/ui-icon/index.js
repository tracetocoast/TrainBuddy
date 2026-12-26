const sources = require('../../assets/coach-icons')
const theme = require('../../utils/theme')

function paintTone(component) {
  const tone = component.properties.tone || 'muted'
  const next = theme.getSkin() === 'rose' && tone === 'bronze' ? 'rose' : tone
  if (component.data.paintTone !== next) component.setData({ paintTone: next })
}

Component({
  properties: { name: String, tone: { type: String, value: 'muted' }, size: { type: Number, value: 40 } },
  data: { sources, paintTone: 'muted' },
  observers: {
    tone() { paintTone(this) }
  },
  lifetimes: {
    attached() { paintTone(this) }
  },
  pageLifetimes: {
    show() { paintTone(this) }
  }
})
