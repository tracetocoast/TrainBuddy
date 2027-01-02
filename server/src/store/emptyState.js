function emptyState() {
  return {
    users: [],
    userRoles: [],
    sessions: {},
    invitations: [],
    bindings: [],
    friends: { invitations: [], relations: [], comments: [] },
    schedule: {
      rulesByCoach: {},
      exceptions: [],
      bookings: [],
      changes: [],
      idempotency: {}
    },
    training: {
      plans: [],
      planRevisions: [],
      sessions: [],
      finalizeKeys: {},
      nextPlanGenKeys: {}
    },
    diary: {
      dailyLogs: [],
      meals: [],
      waters: [],
      bodyStates: [],
      feedbacks: [],
      dayShares: {}
    },
    notifications: [],
    voice: { tasks: [], mergeLog: [] },
    media: { assets: [], cleanupTasks: [] },
    ai: { tasks: [], ledger: [], callbackDedup: {} },
    posture: { reports: [] },
    goals: { groups: [] },
    consultations: [],
    nutritionPrefs: {},
    entitlements: {
      balances: [],
      ledger: [],
      subscriptions: []
    },
    outbox: [],
    ops: { audits: [], config: {} },
    idempotency: {},
    exerciseMeta: { favorites: {}, reviews: {} },
    customExercises: [],
    bodyMeasurements: [],
    bodyMeasurementEntries: [],
    bodyMeasurementIntents: {},
    seeded: false
  }
}

module.exports = { emptyState }
