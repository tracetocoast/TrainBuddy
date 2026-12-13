const { reducedMotion } = require('../../utils/interaction')

// Vertical cylinder on the right edge, using beUI cylinder-carousel math:
// uniform slot spacing, parabolic wall, scale falloff, flick glide.
// https://beui.dev/components/motion/cylinder-carousel
const THETA_EDGE = (72 * Math.PI) / 180
const THETA_CLAMP = (95 * Math.PI) / 180
const GLIDE = { stiffness: 48, damping: 38, mass: 4.6 }
const FLICK_MOMENTUM = 0.2
const MAX_FLICK_ITEMS = 2.5
const DRAG_SPEED = 0.78
const VISIBLE = 5
const MIN_SCALE = 0.55

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function mod(value, count) {
  if (!count) return 0
  return ((value % count) + count) % count
}

function stepSpring(state, target, dt) {
  const force = -GLIDE.stiffness * (state.x - target) - GLIDE.damping * state.v
  state.v += (force / GLIDE.mass) * dt
  state.x += state.v * dt
}

function stageSpan() {
  let windowWidth = 375
  let windowHeight = 700
  try {
    const info = wx.getSystemInfoSync()
    windowWidth = info.windowWidth || windowWidth
    windowHeight = info.windowHeight || windowHeight
  } catch (_) {}
  // 与右侧窄弧可视高度对齐，让 5 个头像落在红圈间距
  const dock = ((160 + 236) / 750) * windowWidth
  return Math.max(360, windowHeight - dock)
}

function metrics(stage) {
  const half = stage / 2
  const edgeOffset = (VISIBLE + 1) / 2
  let scaleSum = 0
  for (let i = 0; i < VISIBLE; i++) {
    const t = Math.abs(i - (VISIBLE - 1) / 2) / edgeOffset
    scaleSum += 1 - (1 - MIN_SCALE) * t
  }
  const itemSize = Math.min(88, (stage * 0.62) / Math.max(scaleSum, 1))
  return {
    half,
    edgeOffset,
    minScale: MIN_SCALE,
    itemSize,
    gap: stage / (VISIBLE + 1.1),
    arc: itemSize * 0.22
  }
}

function wrapOffset(index, scroll, count) {
  let offset = index - scroll
  offset -= Math.round(offset / count) * count
  return offset
}

function pose(offset, m) {
  const along = offset * m.gap
  // 名字在头像下方，整块中心偏下；上移让头像中心对齐右侧箭头
  const y = along - 18
  const t = m.half ? along / m.half : 0
  const valley = m.arc * (0.5 - t * t)
  // 贴右窄弧：轻微向左鼓，对应红线圈位置
  const x = -valley
  const scaleT = Math.min(Math.abs(offset) / m.edgeOffset, THETA_CLAMP / THETA_EDGE)
  const scale = 1 - (1 - m.minScale) * scaleT
  const tilt = clamp(offset * 10, -26, 26)
  const dist = Math.abs(offset)
  const opacity = dist <= m.edgeOffset ? 1 : clamp(1 - (dist - m.edgeOffset) * 1.4, 0, 1)
  const interactive = dist < m.edgeOffset + 0.35 && opacity > 0.4
  return (
    'transform:translate3d(' +
    x.toFixed(1) +
    'px,' +
    y.toFixed(1) +
    'px,0) translate(-50%,-50%) scale(' +
    scale.toFixed(3) +
    ') rotateX(' +
    tilt.toFixed(1) +
    'deg);opacity:' +
    opacity.toFixed(3) +
    ';z-index:' +
    Math.round(40 - dist * 8) +
    ';pointer-events:' +
    (interactive ? 'auto' : 'none') +
    ';'
  )
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    items: { type: Array, value: [] },
    value: { type: String, value: '' }
  },
  data: {
    reduced: false,
    poses: []
  },
  lifetimes: {
    attached() {
      this._alive = true
      this._at = 0
      this._tracking = false
      this._emitted = -1
      this._drag = null
      this._timer = null
      this._metrics = metrics(stageSpan())
      this._reduced = reducedMotion()
      this.setData({ reduced: this._reduced })
      this.syncFromValue(this.data.items, this.data.value)
    },
    detached() {
      this._alive = false
      this.stop()
    }
  },
  pageLifetimes: {
    show() {
      this._reduced = reducedMotion()
      this._metrics = metrics(stageSpan())
      this.setData({ reduced: this._reduced })
      if (!this._tracking) this.paint(this.data.items, this._at || 0, false)
    }
  },
  observers: {
    'items, value': function (items, value) {
      if (!this._alive || this._tracking) return
      this.syncFromValue(items || [], value)
    }
  },
  methods: {
    stop() {
      if (this._timer) clearTimeout(this._timer)
      this._timer = null
    },
    indexOf(items, value) {
      const list = items || []
      const index = list.findIndex((item) => item && item.value === value)
      return index >= 0 ? index : 0
    },
    closestScroll(current, index, count) {
      if (!count) return 0
      const base = Math.round(current - mod(current, count))
      let best = base + index
      ;[base + index - count, base + index, base + index + count].forEach((candidate) => {
        if (Math.abs(candidate - current) < Math.abs(best - current)) best = candidate
      })
      return best
    },
    syncFromValue(items, value) {
      const list = items || this.data.items || []
      const target = this.closestScroll(this._at || 0, this.indexOf(list, value), list.length)
      if (
        Math.abs((this._at || 0) - target) < 0.001 &&
        this._posedCount === list.length &&
        this._posedValue === value
      ) {
        return
      }
      this._emitted = mod(Math.round(target), list.length)
      if (this._reduced || this._at == null) {
        this._at = target
        this.paint(list, target, false)
        return
      }
      this.settle(list, target, false, 0)
    },
    paint(items, at, emit) {
      const list = items || []
      const count = list.length
      const m = this._metrics || metrics(stageSpan())
      const focus = count ? mod(Math.round(at), count) : 0
      const poses = list.map((item, index) => ({
        value: item.value,
        label: item.label || '',
        avatar: item.avatar || '?',
        attention: !!item.attention,
        selected: index === focus,
        style: pose(count ? wrapOffset(index, at, count) : 0, m)
      }))
      this._posedCount = count
      this._posedValue = list[focus] ? list[focus].value : ''
      this.setData({ poses })
      if (!emit || !count || focus === this._emitted) return
      this._emitted = focus
      this.triggerEvent('change', { value: list[focus].value })
    },
    settle(items, index, emit, velocity) {
      const list = items || this.data.items || []
      this.stop()
      if (this._reduced) {
        this._at = index
        this._tracking = false
        this.paint(list, index, emit)
        return
      }
      this._tracking = true
      const spring = { x: this._at || 0, v: velocity || 0 }
      let frames = 0
      const loop = () => {
        if (!this._alive) return
        stepSpring(spring, index, 0.016)
        frames += 1
        const settled =
          frames > 280 ||
          (Math.abs(spring.x - index) < 0.001 && Math.abs(spring.v) < 0.005)
        this._at = settled ? index : spring.x
        if (settled) {
          this._tracking = false
          this._timer = null
          this.paint(list, index, emit)
          return
        }
        this.paint(list, this._at, emit)
        this._timer = setTimeout(loop, 16)
      }
      loop()
    },
    onStart(e) {
      const touch = e.touches && e.touches[0]
      if (!touch || !(this.data.items || []).length) return
      this.stop()
      this._tracking = true
      this._suppressTap = false
      const now = Date.now()
      this._drag = {
        y: touch.clientY,
        pos: this._at || 0,
        lastY: touch.clientY,
        lastT: now,
        prevY: touch.clientY,
        prevT: now,
        moved: false
      }
    },
    onMove(e) {
      const drag = this._drag
      const touch = e.touches && e.touches[0]
      if (!drag || !touch) return
      const delta = touch.clientY - drag.y
      if (!drag.moved && Math.abs(delta) < 6) return
      drag.moved = true
      this._suppressTap = true
      drag.prevY = drag.lastY
      drag.prevT = drag.lastT
      drag.lastY = touch.clientY
      drag.lastT = Date.now()
      const gap = (this._metrics && this._metrics.gap) || 80
      const next = drag.pos - (delta * DRAG_SPEED) / gap
      this._at = this._reduced ? Math.round(next) : next
      this.paint(this.data.items, this._at, true)
    },
    onEnd() {
      const drag = this._drag
      this._drag = null
      const list = this.data.items || []
      if (!drag || !drag.moved) {
        this._tracking = false
        return
      }
      const gap = (this._metrics && this._metrics.gap) || 80
      const dt = drag.lastT - drag.prevT
      const vpx = dt > 0 ? (drag.lastY - drag.prevY) / dt : 0
      const velocity = this._reduced ? 0 : (-vpx * DRAG_SPEED * 1000) / gap
      const projected =
        (this._at || 0) + clamp(velocity * FLICK_MOMENTUM, -MAX_FLICK_ITEMS, MAX_FLICK_ITEMS)
      this.settle(list, Math.round(projected), true, velocity)
    },
    onTap(e) {
      if (this._suppressTap) {
        this._suppressTap = false
        return
      }
      const value = e.currentTarget.dataset.value
      const list = this.data.items || []
      const index = list.findIndex((item) => item.value === value)
      if (index < 0) return
      this.settle(list, this.closestScroll(this._at || 0, index, list.length), true, 0)
    }
  }
})
