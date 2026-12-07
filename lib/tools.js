/**
 * The nine `eo_*` model tools.
 *
 * Every tool is a thin adapter over {@link EarthOnlineService}: it validates
 * the wire shape, calls one service method, and returns a compact canonical
 * value. Rules are never re-implemented here, so a tool cannot disagree with
 * the web panel about what a reading or a net RP delta is.
 */

import { DomainError } from './domain.js'

/**
 * Render one canonical value as plain text for the model.
 * @param {unknown} value - the canonical tool value.
 * @returns {Array<{ type: 'text', text: string }>} model-facing content.
 */
function asText(value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

/**
 * Report a domain refusal as a tool failure the model can act on.
 * @param {unknown} error - the thrown value.
 * @returns {never} always throws.
 */
function rethrow(error) {
  if (error instanceof DomainError) {
    const wrapped = new Error(`${error.code}: ${error.message}`)
    wrapped.code = error.code
    throw wrapped
  }
  throw error
}

/**
 * Wrap a service call so domain refusals surface with their code.
 * @template T
 * @param {() => T} operation - the call.
 * @returns {T} its result.
 */
function guard(operation) {
  try {
    return operation()
  } catch (error) {
    rethrow(error)
  }
}

/** Shared reading parameters, one entry per dimension. */
const readingParameters = {
  hp: { type: 'number', description: 'Body, 1-10 in 0.5 steps. Omit when the player did not report it; never send 0.' },
  mp: { type: 'number', description: 'Energy, 1-10 in 0.5 steps. Omit when unreported.' },
  soul: { type: 'number', description: 'Life satisfaction, 1-10 in 0.5 steps. Omit when unreported.' },
  focus: { type: 'number', description: 'Focus, 1-10 in 0.5 steps. Omit when unreported.' },
  will: { type: 'number', description: 'Drive to act, 1-10 in 0.5 steps. Omit when unreported.' },
}

/**
 * Build every tool definition bound to one service.
 *
 * A writing tool calls `onMutate` after its write succeeds so an open panel can
 * refresh; a read-only tool never calls it, because a read that triggered a
 * refresh would make every startup look like a change.
 *
 * @param {import('./service.js').EarthOnlineService} service - the use-case service.
 * @param {{ onMutate?: (meta: { reason: string, localDate?: string | null }) => void }} [options] - mutation notice.
 * @returns {Array<Record<string, unknown>>} tool definitions for `ctx.tools.register`.
 */
export function buildTools(service, options = {}) {
  const notify = (reason, localDate) => {
    try {
      options.onMutate?.({ reason, localDate: localDate ?? null })
    } catch {
      // A panel subscriber must never fail the write that already committed.
    }
  }

  return [
    {
      name: 'eo_get_startup_brief',
      description: 'Read today\'s position, readings, labelled baseline, RP totals, season lines, and pending upgrade count. Read-only: it writes nothing. Use it for a startup check-in before asking about readings.',
      parameters: {},
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute() {
        return service.startupBrief()
      },
    },
    {
      name: 'eo_log_checkin',
      description: 'Store the readings and plan the player just gave, in one write. Unreported dimensions stay blank. Records no RP.',
      parameters: {
        readings: {
          type: 'object',
          description: 'Only the dimensions the player actually reported. Omitted dimensions stay blank.',
          properties: readingParameters,
          additionalProperties: false,
        },
        energyMode: { type: 'string', enum: ['low', 'standard', 'high', 'emergency'], description: 'Energy axis. Independent of the life axis.' },
        lifeMode: { type: 'string', enum: ['action', 'life', 'recovery'], description: 'Life axis. A high-energy day may still be a pure life day.' },
        todayPlan: { type: 'string', description: 'What the player chose to do, in their words. Never assign a task they did not accept.' },
        wrapUpCondition: { type: 'string', description: 'What "done enough for today" means, in the player\'s words.' },
        wrapUpDone: { type: 'boolean', description: 'Whether the wrap-up condition is met.' },
        oneSentenceLog: { type: 'string', description: 'One sentence about the day, only if the player said it.' },
        localDate: { type: 'string', description: 'YYYY-MM-DD. Defaults to today in the configured zone.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        const result = guard(() => service.logCheckin(args ?? {}))
        notify('checkin', result.localDate)
        return result
      },
    },
    {
      name: 'eo_record_event',
      description: 'Record one event: an action, a piece of feedback, an outcome, or a life experience. When sourceKey and rpTier are given, RP is netted against that thread\'s best tier so repeated reports do not pay twice.',
      parameters: {
        summary: { type: 'string', required: true, description: 'One factual line. Say what happened, not what it means.' },
        eventType: { type: 'string', enum: ['practice', 'capability_evidence', 'result_feedback', 'maintenance_recovery'], description: 'Practice proves effort; only capability evidence can back a level change.' },
        independenceLevel: { type: 'string', enum: ['independent', 'guided', 'ai_assisted', 'na'], description: 'How independently it was done.' },
        feedbackLayer: { type: 'string', enum: ['action', 'feedback', 'outcome'], description: 'Kept separate: action is effort, feedback is a real response, outcome is a real consequence.' },
        sourceKey: { type: 'string', description: 'The real-world thread, such as "job-search:acme". Same thread, same key.' },
        rpTier: { type: 'number', enum: [0, 1, 5, 10], description: '0 none, 1 useful input, 5 external action, 10 real-world outcome.' },
        evidenceRef: { type: 'string', description: 'Where the evidence lives, such as a path or a link.' },
        localDate: { type: 'string', description: 'YYYY-MM-DD. Defaults to today.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        const result = guard(() => service.recordEvent(args ?? {}))
        notify('event', result.event.localDate)
        return result
      },
    },
    {
      name: 'eo_settle_day',
      description: 'Close the day: keep the three feedback layers apart, store the one-sentence log, and propose skill upgrades as candidates. It never changes a skill level.',
      parameters: {
        oneSentenceLog: { type: 'string', description: 'One sentence for the day.' },
        healingNotes: { type: 'string', description: 'What restored the player today.' },
        drainingNotes: { type: 'string', description: 'What drained the player today.' },
        bossNotes: { type: 'string', description: 'Any recurring obstacle worth naming.' },
        wrapUpDone: { type: 'boolean', description: 'Whether the wrap-up condition was met.' },
        events: {
          type: 'array',
          description: 'Events to record as part of the settlement, in the same shape as eo_record_event.',
          items: { type: 'object' },
        },
        skillCandidates: {
          type: 'array',
          description: 'Proposed upgrades. Each becomes a pending candidate; the level moves only after the player confirms it in a review.',
          items: {
            type: 'object',
            properties: {
              nodeId: { type: 'string', required: true, description: 'Existing skill node id.' },
              proposedLevel: { type: 'number', required: true, description: 'Exactly one level above the current one.' },
              evidenceSummary: { type: 'string', required: true, description: 'The concrete evidence, not a feeling.' },
            },
            additionalProperties: false,
          },
        },
        revisions: {
          type: 'object',
          description: 'Explicit reading corrections from the player. Only use when they revise a number.',
          properties: readingParameters,
          additionalProperties: false,
        },
        localDate: { type: 'string', description: 'YYYY-MM-DD. Defaults to today.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        const result = guard(() => service.settleDay(args ?? {}))
        notify('settle', result.settled.localDate)
        return result
      },
    },
    {
      name: 'eo_upsert_skill_node',
      description: 'Create a skill node, or rename one and set its next acceptance criterion. It never raises an existing level: a level change must go through a candidate the player confirms.',
      parameters: {
        id: { type: 'string', required: true, description: 'Stable node id, such as "ship-one-tool".' },
        treeKey: {
          type: 'string',
          description: 'One of survival, cognition, creation, connection, resource, inner. Required when creating; an existing node keeps its tree.',
        },
        nodeName: { type: 'string', description: 'Readable node name. Required when creating.' },
        level: {
          type: 'number',
          description: 'Startup level for a new node: -1 (baseline only) or 0. Never use it to raise an existing node.',
        },
        nextCriteria: { type: 'string', description: 'What would have to be true to reach the next level.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        const result = guard(() => service.upsertSkillNode(args ?? {}))
        notify('skill-node', result.node?.updatedAt ?? null)
        return result
      },
    },
    {
      name: 'eo_get_weekly_review_draft',
      description: 'Lay out the week\'s facts: per-day readings with blanks preserved, computed means, the RP ledger, and pending candidates. Read-only. End by asking the player for their own one or two lessons.',
      parameters: {
        weekCode: { type: 'string', description: 'YYYY-Www. Defaults to the current week.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        return guard(() => service.weeklyReviewDraft(args ?? {}))
      },
    },
    {
      name: 'eo_confirm_weekly_review',
      description: 'Store the review, with the player\'s takeaways recorded verbatim. Approve or reject only the candidates the player explicitly names.',
      parameters: {
        weekCode: { type: 'string', description: 'YYYY-Www. Defaults to the current week.' },
        verbatimTakeaways: {
          type: 'array',
          description: 'The player\'s own sentences about what they learned, word for word. Do not rewrite, shorten, or translate them.',
          items: { type: 'string' },
        },
        nextTweaks: { type: 'array', description: 'One to three light adjustments for next week.', items: { type: 'string' } },
        factsSummary: { type: 'string', description: 'A short factual summary of the week.' },
        decisions: {
          type: 'object',
          description: 'Explicit candidate decisions. Omit entirely when the player decided nothing.',
          properties: {
            approvals: { type: 'array', description: 'Candidate ids the player confirmed.', items: { type: 'string' } },
            rejections: { type: 'array', description: 'Candidate ids the player declined.', items: { type: 'string' } },
          },
          additionalProperties: false,
        },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        const result = guard(() => service.confirmWeeklyReview(args ?? {}))
        notify('weekly-review', result.weekCode)
        return result
      },
    },
    {
      name: 'eo_manage_season',
      description: 'Declare a new season or close the current one. Each season keeps its own RP ledger; a new season starts from zero.',
      parameters: {
        action: { type: 'string', required: true, enum: ['start', 'close'], description: 'Start a new season or close one.' },
        seasonCode: { type: 'string', description: 'Season code such as S08. Required for both actions.' },
        name: { type: 'string', description: 'Season name.' },
        theme: { type: 'string', description: 'The season theme.' },
        startDate: { type: 'string', description: 'YYYY-MM-DD.' },
        endDate: { type: 'string', description: 'YYYY-MM-DD.' },
        mainLines: { type: 'array', description: 'The two or three main lines for the season.', items: { type: 'string' } },
        summary: { type: 'string', description: 'Closing summary, for the close action.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        const input = args ?? {}
        const result = guard(() => (input.action === 'close'
          ? service.closeSeason(input)
          : service.startSeason(input)))
        notify('season', typeof input.seasonCode === 'string' ? input.seasonCode : null)
        return result
      },
    },
    {
      name: 'eo_lost_mode',
      description: 'Triage for feeling stuck: the season lines plus the last three days. Read-only. If the player is tired, suggest recovery; otherwise offer exactly one 30-minute action.',
      parameters: {},
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute() {
        return guard(() => service.lostModeBrief())
      },
    },
    {
      name: 'eo_render_camp_snapshot',
      description: 'Export a single-file HTML snapshot of the camp board for archiving or sharing. Returns the written path; the HTML itself is never printed into the conversation.',
      parameters: {
        outputPath: { type: 'string', description: 'Absolute path for the HTML file. Defaults to the configured export directory.' },
      },
      output: { schema: { type: 'object' }, render: (_args, value) => asText(value) },
      async execute(args) {
        return guard(() => service.renderSnapshot(args ?? {}))
      },
    },
  ]
}
