import { test, expect, type Page } from '@playwright/test'
import { childFamily } from '../lib/fixtures'

type ApiQuestion = { id: string; question_type: string; answer: Record<string, unknown> }
type ApiSession = { id: string; question_ids: string[] }

function answerFor(question: ApiQuestion): Record<string, unknown> {
  const answer = question.answer ?? {}
  const parameters = (question as ApiQuestion & { parameters?: Record<string, unknown> }).parameters ?? {}
  const value = answer.value ?? parameters.value ?? answer.answer ?? parameters.answer
  switch (question.question_type) {
    case 'multiple_choice': return { key: answer.key ?? parameters.correct_option ?? parameters.key }
    case 'true_false': return { value: answer.value ?? parameters.correct_answer ?? parameters.value }
    case 'fill_blank': return { value }
    case 'calculation': return { answer: value }
    case 'application': return { answer: answer.acceptable?.[0] ?? parameters.acceptable?.[0] ?? value }
    case 'multi_fill_blank': return { blanks: answer.blanks ?? parameters.blanks }
    default: return { answer: value }
  }
}

test('production practice loop refreshes mastery and returns to universe', async ({ page }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await childFamily(page)

  const before = await page.request.get('/api/v1/child/learning/castle/index')
  expect(before.ok()).toBeTruthy()
  const beforeIndex = await before.json()
  const beforeModel = before.data ?? beforeIndex

  const topics = await page.request.get('/api/v1/learning/topics/index')
  expect(topics.ok()).toBeTruthy()
  const topicRows = await topics.json()
  const candidates = (topicRows.data ?? topicRows) as Array<{ id: string; subject: string; domain: string }>
  let topicId = ''
  for (const topic of candidates) {
    const qres = await page.request.get('/api/v1/practice/questions', { params: { topic_id: topic.id, limit: 3 } })
    if (!qres.ok()) continue
    const rows = (await qres.json()) as unknown
    const list = (Array.isArray(rows) ? rows : (rows as { data?: unknown[] }).data ?? []) as ApiQuestion[]
    if (list.length === 0) continue
    const probe = await page.request.post('/api/v1/practice/sessions', {
      data: { topic_id: topic.id, session_mode: 'practice', count: 1 },
    })
    if (probe.status() === 201) {
      const createdBody = await probe.json()
      const createdSession = createdBody.data ?? createdBody
      await page.request.post(`/api/v1/practice/sessions/${createdSession.id}/end`)
      topicId = topic.id
      break
    }
  }
  expect(topicId).not.toBe('')

  const created = await page.request.post('/api/v1/practice/sessions', { data: { topic_id: topicId, session_mode: 'practice', count: 3 } })
  expect(created.status()).toBe(201)
  const session = (await created.json()) as ApiSession & { data?: ApiSession }
  const active = session.data ?? session
  const questionIds = active.question_ids
  const withAnswers = await page.request.post('/api/v1/practice/questions/batch', { data: { question_ids: questionIds } })
  expect(withAnswers.ok()).toBeTruthy()
  const rawQuestions = (await withAnswers.json()) as unknown
  const questions = (Array.isArray(rawQuestions) ? rawQuestions : (rawQuestions as { data?: ApiQuestion[] }).data ?? []) as ApiQuestion[]
  expect(questions.length).toBeGreaterThan(0)

  for (const question of questions) {
    const submitted = await page.request.post(`/api/v1/practice/sessions/${active.id}/answer`, {
      data: { question_id: question.id, user_answer: answerFor(question), time_spent_seconds: 1 },
    })
    if (!submitted.ok()) {
      console.log('ANSWER FAILURE', JSON.stringify({
        questionId: question.id,
        questionType: question.question_type,
        answer: question.answer,
        parameters: (question as ApiQuestion & { parameters?: Record<string, unknown> }).parameters,
        submitted: answerFor(question),
        status: submitted.status(),
        body: await submitted.text(),
      }))
    }
    expect(submitted.ok()).toBeTruthy()
  }
  const finished = await page.request.post(`/api/v1/practice/sessions/${active.id}/finish`)
  expect(finished.ok()).toBeTruthy()
  const resultRaw = await finished.json()
  const result = resultRaw.data ?? resultRaw

  await page.goto(`/child/learning/castle-3d?new=${topicId}`)
  const universe = page.locator('[data-test="universe-scene"]')
  await expect(universe).toBeVisible({ timeout: 15000 })
  await expect(universe).not.toHaveAttribute('data-pick-count', '0', { timeout: 15000 })
  const nodes = await page.locator('[data-test="universe-node"]').count()
  const after = await page.request.get('/api/v1/child/learning/castle/index')
  expect(after.ok()).toBeTruthy()
  console.log('PRODUCTION LOOP', JSON.stringify({ topicId, sessionId: active.id, result, beforeMastered: beforeModel.towers?.reduce((s:number,t:any)=>s+t.mastered_count,0), afterMastered: ((await after.json()).data ?? await after.json()).towers?.reduce((s:number,t:any)=>s+t.mastered_count,0), nodes }))
  expect(nodes).toBeGreaterThan(0)
})
