const { reducedMotion } = require('../../utils/interaction')

const SPRING = { stiffness: 200, damping: 15, mass: 0.3 }

function stepSpring(state, target, dt) {
  const force = -SPRING.stiffness * (state.x - target) - SPRING.damping * state.v
  state.v += (force / SPRING.mass) * dt
  state.x += state.v * dt
}

Component({
  properties: {
    max: { type: Number, value: 12 },
    glare: { type: Boolean, value: true },
    tone: { type: String, value: 'ink' },
    radius: { type: Number, value: 28 }
  },
  data: {
    reduced: false,
    tiltStyle: '',
    glareStyle: ''
  },
  lifetimes: {
    attached() {
      this._rx = { x: 0, v: 0 }
      this._ry = { x: 0, v: 0 }
      this._target = { rx: 0, ry: 0 }
      this._rect = null
      this._timer = null
      this._alive = true
      this._reduced = reducedMotion()
      this.setData({ reduced: this._reduced })
      if (!this._reduced) this.paintGlare(50, 50)
    },
    detached() {
      this._alive = false
      this.stop()
    }
  },
  pageLifetimes: {
    show() { this.syncReduced() }
  },
  methods: {
    syncReduced() {
      const reduced = reducedMotion()
      if (reduced === this._reduced) return
      this._reduced = reduced
      this.setData({ reduced: reduced, tiltStyle: '' })
      if (reduced) {
        this._target.rx = 0
        this._target.ry = 0
        this.stop()
      } else {
        this.paintGlare(50, 50)
      }
    },
    glareColor() {
      return this.properties.tone === 'light' ? '#fffaf1' : 'var(--ink)'
    },
    paintGlare(px, py) {
      if (!this.properties.glare || this._reduced) return
      const x = Math.round(px * 10) / 10
      const y = Math.round(py * 10) / 10
      this.setData({
        glareStyle: 'background: radial-gradient(circle at ' + x + '% ' + y + '%, ' + this.glareColor() + ' 0%, transparent 50%);'
      })
    },
    onStart(e) {
      if (this._reduced) return
      this._touching = true
      const apply = () => this.track(e)
      if (this._rect && this._rect.width) {
        apply()
        return
      }
      this.measure(apply)
    },
    onMove(e) {
      if (this._reduced || !this._touching) return
      if (!this._rect || !this._rect.width) {
        this.measure(() => this.track(e))
        return
      }
      this.track(e)
    },
    onEnd() {
      this._touching = false
      this._target.rx = 0
      this._target.ry = 0
      if (!this._reduced) this.kick()
    },
    track(e) {
      const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0])
      const rect = this._rect
      if (!touch || !rect || !rect.width || !rect.height) return
      const px = Math.min(1, Math.max(0, (touch.clientX - rect.left) / rect.width))
      const py = Math.min(1, Math.max(0, (touch.clientY - rect.top) / rect.height))
      const max = Number(this.properties.max) || 12
      this._target.ry = (px - 0.5) * max
      this._target.rx = (0.5 - py) * max
      this.paintGlare(px * 100, py * 100)
      this.kick()
    },
    measure(done) {
      this.createSelectorQuery().select('.tilt-host').boundingClientRect((rect) => {
        if (!this._alive) return
        this._rect = rect
        if (done) done()
      }).exec()
    },
    stop() {
      if (this._timer) {
        clearTimeout(this._timer)
        this._timer = null
      }
    },
    kick() {
      if (this._timer) return
      let last = Date.now()
      const loop = () => {
        if (!this._alive) return
        const now = Date.now()
        const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000))
        last = now
        stepSpring(this._rx, this._target.rx, dt)
        stepSpring(this._ry, this._target.ry, dt)
        const rx = Math.round(this._rx.x * 100) / 100
        const ry = Math.round(this._ry.x * 100) / 100
        this.setData({
          tiltStyle: 'transform: perspective(1000px) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg);'
        })
        const settled = Math.abs(this._rx.x - this._target.rx) < 0.05
          && Math.abs(this._ry.x - this._target.ry) < 0.05
          && Math.abs(this._rx.v) < 0.05
          && Math.abs(this._ry.v) < 0.05
        if (settled) {
          this._timer = null
          if (this._target.rx === 0 && this._target.ry === 0) {
            this._rx.x = 0
            this._ry.x = 0
            this._rx.v = 0
            this._ry.v = 0
            this.setData({ tiltStyle: '' })
          }
          return
        }
        this._timer = setTimeout(loop, 16)
      }
      this._timer = setTimeout(loop, 16)
    }
  }
})
