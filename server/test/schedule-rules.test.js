const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { createTestApp } = require('./helpers')
const time = require('../src/lib/time')

describe('coach schedule rules editor', () => {
  let ctx
  before(async () => {
    ctx = await createTestApp()
    await ctx.ready
  })
  after(async () => {
    if (ctx) await ctx.cleanup()
  })

  it('rejects overlapping weekly windows and keeps existing bookings when rules change', async () => {
    const coach = await ctx.login('coach_approved')
    const student = await ctx.login('student_only')
    await ctx.bindStudent(student.sessionToken)
    const current = await ctx.request('GET', '/api/v1/coaches/coach_001/availability', { token: coach.sessionToken })
    assert.equal(current.status, 200)

    const overlap = await ctx.request('PATCH', '/api/v1/coaches/coach_001/availability', {
      token: coach.sessionToken,
      headers: { 'Idempotency-Key': 'rules_overlap_' + Date.now() },
      body: {
        base_revision: current.body.data.base_revision,
        rules: [
          { weekday: 1, startLocal: '09:00', endLocal: '12:00', durationMin: 60, bufferMin: 0, location: '私教工作室', courseTypeId: 'private_strength_60' },
          { weekday: 1, startLocal: '11:00', endLocal: '14:00', durationMin: 60, bufferMin: 0, location: '私教工作室', courseTypeId: 'private_strength_60' }
        ]
      }
    })
    assert.equal(overlap.status, 422)

    const slot = await ctx.findOpenSlot(student.sessionToken, 'coach_001')
    const booked = await ctx.request('POST', '/api/v1/bookings', {
      token: student.sessionToken,
      headers: { 'Idempotency-Key': 'rules_book_' + Date.now() },
      body: {
        coach_id: 'coach_001',
        start_at: slot.startAt,
        course_type_id: slot.courseTypeId,
        accepted_rules_version: ctx.config.schedule.rulesVersion
      }
    })
    assert.equal(booked.status, 200)
    const bookingId = booked.body.data.booking_id

    const preview = await ctx.request('POST', '/api/v1/coaches/coach_001/availability/preview', {
      token: coach.sessionToken,
      body: { rules: [] }
    })
    assert.equal(preview.status, 200)
    assert.ok((preview.body.data.conflicts || []).some((row) => row.booking_id === bookingId))

    const saved = await ctx.request('PATCH', '/api/v1/coaches/coach_001/availability', {
      token: coach.sessionToken,
      headers: { 'Idempotency-Key': 'rules_save_' + Date.now() },
      body: {
        base_revision: current.body.data.base_revision,
        rules: [
          { weekday: 2, startLocal: '10:00', endLocal: '12:00', durationMin: 60, bufferMin: 0, location: '私教工作室', courseTypeId: 'private_strength_60' }
        ]
      }
    })
    assert.equal(saved.status, 200)

    const kept = await ctx.request('GET', '/api/v1/bookings/' + bookingId, { token: coach.sessionToken })
    assert.equal(kept.status, 200)
    assert.equal(kept.body.data.status, 'pending')
  })

  it('lets the coach add and delete a date exception', async () => {
    const coach = await ctx.login('coach_approved')
    const student = await ctx.login('student_only')
    const tomorrow = time.addDays(time.todayKey(), 1)
    const created = await ctx.request('POST', '/api/v1/coaches/coach_001/exceptions', {
      token: coach.sessionToken,
      body: {
        startAt: time.shanghaiLocalToMs(tomorrow, '09:00'),
        endAt: time.shanghaiLocalToMs(tomorrow, '12:00'),
        type: 'closed',
        reason: '临时休息'
      }
    })
    assert.equal(created.status, 200)
    const exceptionId = created.body.data.id

    const denied = await ctx.request('DELETE', '/api/v1/coaches/coach_001/exceptions/' + exceptionId, {
      token: student.sessionToken
    })
    assert.equal(denied.status, 403)

    const removed = await ctx.request('DELETE', '/api/v1/coaches/coach_001/exceptions/' + exceptionId, {
      token: coach.sessionToken
    })
    assert.equal(removed.status, 200)

    const listed = await ctx.request('GET', '/api/v1/coaches/coach_001/availability', { token: coach.sessionToken })
    assert.equal((listed.body.data.exceptions || []).some((row) => row.id === exceptionId), false)
  })
})
