/**
 * 示范图走自有媒体域名或 CDN。源图仍来自 yuhonas/free-exercise-db（Unlicense）。
 */
const { exercisePublicUrl } = require('./objectStorage')

const IMAGE_COMMIT = 'b0eed061e1c832b3ed815fbaa4b45b3cdc14df49'
const IMAGE_BASE = ''

function exerciseImageUrl(mediaRef) {
  return exercisePublicUrl(mediaRef)
}

module.exports = { IMAGE_COMMIT, IMAGE_BASE, exerciseImageUrl }
