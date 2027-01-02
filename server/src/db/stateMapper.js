const { hashToken, isTokenHash } = require('../lib/tokenHash')
const { emptyState } = require('../store/emptyState')

const TABLES = [
  'training_session_sets',
  'training_session_exercises',
  'training_plan_revision_sets',
  'training_plan_revision_exercises',
  'goal_group_nodes',
  'http_idempotency',
  'kv_maps',
  'sessions',
  'user_roles',
  'users',
  'coach_invitations',
  'coach_bindings',
  'friend_invitations',
  'friend_relations',
  'friend_comments',
  'coach_schedule_rules',
  'coach_schedule_packs',
  'coach_schedule_exceptions',
  'bookings',
  'booking_changes',
  'booking_idempotency',
  'training_plans',
  'training_plan_revisions',
  'training_sessions',
  'training_finalize_keys',
  'training_next_plan_keys',
  'diary_daily_logs',
  'diary_meals',
  'diary_waters',
  'diary_body_states',
  'diary_feedbacks',
  'diary_day_shares',
  'body_measurement_days',
  'body_measurement_entries',
  'body_measurement_intents',
  'exercise_catalog_meta',
  'exercises',
  'custom_exercises',
  'exercise_favorites',
  'exercise_reviews',
  'points_accounts',
  'points_ledger',
  'points_rules',
  'achievement_definitions',
  'achievement_grants',
  'reward_catalog',
  'reward_orders',
  'media_assets',
  'media_cleanup_tasks',
  'ai_tasks',
  'ai_callback_dedup',
  'posture_reports',
  'goal_groups',
  'voice_tasks',
  'voice_merge_logs',
  'nutrition_prefs',
  'consultations',
  'notifications',
  'outbox',
  'entitlement_balances',
  'entitlement_ledger',
  'subscriptions',
  'ops_audits',
  'ops_config',
  'app_meta'
]

function json(value) {
  return JSON.stringify(value == null ? null : value)
}

function parseJson(value, fallback) {
  if (value == null) return fallback
  if (typeof value === 'object') return value
  try {
    return JSON.parse(value)
  } catch (_) {
    return fallback
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function stripMediaBlob(asset) {
  const row = clone(asset)
  delete row.dataUrl
  return row
}

function stripGoalBlobs(group) {
  const row = clone(group)
  if (typeof row.sourcePreviewUrl === 'string' && row.sourcePreviewUrl.indexOf('data:') === 0) {
    row.sourcePreviewUrl = null
  }
  ;(row.nodes || []).forEach((node) => {
    if (typeof node.previewUrl === 'string' && node.previewUrl.indexOf('data:') === 0) {
      node.previewUrl = null
    }
    if (node.result) {
      delete node.result.image_data_url
      delete node.result.image_base64
    }
  })
  return row
}

function stripAiTaskBlobs(task) {
  const row = clone(task)
  ;(row.nodes || []).forEach((node) => {
    if (typeof node.previewUrl === 'string' && node.previewUrl.indexOf('data:') === 0) {
      node.previewUrl = null
    }
    if (node.result) {
      delete node.result.image_data_url
      delete node.result.image_base64
    }
  })
  return row
}

async function insertRows(conn, sql, rows) {
  for (const row of rows) {
    await conn.query(sql, row)
  }
}

async function saveState(conn, state) {
  await conn.query('SET FOREIGN_KEY_CHECKS=0')
  for (const table of TABLES) {
    await conn.query('DELETE FROM `' + table + '`')
  }

  await insertRows(
    conn,
    'INSERT INTO users (user_id, display_name, wechat_subject, status, coach_profile, union_id, created_at, payload) VALUES (?,?,?,?,?,?,?,?)',
    (state.users || []).map((u) => [
      u.userId,
      u.displayName || '',
      u.wechatSubject || null,
      u.status || 'active',
      json(u.coachProfile || null),
      u.unionId || null,
      u.createdAt || 0,
      json(u)
    ])
  )

  await insertRows(
    conn,
    'INSERT INTO user_roles (user_id, role, status, granted_by, payload) VALUES (?,?,?,?,?)',
    (state.userRoles || []).map((r) => [r.userId, r.role, r.status || 'active', r.grantedBy || null, json(r)])
  )

  const sessionRows = []
  Object.keys(state.sessions || {}).forEach((key) => {
    const sess = state.sessions[key] || {}
    const tokenHash = sess.tokenHash || (isTokenHash(key) ? key : hashToken(key))
    sessionRows.push([tokenHash, sess.userId, sess.createdAt || 0, sess.expiresAt || 0])
  })
  await insertRows(
    conn,
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)',
    sessionRows
  )

  await insertRows(
    conn,
    'INSERT INTO coach_invitations (id, token_hash, coach_user_id, payload) VALUES (?,?,?,?)',
    (state.invitations || []).map((row) => [row.id, row.tokenHash || '', row.coachUserId || '', json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO coach_bindings (id, coach_user_id, student_id, status, payload) VALUES (?,?,?,?,?)',
    (state.bindings || []).map((row) => [row.id, row.coachUserId, row.studentId, row.status, json(row)])
  )

  const friends = state.friends || { invitations: [], relations: [], comments: [] }
  await insertRows(
    conn,
    'INSERT INTO friend_invitations (id, owner_id, payload) VALUES (?,?,?)',
    (friends.invitations || []).map((row) => [row.id, row.ownerId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO friend_relations (id, status, payload) VALUES (?,?,?)',
    (friends.relations || []).map((row) => [row.id, row.status || 'active', json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO friend_comments (id, relation_id, payload) VALUES (?,?,?)',
    (friends.comments || []).map((row) => [row.id, row.relationId, json(row)])
  )

  const schedule = state.schedule || {}
  const packs = schedule.rulesByCoach || {}
  await insertRows(
    conn,
    'INSERT INTO coach_schedule_packs (coach_id, base_revision, payload) VALUES (?,?,?)',
    Object.keys(packs).map((coachId) => [
      coachId,
      (packs[coachId] && packs[coachId].baseRevision) || 1,
      json({ coachId, baseRevision: (packs[coachId] && packs[coachId].baseRevision) || 1 })
    ])
  )
  const ruleRows = []
  Object.keys(packs).forEach((coachId) => {
    ;((packs[coachId] && packs[coachId].rules) || []).forEach((rule) => {
      ruleRows.push([rule.id, coachId, rule.weekday || 0, json(rule)])
    })
  })
  await insertRows(
    conn,
    'INSERT INTO coach_schedule_rules (id, coach_id, weekday, payload) VALUES (?,?,?,?)',
    ruleRows
  )
  await insertRows(
    conn,
    'INSERT INTO coach_schedule_exceptions (id, coach_id, payload) VALUES (?,?,?)',
    (schedule.exceptions || []).map((row) => [row.id, row.coachId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO bookings (id, coach_id, student_id, status, start_at, payload) VALUES (?,?,?,?,?,?)',
    (schedule.bookings || []).map((row) => [
      row.id,
      row.coachId,
      row.studentId,
      row.status,
      row.startAt || 0,
      json(row)
    ])
  )
  await insertRows(
    conn,
    'INSERT INTO booking_changes (id, booking_id, status, payload) VALUES (?,?,?,?)',
    (schedule.changes || []).map((row) => [row.id, row.bookingId, row.status, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO booking_idempotency (idem_key, payload) VALUES (?,?)',
    Object.keys(schedule.idempotency || {}).map((key) => [key, json(schedule.idempotency[key])])
  )

  const training = state.training || {}
  await insertRows(
    conn,
    'INSERT INTO training_plans (id, student_id, payload) VALUES (?,?,?)',
    (training.plans || []).map((row) => [row.id, row.studentId, json(row)])
  )

  const planRevRows = []
  const planExRows = []
  const planSetRows = []
  ;(training.planRevisions || []).forEach((rev) => {
    const payload = clone(rev)
    const exercises = payload.exercises || []
    delete payload.exercises
    planRevRows.push([rev.id, rev.planId, rev.status || 'draft', json(payload)])
    exercises.forEach((ex, index) => {
      const exPayload = clone(ex)
      const sets = exPayload.sets || []
      delete exPayload.sets
      const exId = ex.id || rev.id + '_ex_' + index
      const exRowId = rev.id + ':' + exId
      planExRows.push([exRowId, exId, rev.id, ex.order != null ? ex.order : index, json(exPayload)])
      sets.forEach((set, setIndex) => {
        const setId = set.id || exId + '_set_' + setIndex
        planSetRows.push([exRowId + ':' + setId, setId, exRowId, set.setNo != null ? set.setNo : setIndex + 1, json(set)])
      })
    })
  })
  await insertRows(
    conn,
    'INSERT INTO training_plan_revisions (id, plan_id, status, payload) VALUES (?,?,?,?)',
    planRevRows
  )
  await insertRows(
    conn,
    'INSERT INTO training_plan_revision_exercises (row_id, id, revision_id, sort_order, payload) VALUES (?,?,?,?,?)',
    planExRows
  )
  await insertRows(
    conn,
    'INSERT INTO training_plan_revision_sets (row_id, id, exercise_row_id, set_no, payload) VALUES (?,?,?,?,?)',
    planSetRows
  )

  const trainingSessionRows = []
  const sessionExRows = []
  const sessionSetRows = []
  ;(training.sessions || []).forEach((session) => {
    const payload = clone(session)
    const exercises = payload.exercises || []
    delete payload.exercises
    trainingSessionRows.push([
      session.id,
      session.studentId,
      session.status || 'draft',
      session.businessDate || null,
      json(payload)
    ])
    exercises.forEach((ex, index) => {
      const exPayload = clone(ex)
      const sets = exPayload.sets || []
      delete exPayload.sets
      const exId = ex.id || session.id + '_ex_' + index
      const exRowId = session.id + ':' + exId
      sessionExRows.push([exRowId, exId, session.id, ex.order != null ? ex.order : index, json(exPayload)])
      sets.forEach((set, setIndex) => {
        const setId = set.id || exId + '_set_' + setIndex
        sessionSetRows.push([exRowId + ':' + setId, setId, exRowId, set.setNo != null ? set.setNo : setIndex + 1, json(set)])
      })
    })
  })
  await insertRows(
    conn,
    'INSERT INTO training_sessions (id, student_id, status, business_date, payload) VALUES (?,?,?,?,?)',
    trainingSessionRows
  )
  await insertRows(
    conn,
    'INSERT INTO training_session_exercises (row_id, id, session_id, sort_order, payload) VALUES (?,?,?,?,?)',
    sessionExRows
  )
  await insertRows(
    conn,
    'INSERT INTO training_session_sets (row_id, id, exercise_row_id, set_no, payload) VALUES (?,?,?,?,?)',
    sessionSetRows
  )
  await insertRows(
    conn,
    'INSERT INTO training_finalize_keys (start_key, session_id) VALUES (?,?)',
    Object.keys(training.finalizeKeys || {}).map((key) => [key, training.finalizeKeys[key]])
  )
  await insertRows(
    conn,
    'INSERT INTO training_next_plan_keys (gen_key, plan_id) VALUES (?,?)',
    Object.keys(training.nextPlanGenKeys || {}).map((key) => [key, training.nextPlanGenKeys[key]])
  )

  const diary = state.diary || {}
  await insertRows(
    conn,
    'INSERT INTO diary_daily_logs (id, student_id, local_date, payload) VALUES (?,?,?,?)',
    (diary.dailyLogs || []).map((row) => [row.id, row.studentId, row.localDate, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO diary_meals (id, student_id, local_date, payload) VALUES (?,?,?,?)',
    (diary.meals || []).map((row) => [row.id, row.studentId, row.localDate, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO diary_waters (id, student_id, local_date, payload) VALUES (?,?,?,?)',
    (diary.waters || []).map((row) => [row.id, row.studentId, row.localDate, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO diary_body_states (id, student_id, local_date, payload) VALUES (?,?,?,?)',
    (diary.bodyStates || []).map((row) => [row.id, row.studentId, row.localDate, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO diary_feedbacks (id, student_id, payload) VALUES (?,?,?)',
    (diary.feedbacks || []).map((row) => [row.id, row.studentId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO diary_day_shares (share_key, payload) VALUES (?,?)',
    Object.keys(diary.dayShares || {}).map((key) => [key, json(diary.dayShares[key])])
  )

  await insertRows(
    conn,
    'INSERT INTO body_measurement_days (user_id, local_date, payload) VALUES (?,?,?)',
    (state.bodyMeasurements || []).map((row) => [row.userId, row.date, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO body_measurement_entries (id, user_id, local_date, payload) VALUES (?,?,?,?)',
    (state.bodyMeasurementEntries || []).map((row) => [row.id, row.userId, row.date, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO body_measurement_intents (intent_key, payload) VALUES (?,?)',
    Object.keys(state.bodyMeasurementIntents || {}).map((key) => [key, json(state.bodyMeasurementIntents[key])])
  )

  if (state.exerciseCatalog) {
    await conn.query('INSERT INTO exercise_catalog_meta (id, payload) VALUES (1, ?)', [json(state.exerciseCatalog)])
  }
  await insertRows(
    conn,
    'INSERT INTO custom_exercises (id, payload) VALUES (?,?)',
    (state.customExercises || []).map((row) => [row.id, json(row)])
  )
  const favRows = []
  Object.keys((state.exerciseMeta && state.exerciseMeta.favorites) || {}).forEach((userId) => {
    ;((state.exerciseMeta.favorites[userId]) || []).forEach((exerciseId) => {
      favRows.push([userId, exerciseId])
    })
  })
  await insertRows(conn, 'INSERT INTO exercise_favorites (user_id, exercise_id) VALUES (?,?)', favRows)
  await insertRows(
    conn,
    'INSERT INTO exercise_reviews (exercise_id, payload) VALUES (?,?)',
    Object.keys((state.exerciseMeta && state.exerciseMeta.reviews) || {}).map((exerciseId) => [
      exerciseId,
      json(state.exerciseMeta.reviews[exerciseId])
    ])
  )

  const points = state.points || { accounts: [], ledger: [], rules: {} }
  await insertRows(
    conn,
    'INSERT INTO points_accounts (user_id, payload) VALUES (?,?)',
    (points.accounts || []).map((row) => [row.userId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO points_ledger (id, user_id, payload) VALUES (?,?,?)',
    (points.ledger || []).map((row) => [row.id, row.userId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO points_rules (rule_key, payload) VALUES (?,?)',
    Object.keys(points.rules || {}).map((key) => [key, json(points.rules[key])])
  )

  const achievements = state.achievements || { definitions: [], grants: [] }
  await insertRows(
    conn,
    'INSERT INTO achievement_definitions (ach_key, payload) VALUES (?,?)',
    (achievements.definitions || []).map((row) => [row.key, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO achievement_grants (id, user_id, payload) VALUES (?,?,?)',
    (achievements.grants || []).map((row) => [row.id, row.userId, json(row)])
  )

  const rewards = state.rewards || { catalog: [], orders: [] }
  await insertRows(
    conn,
    'INSERT INTO reward_catalog (sku, payload) VALUES (?,?)',
    (rewards.catalog || []).map((row) => [row.sku, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO reward_orders (id, user_id, payload) VALUES (?,?,?)',
    (rewards.orders || []).map((row) => [row.id, row.userId, json(row)])
  )

  const media = state.media || { assets: [], cleanupTasks: [] }
  await insertRows(
    conn,
    'INSERT INTO media_assets (id, owner_id, status, object_key, payload) VALUES (?,?,?,?,?)',
    (media.assets || []).map((row) => [
      row.id,
      row.ownerId,
      row.status,
      row.objectKey || null,
      json(stripMediaBlob(row))
    ])
  )
  await insertRows(
    conn,
    'INSERT INTO media_cleanup_tasks (id, media_id, payload) VALUES (?,?,?)',
    (media.cleanupTasks || []).map((row) => [row.id, row.mediaId, json(row)])
  )

  const ai = state.ai || { tasks: [], ledger: [], callbackDedup: {} }
  await insertRows(
    conn,
    'INSERT INTO ai_tasks (id, owner_id, status, payload) VALUES (?,?,?,?)',
    (ai.tasks || []).map((row) => [row.id, row.ownerId, row.status, json(stripAiTaskBlobs(row))])
  )
  await insertRows(
    conn,
    'INSERT INTO ai_callback_dedup (dedup_key, payload) VALUES (?,?)',
    Object.keys(ai.callbackDedup || {}).map((key) => [key, json(ai.callbackDedup[key])])
  )
  await insertRows(
    conn,
    'INSERT INTO kv_maps (map_name, map_key, payload) VALUES (?,?,?)',
    (ai.ledger || []).map((row, index) => ['ai_ledger', row.id || String(index), json(row)])
  )

  await insertRows(
    conn,
    'INSERT INTO posture_reports (id, student_id, payload) VALUES (?,?,?)',
    ((state.posture && state.posture.reports) || []).map((row) => [row.id, row.studentId, json(row)])
  )

  const goalRows = []
  const goalNodeRows = []
  ;((state.goals && state.goals.groups) || []).forEach((group) => {
    const payload = stripGoalBlobs(group)
    const nodes = payload.nodes || []
    delete payload.nodes
    goalRows.push([group.id, group.ownerId, json(payload)])
    nodes.forEach((node) => {
      goalNodeRows.push([group.id, node.key, json(node)])
    })
  })
  await insertRows(conn, 'INSERT INTO goal_groups (id, owner_id, payload) VALUES (?,?,?)', goalRows)
  await insertRows(
    conn,
    'INSERT INTO goal_group_nodes (group_id, node_key, payload) VALUES (?,?,?)',
    goalNodeRows
  )

  const voice = state.voice || { tasks: [], mergeLog: [] }
  await insertRows(
    conn,
    'INSERT INTO voice_tasks (id, session_id, payload) VALUES (?,?,?)',
    (voice.tasks || []).map((row) => [row.id, row.sessionId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO voice_merge_logs (id, session_id, payload) VALUES (?,?,?)',
    (voice.mergeLog || []).map((row) => [row.id, row.sessionId, json(row)])
  )

  await insertRows(
    conn,
    'INSERT INTO nutrition_prefs (user_id, payload) VALUES (?,?)',
    Object.keys(state.nutritionPrefs || {}).map((userId) => [userId, json(state.nutritionPrefs[userId])])
  )
  await insertRows(
    conn,
    'INSERT INTO consultations (id, student_id, payload) VALUES (?,?,?)',
    (state.consultations || []).map((row) => [row.id, row.studentId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO notifications (id, user_id, payload) VALUES (?,?,?)',
    (state.notifications || []).map((row) => [row.id, row.userId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO outbox (id, status, payload) VALUES (?,?,?)',
    (state.outbox || []).map((row) => [row.id, row.status || 'pending', json(row)])
  )

  const entitlements = state.entitlements || { balances: [], ledger: [], subscriptions: [] }
  await insertRows(
    conn,
    'INSERT INTO entitlement_balances (user_id, feature, payload) VALUES (?,?,?)',
    (entitlements.balances || []).map((row) => [row.userId, row.feature, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO entitlement_ledger (id, user_id, payload) VALUES (?,?,?)',
    (entitlements.ledger || []).map((row) => [row.id, row.userId, json(row)])
  )
  await insertRows(
    conn,
    'INSERT INTO subscriptions (id, user_id, payload) VALUES (?,?,?)',
    (entitlements.subscriptions || []).map((row) => [row.id, row.userId, json(row)])
  )

  const ops = state.ops || { audits: [], config: {} }
  await insertRows(
    conn,
    'INSERT INTO ops_audits (id, payload) VALUES (?,?)',
    (ops.audits || []).map((row) => [row.id, json(row)])
  )
  await conn.query('INSERT INTO ops_config (id, payload) VALUES (1, ?)', [json(ops.config || {})])

  await insertRows(
    conn,
    'INSERT INTO http_idempotency (full_key, expires_at, payload) VALUES (?,?,?)',
    Object.keys(state.idempotency || {}).map((key) => [
      key,
      (state.idempotency[key] && state.idempotency[key].expiresAt) || 0,
      json(state.idempotency[key])
    ])
  )

  await conn.query('INSERT INTO app_meta (meta_key, meta_value) VALUES (?, ?), (?, ?)', [
    'seeded',
    json(!!state.seeded),
    'schema_version',
    json(1)
  ])
  await conn.query('SET FOREIGN_KEY_CHECKS=1')
}

async function loadRows(conn, table) {
  const [rows] = await conn.query('SELECT * FROM `' + table + '`')
  return rows
}

async function loadState(conn) {
  const state = emptyState()
  const users = await loadRows(conn, 'users')
  state.users = users.map((row) => parseJson(row.payload, {}))
  state.userRoles = (await loadRows(conn, 'user_roles')).map((row) => parseJson(row.payload, {}))

  state.sessions = {}
  ;(await loadRows(conn, 'sessions')).forEach((row) => {
    state.sessions[row.token_hash] = {
      userId: row.user_id,
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
      tokenHash: row.token_hash
    }
  })

  state.invitations = (await loadRows(conn, 'coach_invitations')).map((row) => parseJson(row.payload, {}))
  state.bindings = (await loadRows(conn, 'coach_bindings')).map((row) => parseJson(row.payload, {}))
  state.friends = {
    invitations: (await loadRows(conn, 'friend_invitations')).map((row) => parseJson(row.payload, {})),
    relations: (await loadRows(conn, 'friend_relations')).map((row) => parseJson(row.payload, {})),
    comments: (await loadRows(conn, 'friend_comments')).map((row) => parseJson(row.payload, {}))
  }

  state.schedule = {
    rulesByCoach: {},
    exceptions: (await loadRows(conn, 'coach_schedule_exceptions')).map((row) => parseJson(row.payload, {})),
    bookings: (await loadRows(conn, 'bookings')).map((row) => parseJson(row.payload, {})),
    changes: (await loadRows(conn, 'booking_changes')).map((row) => parseJson(row.payload, {})),
    idempotency: {}
  }
  ;(await loadRows(conn, 'coach_schedule_packs')).forEach((row) => {
    const pack = parseJson(row.payload, {})
    state.schedule.rulesByCoach[row.coach_id] = {
      baseRevision: row.base_revision,
      rules: []
    }
    if (pack.baseRevision != null) state.schedule.rulesByCoach[row.coach_id].baseRevision = pack.baseRevision
  })
  ;(await loadRows(conn, 'coach_schedule_rules')).forEach((row) => {
    const rule = parseJson(row.payload, {})
    if (!state.schedule.rulesByCoach[row.coach_id]) {
      state.schedule.rulesByCoach[row.coach_id] = { baseRevision: 1, rules: [] }
    }
    state.schedule.rulesByCoach[row.coach_id].rules.push(rule)
  })
  ;(await loadRows(conn, 'booking_idempotency')).forEach((row) => {
    state.schedule.idempotency[row.idem_key] = parseJson(row.payload, {})
  })

  const planExercises = await loadRows(conn, 'training_plan_revision_exercises')
  const planSets = await loadRows(conn, 'training_plan_revision_sets')
  const setsByPlanEx = {}
  planSets.forEach((row) => {
    if (!setsByPlanEx[row.exercise_row_id]) setsByPlanEx[row.exercise_row_id] = []
    setsByPlanEx[row.exercise_row_id].push(parseJson(row.payload, {}))
  })
  const exByRevision = {}
  planExercises
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .forEach((row) => {
      const ex = parseJson(row.payload, {})
      ex.sets = setsByPlanEx[row.row_id] || []
      if (!exByRevision[row.revision_id]) exByRevision[row.revision_id] = []
      exByRevision[row.revision_id].push(ex)
    })

  const sessionExercises = await loadRows(conn, 'training_session_exercises')
  const sessionSets = await loadRows(conn, 'training_session_sets')
  const setsBySessionEx = {}
  sessionSets.forEach((row) => {
    if (!setsBySessionEx[row.exercise_row_id]) setsBySessionEx[row.exercise_row_id] = []
    setsBySessionEx[row.exercise_row_id].push(parseJson(row.payload, {}))
  })
  const exBySession = {}
  sessionExercises
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .forEach((row) => {
      const ex = parseJson(row.payload, {})
      ex.sets = setsBySessionEx[row.row_id] || []
      if (!exBySession[row.session_id]) exBySession[row.session_id] = []
      exBySession[row.session_id].push(ex)
    })

  state.training = {
    plans: (await loadRows(conn, 'training_plans')).map((row) => parseJson(row.payload, {})),
    planRevisions: (await loadRows(conn, 'training_plan_revisions')).map((row) => {
      const rev = parseJson(row.payload, {})
      rev.exercises = exByRevision[row.id] || []
      return rev
    }),
    sessions: (await loadRows(conn, 'training_sessions')).map((row) => {
      const session = parseJson(row.payload, {})
      session.exercises = exBySession[row.id] || []
      return session
    }),
    finalizeKeys: {},
    nextPlanGenKeys: {}
  }
  ;(await loadRows(conn, 'training_finalize_keys')).forEach((row) => {
    state.training.finalizeKeys[row.start_key] = row.session_id
  })
  ;(await loadRows(conn, 'training_next_plan_keys')).forEach((row) => {
    state.training.nextPlanGenKeys[row.gen_key] = row.plan_id
  })

  state.diary = {
    dailyLogs: (await loadRows(conn, 'diary_daily_logs')).map((row) => parseJson(row.payload, {})),
    meals: (await loadRows(conn, 'diary_meals')).map((row) => parseJson(row.payload, {})),
    waters: (await loadRows(conn, 'diary_waters')).map((row) => parseJson(row.payload, {})),
    bodyStates: (await loadRows(conn, 'diary_body_states')).map((row) => parseJson(row.payload, {})),
    feedbacks: (await loadRows(conn, 'diary_feedbacks')).map((row) => parseJson(row.payload, {})),
    dayShares: {}
  }
  ;(await loadRows(conn, 'diary_day_shares')).forEach((row) => {
    state.diary.dayShares[row.share_key] = parseJson(row.payload, {})
  })

  state.bodyMeasurements = (await loadRows(conn, 'body_measurement_days')).map((row) => parseJson(row.payload, {}))
  state.bodyMeasurementEntries = (await loadRows(conn, 'body_measurement_entries')).map((row) =>
    parseJson(row.payload, {})
  )
  state.bodyMeasurementIntents = {}
  ;(await loadRows(conn, 'body_measurement_intents')).forEach((row) => {
    state.bodyMeasurementIntents[row.intent_key] = parseJson(row.payload, {})
  })

  const catalogMeta = await loadRows(conn, 'exercise_catalog_meta')
  if (catalogMeta[0]) state.exerciseCatalog = parseJson(catalogMeta[0].payload, {})
  state.customExercises = (await loadRows(conn, 'custom_exercises')).map((row) => parseJson(row.payload, {}))
  state.exerciseMeta = { favorites: {}, reviews: {} }
  ;(await loadRows(conn, 'exercise_favorites')).forEach((row) => {
    if (!state.exerciseMeta.favorites[row.user_id]) state.exerciseMeta.favorites[row.user_id] = []
    state.exerciseMeta.favorites[row.user_id].push(row.exercise_id)
  })
  ;(await loadRows(conn, 'exercise_reviews')).forEach((row) => {
    state.exerciseMeta.reviews[row.exercise_id] = parseJson(row.payload, {})
  })

  const pointAccounts = await loadRows(conn, 'points_accounts')
  const pointLedger = await loadRows(conn, 'points_ledger')
  const pointRules = await loadRows(conn, 'points_rules')
  if (pointAccounts.length || pointLedger.length || pointRules.length) {
    state.points = { accounts: [], ledger: [], rules: {} }
    state.points.accounts = pointAccounts.map((row) => parseJson(row.payload, {}))
    state.points.ledger = pointLedger.map((row) => parseJson(row.payload, {}))
    pointRules.forEach((row) => {
      state.points.rules[row.rule_key] = parseJson(row.payload, {})
    })
  }

  const achDefs = await loadRows(conn, 'achievement_definitions')
  const achGrants = await loadRows(conn, 'achievement_grants')
  if (achDefs.length || achGrants.length) {
    state.achievements = {
      definitions: achDefs.map((row) => parseJson(row.payload, {})),
      grants: achGrants.map((row) => parseJson(row.payload, {}))
    }
  }

  const rewardCatalog = await loadRows(conn, 'reward_catalog')
  const rewardOrders = await loadRows(conn, 'reward_orders')
  if (rewardCatalog.length || rewardOrders.length) {
    state.rewards = {
      catalog: rewardCatalog.map((row) => parseJson(row.payload, {})),
      orders: rewardOrders.map((row) => parseJson(row.payload, {}))
    }
  }

  state.media = {
    assets: (await loadRows(conn, 'media_assets')).map((row) => parseJson(row.payload, {})),
    cleanupTasks: (await loadRows(conn, 'media_cleanup_tasks')).map((row) => parseJson(row.payload, {}))
  }
  state.ai = {
    tasks: (await loadRows(conn, 'ai_tasks')).map((row) => parseJson(row.payload, {})),
    ledger: [],
    callbackDedup: {}
  }
  ;(await loadRows(conn, 'ai_callback_dedup')).forEach((row) => {
    state.ai.callbackDedup[row.dedup_key] = parseJson(row.payload, null)
  })
  ;(await loadRows(conn, 'kv_maps'))
    .filter((row) => row.map_name === 'ai_ledger')
    .forEach((row) => {
      state.ai.ledger.push(parseJson(row.payload, {}))
    })

  state.posture = {
    reports: (await loadRows(conn, 'posture_reports')).map((row) => parseJson(row.payload, {}))
  }

  const goalNodes = await loadRows(conn, 'goal_group_nodes')
  const nodesByGroup = {}
  goalNodes.forEach((row) => {
    if (!nodesByGroup[row.group_id]) nodesByGroup[row.group_id] = []
    nodesByGroup[row.group_id].push(parseJson(row.payload, {}))
  })
  state.goals = {
    groups: (await loadRows(conn, 'goal_groups')).map((row) => {
      const group = parseJson(row.payload, {})
      group.nodes = nodesByGroup[row.id] || []
      return group
    })
  }

  state.voice = {
    tasks: (await loadRows(conn, 'voice_tasks')).map((row) => parseJson(row.payload, {})),
    mergeLog: (await loadRows(conn, 'voice_merge_logs')).map((row) => parseJson(row.payload, {}))
  }
  state.nutritionPrefs = {}
  ;(await loadRows(conn, 'nutrition_prefs')).forEach((row) => {
    state.nutritionPrefs[row.user_id] = parseJson(row.payload, {})
  })
  state.consultations = (await loadRows(conn, 'consultations')).map((row) => parseJson(row.payload, {}))
  state.notifications = (await loadRows(conn, 'notifications')).map((row) => parseJson(row.payload, {}))
  state.outbox = (await loadRows(conn, 'outbox')).map((row) => parseJson(row.payload, {}))
  state.entitlements = {
    balances: (await loadRows(conn, 'entitlement_balances')).map((row) => parseJson(row.payload, {})),
    ledger: (await loadRows(conn, 'entitlement_ledger')).map((row) => parseJson(row.payload, {})),
    subscriptions: (await loadRows(conn, 'subscriptions')).map((row) => parseJson(row.payload, {}))
  }
  const opsConfig = await loadRows(conn, 'ops_config')
  state.ops = {
    audits: (await loadRows(conn, 'ops_audits')).map((row) => parseJson(row.payload, {})),
    config: opsConfig[0] ? parseJson(opsConfig[0].payload, {}) : {}
  }
  state.idempotency = {}
  ;(await loadRows(conn, 'http_idempotency')).forEach((row) => {
    state.idempotency[row.full_key] = parseJson(row.payload, {})
  })

  const meta = await loadRows(conn, 'app_meta')
  const seeded = meta.find((row) => row.meta_key === 'seeded')
  state.seeded = seeded ? !!parseJson(seeded.meta_value, false) : false
  return state
}

module.exports = { saveState, loadState, TABLES }
