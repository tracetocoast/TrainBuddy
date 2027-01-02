const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { createTestApp } = require('./helpers')

describe('coach reviews the student session instead of a separate sheet', () => {
  let ctx, coach, student, other

  before(async () => {
    ctx = await createTestApp()
    coach = await ctx.login('coach_approved')
    student = await ctx.login('student_only')
    other = await ctx.login('coach_b')
    await ctx.bindStudent(student.sessionToken, { workout_self: true })
  })
  after(async () => { await ctx.cleanup() })

  it('lets the bound coach correct a completed set and publish the comment', async () => {
    const created = await ctx.request('POST', '/api/v1/sessions', {
      token: student.sessionToken,
      body: { source_type: 'manual' },
      headers: { 'Idempotency-Key': 'student_today' }
    })
    assert.equal(created.status, 200)
    const sid = created.body.data.session_id
    const added = await ctx.request('POST', '/api/v1/sessions/' + sid + '/exercises', {
      token: student.sessionToken,
      body: { name: '杠铃全深蹲', sets: 1, reps: 8, weight: 40 }
    })
    const setId = added.body.data.exercises[0].sets[0].id
    const done = await ctx.request('PATCH', '/api/v1/sessions/' + sid + '/sets/' + setId, {
      token: student.sessionToken,
      body: { state: 'done', actualWeight: 40, actualReps: 8 }
    })
    assert.equal(done.status, 200)
    const finished = await ctx.request('POST', '/api/v1/sessions/' + sid + '/finalize', {
      token: student.sessionToken,
      body: { share: true, completion_key: sid + ':student' },
      headers: { 'Idempotency-Key': sid + ':student' }
    })
    assert.equal(finished.status, 200)

    const listed = await ctx.request('GET', '/api/v1/sessions?student_id=u_stu_001&status=completed,in_progress', {
      token: coach.sessionToken
    })
    assert.equal(listed.status, 200)
    assert.ok((listed.body.data || []).some((row) => row.session_id === sid))

    const corrected = await ctx.request('PATCH', '/api/v1/sessions/' + sid + '/sets/' + setId, {
      token: coach.sessionToken,
      body: { actualWeight: 42.5, actualReps: 8 }
    })
    assert.equal(corrected.status, 200)
    assert.equal(corrected.body.data.exercises[0].sets[0].actualWeight, 42.5)
    assert.equal(corrected.body.data.status, 'completed')

    const denied = await ctx.request('PATCH', '/api/v1/sessions/' + sid + '/sets/' + setId, {
      token: other.sessionToken,
      body: { actualWeight: 10, actualReps: 1 }
    })
    assert.equal(denied.status, 403)

    const review = await ctx.request('POST', '/api/v1/sessions/' + sid + '/coach-review', {
      token: coach.sessionToken,
      body: { publicNote: '深度再稳一点', privateNote: '下次先热身' },
      headers: { 'Idempotency-Key': 'review_' + sid }
    })
    assert.equal(review.status, 200)
    assert.equal(review.body.data.public_note, '深度再稳一点')
    assert.ok(review.body.data.shared_at)
    assert.ok(review.body.data.coach_reviewed_at)

    const seen = await ctx.request('GET', '/api/v1/sessions/' + sid, { token: student.sessionToken })
    assert.equal(seen.body.data.public_note, '深度再稳一点')
    assert.equal(seen.body.data.private_note, undefined)
    assert.equal(seen.body.data.exercises[0].sets[0].actualWeight, 42.5)

    const diary = await ctx.request('GET', '/api/v1/daily-logs?date=' + ctx.time.todayKey(), {
      token: student.sessionToken
    })
    assert.equal(diary.status, 200)
    assert.equal(diary.body.data.coachNotes.length, 1)
    assert.equal(diary.body.data.coachNotes[0].sessionId, sid)
    assert.equal(diary.body.data.coachNotes[0].publicNote, '深度再稳一点')
    assert.equal(JSON.stringify(diary.body.data).includes('下次先热身'), false)
  })
})