import { test, expect, type APIRequestContext } from '@playwright/test'

const PIN = ['🐱','🐶','🌟','🌈']
async function loginChild(request: APIRequestContext) {
  const parent = await request.post('/api/v1/auth/login', { data: { username: 'demouser', password: 'DemoPass123' } })
  const p = await parent.json()
  const parentToken = p.data?.access_token ?? p.access_token
  const childrenResp = await request.get('/api/v1/family/children', { headers: { Authorization: `Bearer ${parentToken}` } })
  const cb = await childrenResp.json()
  const child = (cb.data ?? cb).find((c: any) => c.display_name === '小宝')
  const step1 = await request.post('/api/v1/auth/login/step1', { data: { username: child.username, password: 'DemoPass123' } })
  const s1 = await step1.json()
  const temp = s1.data?.temp_token ?? s1.temp_token
  const step2 = await request.post('/api/v1/auth/login/step2', { data: { temp_token: temp, factor_type: 'emoji_pin', payload: { pin_sequence: PIN } } })
  const s2 = await step2.json()
  return s2.data?.access_token ?? s2.access_token
}

type Q = { id: string; topic_id: string; question_type: string; answer: Record<string, unknown>; parameters?: Record<string, unknown> }
function ans(q: Q) {
  const a = q.answer ?? {}, p = q.parameters ?? {}, v = a.value ?? p.value ?? a.answer ?? p.answer
  if (q.question_type === 'multiple_choice') return { key: a.key ?? p.correct_option ?? p.key }
  if (q.question_type === 'true_false') return { value: a.value ?? p.correct_answer ?? p.value }
  if (q.question_type === 'fill_blank') return { value: v }
  if (q.question_type === 'calculation') return { answer: v }
  if (q.question_type === 'application') return { answer: (a.acceptable as unknown[])?.[0] ?? (p.acceptable as unknown[])?.[0] ?? v }
  if (q.question_type === 'multi_fill_blank') return { blanks: a.blanks ?? p.blanks }
  return { answer: v }
}
async function data(r: any) { const b = await r.json(); return b?.data ?? b }

test('real mastery advancement with child bearer', async ({ request }) => {
  test.setTimeout(300_000)
  const token = await loginChild(request)
  const headers = { Authorization: `Bearer ${token}` }
  const beforeRows = (await data(await request.get('/api/v1/child/learning/map/index', { headers }))) as Array<{ topic_id: string; mastery_level: string }>
  const eligible = new Set(beforeRows.filter(r => r.mastery_level === 'available' || r.mastery_level === 'learning').map(r => r.topic_id))
  const questionRows = (await data(await request.get('/api/v1/practice/questions', { headers, params: { limit: 200 } }))) as Q[]
  const questionsByTopic = new Map<string, Q[]>()
  for (const question of questionRows) {
    const list = questionsByTopic.get(question.topic_id) ?? []
    if (list.length < 3) list.push(question)
    questionsByTopic.set(question.topic_id, list)
  }
  const topicRows = (await data(await request.get('/api/v1/learning/topics/index', { headers }))) as Array<{ id: string }>
  const candidates = [...new Set([...topicRows.map(t => t.id).filter(id => eligible.has(id)), ...questionsByTopic.keys()])]
  let selected = ''
  let qs: Q[] = []
  let checked = 0
  for (const topicId of candidates) {
    if (checked >= 120) break
    const perTopic = (await data(await request.get('/api/v1/practice/questions', { headers, params: { topic_id: topicId, limit: 3 } }))) as Q[]
    const answerable = perTopic.length >= 3 ? perTopic : questionsByTopic.get(topicId) ?? []
    if (answerable.length < 3) continue
    const learning = await request.post('/api/v1/child/learning/sessions', { headers, data: { topic_id: topicId, session_type: 'tutorial' } })
    if (learning.status() !== 201) continue
    checked += 1
    const session = await data(learning) as { id: string }
    const assessed = await request.post(`/api/v1/child/learning/sessions/${session.id}/start-assessment`, { headers })
    if (!assessed.ok()) continue
    selected = topicId
    qs = answerable
    break
  }
  console.log('SELECTED', JSON.stringify({ topicId: selected, questions: qs.length, checked }))
  expect(selected).not.toBe('')
  expect(qs.length).toBeGreaterThanOrEqual(3)

  const practiceRes = await request.post('/api/v1/practice/sessions', { headers, data: { topic_id: selected, session_mode: 'practice', count: qs.length } })
  console.log('PRACTICE CREATE', practiceRes.status(), (await practiceRes.text()).slice(0,200))
  expect(practiceRes.status()).toBe(201)
  const practice = JSON.parse(await practiceRes.text())
  const active = practice.data ?? practice
  const withAnswersRes = await request.post('/api/v1/practice/questions/batch', { headers, data: { question_ids: active.question_ids } })
  const withAnswers = (await data(withAnswersRes)) as Q[]
  for (const q of withAnswers) {
    const submitted = await request.post(`/api/v1/practice/sessions/${active.id}/answer`, { headers, data: { question_id: q.id, user_answer: ans(q), time_spent_seconds: 1 } })
    if (!submitted.ok()) console.log('ANSWER FAIL', q.question_type, q.answer, q.parameters, await submitted.text())
    expect(submitted.ok()).toBeTruthy()
  }
  const finishedRes = await request.post(`/api/v1/practice/sessions/${active.id}/finish`, { headers })
  const result = await data(finishedRes)
  const afterRows = (await data(await request.get('/api/v1/child/learning/map/index', { headers }))) as Array<{ topic_id: string; mastery_level: string }>
  const afterLevel = afterRows.find(r => r.topic_id === selected)?.mastery_level
  console.log('MASTERY', JSON.stringify({ topicId: selected, afterLevel, result }))
  expect(result.mastery_changed).toBe(true)
  expect(afterLevel).toBe('mastered')
})
