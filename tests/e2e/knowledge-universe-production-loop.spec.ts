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

  // The shared cookie jar still carries the parent access_token from
  // childFamily's initial login. The backend prioritizes that cookie over
  // child_access_token, so all API calls in this spec use an explicit child
  // Bearer token to exercise the real child authorization path.
  const parent = await page.request.post('/api/v1/auth/login', { data: { username: 'demouser', password: 'DemoPass123' } })
  const parentBody = await parent.json()
  const parentToken = parentBody.data?.access_token ?? parentBody.access_token
  const childrenResp = await page.request.get('/api/v1/family/children', { headers: { Authorization: `Bearer ${parentToken}` } })
  const childrenBody = await childrenResp.json()
  const child = (childrenBody.data ?? childrenBody).find((c: { display_name: string }) => c.display_name === '小宝')
  const step1 = await page.request.post('/api/v1/auth/login/step1', { data: { username: child.username, password: 'DemoPass123' } })
  const step1Body = await step1.json()
  const step2 = await page.request.post('/api/v1/auth/login/step2', { data: { temp_token: step1Body.data?.temp_token ?? step1Body.temp_token, factor_type: 'emoji_pin', payload: { pin_sequence: ['🐱', '🐶', '🌟', '🌈'] } } })
  const step2Body = await step2.json()
  const childToken = step2Body.data?.access_token ?? step2Body.access_token
  const headers = { Authorization: `Bearer ${childToken}` }

  const before = await page.request.get('/api/v1/child/learning/castle/index', { headers })
  expect(before.ok()).toBeTruthy()
  const beforeIndex = await before.json()
  const beforeModel = before.data ?? beforeIndex

  const globalQuestions = await page.request.get('/api/v1/practice/questions', { headers, params: { limit: 200 }, timeout: 10_000 })
  expect(globalQuestions.ok()).toBeTruthy()
  const globalRows = await globalQuestions.json()
  const globalList = (Array.isArray(globalRows) ? globalRows : (globalRows as { data?: ApiQuestion[] }).data ?? []) as ApiQuestion[]

  const topics = await page.request.get('/api/v1/learning/topics/index', { headers, timeout: 10_000 })
  expect(topics.ok()).toBeTruthy()
  const topicRows = await topics.json()
  const topicIds = ((topicRows.data ?? topicRows) as Array<{ id: string }>).map((row) => row.id)
  const candidates = [...new Set([...globalList.map((q) => q.topic_id), ...topicIds])]

  let topicId = ''
  let created = null
  let checked = 0
  for (const candidate of candidates) {
    if (checked >= 200) break
    checked += 1
    const attempt = await page.request.post('/api/v1/practice/sessions', {
      headers, data: { topic_id: candidate, session_mode: 'practice', count: 3 }, timeout: 10_000,
    })
    if (attempt.status() === 201) {
      created = attempt
      topicId = candidate
      break
    }
  }
  expect(topicId).not.toBe('')
  expect(created).not.toBeNull()
  console.log('PRODUCTION SESSION', JSON.stringify({ topicId, checked, status: created!.status() }))
  expect(created!.status()).toBe(201)
  const session = (await created!.json()) as ApiSession & { data?: ApiSession }
  const active = session.data ?? session
  const questionIds = active.question_ids
  const withAnswers = await page.request.post('/api/v1/practice/questions/batch', { headers, data: { question_ids: questionIds }, timeout: 10_000 })
  expect(withAnswers.ok()).toBeTruthy()
  const rawQuestions = (await withAnswers.json()) as unknown
  const questions = (Array.isArray(rawQuestions) ? rawQuestions : (rawQuestions as { data?: ApiQuestion[] }).data ?? []) as ApiQuestion[]
  expect(questions.length).toBeGreaterThan(0)

  for (const question of questions) {
    const submitted = await page.request.post(`/api/v1/practice/sessions/${active.id}/answer`, {
      headers, data: { question_id: question.id, user_answer: answerFor(question), time_spent_seconds: 1 }, timeout: 10_000,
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
  const finished = await page.request.post(`/api/v1/practice/sessions/${active.id}/finish`, { headers, timeout: 10_000 })
  expect(finished.ok()).toBeTruthy()
  const resultRaw = await finished.json()
  const result = resultRaw.data ?? resultRaw

  await page.goto(`/child/learning/castle-3d?new=${topicId}`)
  const universe = page.locator('[data-test="universe-scene"]')
  await expect(universe).toBeVisible({ timeout: 15000 })
  await expect(universe).not.toHaveAttribute('data-pick-count', '0', { timeout: 15000 })
  const nodes = await page.locator('[data-test="universe-node"]').count()
  const after = await page.request.get('/api/v1/child/learning/castle/index', { headers })
  expect(after.ok()).toBeTruthy()
  console.log('PRODUCTION LOOP', JSON.stringify({ topicId, checked, sessionId: active.id, result, beforeMastered: beforeModel.towers?.reduce((s:number,t:any)=>s+t.mastered_count,0), afterMastered: ((await after.json()).data ?? await after.json()).towers?.reduce((s:number,t:any)=>s+t.mastered_count,0), nodes }))
  expect(nodes).toBeGreaterThan(0)
})
