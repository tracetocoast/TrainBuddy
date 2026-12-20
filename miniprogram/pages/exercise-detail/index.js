const { requireLogin } = require('../../utils/guard')
const exerciseApi = require('../../services/exerciseApi')
const trainingApi = require('../../services/trainingApi')
const dialog = require('../../utils/dialog')

Page({
  data: { ex: null, adding: false },

  onLoad(q) {
    this.id = q.id
  },

  onShow() {
    if (!requireLogin(this)) return
    const app = getApp()
    exerciseApi
      .getExercise(app, this.id)
      .then((res) => this.setData({ ex: res.data }))
      .catch((err) => {
        app.toast((err && err.message) || '无法打开')
        this.setData({ ex: null })
      })
  },

  onFav() {
    const app = getApp()
    exerciseApi.toggleFavorite(app, this.id).then((res) => {
      const ex = Object.assign({}, this.data.ex, { favorited: res.data.favorited })
      this.setData({ ex })
      app.toast(res.data.favorited ? '已收藏' : '已取消')
    })
  },

  onAddPlan() {
    if (this.data.adding || !this.data.ex) return
    this.setData({ adding: true })
    if (!this.addKey) this.addKey = 'library_' + Date.now() + '_' + Math.random().toString(36).slice(2)
    const app = getApp()
    const user = app.globalData.session.user
    const ex = this.data.ex
    trainingApi
      .addExerciseToPersonalPlan(app, user.userId, ex, this.addKey)
      .then((res) => {
        this.addKey = null
        this.setData({ adding: false })
        dialog.confirm({
          title: '已加入计划草稿',
          content: '不会覆盖已发布版本。可在计划页编辑后发布。',
          confirmText: '去编辑'
        }).then((r) => {
          if (r.confirm) {
            wx.navigateTo({
              url: '/pages/plan-edit/index?id=' + res.data.plan_id
            })
          }
        })
      })
      .catch((err) => { this.setData({ adding: false }); app.toast((err && err.message) || '加入失败') })
  }
})
