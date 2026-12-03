const interaction = require('../../utils/interaction')

Component({
  data: {
    visible: false,
    reduced: false,
    mode: 'alert',
    title: '',
    content: '',
    confirmText: '确定',
    cancelText: '取消',
    showCancel: false,
    danger: false,
    placeholder: '',
    inputValue: '',
    itemList: []
  },

  lifetimes: {
    attached() {
      this._queue = []
      this._busy = false
      this._resolve = null
    },
    detached() {
      this._flushPending({ confirm: false, tapIndex: -1, content: '' })
    }
  },

  methods: {
    show(options) {
      return new Promise((resolve) => {
        this._queue = this._queue || []
        this._queue.push({ options: options || {}, resolve })
        if (!this._busy) this._presentNext()
      })
    },

    onMask() {
      this._finish({ confirm: false, tapIndex: -1, content: this.data.inputValue || '' })
    },

    onCancel() {
      this._finish({ confirm: false, tapIndex: -1, content: this.data.inputValue || '' })
    },

    onConfirm() {
      this._finish({
        confirm: true,
        tapIndex: -1,
        content: this.data.inputValue || ''
      })
    },

    onItem(e) {
      const tapIndex = Number(e.currentTarget.dataset.index)
      this._finish({ confirm: true, tapIndex, content: '' })
    },

    onInput(e) {
      this.setData({ inputValue: (e.detail && e.detail.value) || '' })
    },

    swallow() {},

    _presentNext() {
      const job = (this._queue || []).shift()
      if (!job) {
        this._busy = false
        this._resolve = null
        this.setData({ visible: false, inputValue: '' })
        return
      }
      this._busy = true
      this._resolve = job.resolve
      const o = job.options || {}
      const mode = o.mode || 'alert'
      this.setData({
        visible: true,
        reduced: interaction.reducedMotion(),
        mode,
        title: o.title || '',
        content: o.content || '',
        confirmText: o.confirmText || '确定',
        cancelText: o.cancelText || '取消',
        showCancel: mode === 'confirm' || mode === 'prompt' || !!o.showCancel,
        danger: !!o.danger,
        placeholder: o.placeholder || '',
        inputValue: o.value || '',
        itemList: o.itemList || []
      })
    },

    _finish(result) {
      if (!this._busy) return
      const resolve = this._resolve
      this._resolve = null
      if (typeof resolve === 'function') resolve(result)
      this._presentNext()
    },

    _flushPending(result) {
      if (typeof this._resolve === 'function') this._resolve(result)
      this._resolve = null
      const leftover = this._queue || []
      this._queue = []
      leftover.forEach((job) => {
        if (job && typeof job.resolve === 'function') job.resolve(result)
      })
      this._busy = false
    }
  }
})
