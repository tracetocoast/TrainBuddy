const crypto = require('crypto')
const time = require('./lib/time')
const config = require('./config')
const { makeId } = require('./lib/ids')
const entitlementService = require('./services/entitlementService')
const exerciseService = require('./services/exerciseService')

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

async function seed(store) {
  const state = store.state
  if (state.seeded) return

  const users = [
    {
      userId: 'u_stu_001',
      displayName: '陈佳宁',
      wechatSubject: 'mock_openid_stu_001',
      status: 'active',
      coachProfile: null,
      createdAt: time.nowMs()
    },
    {
      userId: 'u_stu_002',
      displayName: '周子墨',
      wechatSubject: 'mock_openid_stu_002',
      status: 'active',
      coachProfile: null,
      createdAt: time.nowMs()
    },
    {
      userId: 'u_coach_001',
      displayName: '林野',
      wechatSubject: 'mock_openid_coach_001',
      status: 'active',
      coachProfile: {
        coachId: 'coach_001',
        intro: '力量进阶 · 私教工作室',
        approvalStatus: 'approved'
      },
      createdAt: time.nowMs()
    },
    {
      userId: 'u_coach_002',
      displayName: '顾清',
      wechatSubject: 'mock_openid_coach_002',
      status: 'active',
      coachProfile: {
        coachId: 'coach_002',
        intro: '体态与灵活性',
        approvalStatus: 'approved'
      },
      createdAt: time.nowMs()
    },
    {
      userId: 'u_ops_001',
      displayName: '平台运营',
      wechatSubject: 'mock_openid_ops_001',
      status: 'active',
      coachProfile: null,
      createdAt: time.nowMs()
    }
  ]
  state.users = users
  state.userRoles = [
    { userId: 'u_stu_001', role: 'student', status: 'active', grantedBy: 'system' },
    { userId: 'u_stu_002', role: 'student', status: 'active', grantedBy: 'system' },
    { userId: 'u_coach_001', role: 'student', status: 'active', grantedBy: 'system' },
    { userId: 'u_coach_001', role: 'coach', status: 'active', grantedBy: 'system' },
    { userId: 'u_coach_002', role: 'student', status: 'active', grantedBy: 'system' },
    { userId: 'u_coach_002', role: 'coach', status: 'active', grantedBy: 'system' },
    { userId: 'u_ops_001', role: 'ops', status: 'active', grantedBy: 'system' }
  ]

  // 试用权益（非付款成功）
  ;['u_stu_001', 'u_stu_002', 'u_coach_001', 'u_coach_002'].forEach((uid) => {
    entitlementService.seedTrialForUser(state, uid)
  })

  // 演示邀请码 LINYE7D
  const inviteToken = 'LINYE7D'
  state.invitations = [
    {
      id: makeId('inv'),
      tokenHash: hashToken(inviteToken),
      tokenPlainDemo: inviteToken,
      coachUserId: 'u_coach_001',
      coachId: 'coach_001',
      coachName: '林野',
      expiresAt: time.nowMs() + 30 * 24 * 3600 * 1000,
      usedAt: null,
      revokedAt: null,
      createdAt: time.nowMs()
    }
  ]

  // 默认排班
  ;['coach_001', 'coach_002'].forEach((coachId) => {
    const rules = []
    ;[1, 2, 3, 4, 5].forEach((wd) => {
      rules.push(makeRule(coachId, wd, '09:00', '12:00'))
      rules.push(makeRule(coachId, wd, '14:00', '20:00'))
    })
    rules.push(makeRule(coachId, 6, '10:00', '16:00'))
    state.schedule.rulesByCoach[coachId] = { baseRevision: 1, rules }
  })

  exerciseService.seedExerciseCatalog(state)
  ensureDemoRoster(state)

  state.seeded = true
  await store.persist()
}

const DEMO_STUDENTS = [
  { userId: 'u_stu_003', displayName: '许安然' },
  { userId: 'u_stu_004', displayName: '沈知夏' },
  { userId: 'u_stu_005', displayName: '何予白' },
  { userId: 'u_stu_006', displayName: '江晚宁' },
  { userId: 'u_stu_007', displayName: '梁清和' },
  { userId: 'u_stu_008', displayName: '苏星迟' }
]

/** 给演示教练林野补齐测试学员。已有账号和绑定不会重复写入。 */
function ensureDemoRoster(state) {
  if (!state) return false
  if (!Array.isArray(state.users)) state.users = []
  if (!Array.isArray(state.userRoles)) state.userRoles = []
  if (!Array.isArray(state.bindings)) state.bindings = []
  let changed = false
  DEMO_STUDENTS.forEach((row) => {
    const existing = state.users.find((user) => user.userId === row.userId)
    if (!existing) {
      state.users.push({
        userId: row.userId,
        displayName: row.displayName,
        wechatSubject: 'mock_openid_' + row.userId,
        status: 'active',
        coachProfile: null,
        createdAt: time.nowMs()
      })
      entitlementService.seedTrialForUser(state, row.userId)
      changed = true
    }
    if (
      !state.userRoles.some(
        (role) => role.userId === row.userId && role.role === 'student' && role.status === 'active'
      )
    ) {
      state.userRoles.push({
        userId: row.userId,
        role: 'student',
        status: 'active',
        grantedBy: 'system'
      })
      changed = true
    }
    const bound = state.bindings.some(
      (binding) =>
        binding.studentId === row.userId &&
        binding.coachUserId === 'u_coach_001' &&
        binding.status === 'active'
    )
    if (!bound) {
      state.bindings.push({
        id: 'bind_demo_' + row.userId,
        coachUserId: 'u_coach_001',
        coachId: 'coach_001',
        coachName: '林野',
        studentId: row.userId,
        studentName: row.displayName,
        status: 'active',
        isPrimary: true,
        boundAt: time.nowMs(),
        endedAt: null,
        scopes: {
          workout_self: true,
          meal: true,
          body_state: true,
          special: true,
          posture_report: true,
          raw_photo: false
        },
        mediaAccessRevoked: false
      })
      changed = true
    }
  })
  return changed
}

function makeRule(coachId, weekday, startLocal, endLocal) {
  return {
    id: makeId('rule'),
    coachId,
    weekday,
    startLocal,
    endLocal,
    durationMin: config.schedule.defaultDurationMin,
    bufferMin: config.schedule.defaultBufferMin,
    location: '私教工作室',
    courseTypeId: 'private_strength_60',
    effectiveFrom: null,
    effectiveTo: null
  }
}

module.exports = { seed, hashToken, ensureDemoRoster }
