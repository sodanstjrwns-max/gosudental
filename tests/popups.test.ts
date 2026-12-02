// 홈 팝업 관리(2026-12-02) — D1 표 popups 읽기·관리자 API·이미지 캐시 헤더 단위 시험 (DB·R2 는 가짜, 운영에 닿지 않음)
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/index'
import { signToken } from '../src/auth'
import { invalidateHomePopups, kstToday, rowToHomePopup, popupLinkOk } from '../src/popup'
import { popupDate } from '../src/popup-admin'
import { POPUPS } from '../src/data/popups'

const SESSION_SECRET = 'a-strong-test-secret-with-at-least-32-characters'
const ADMIN_PASSWORD = 'local-only-test-admin-password'
const origin = 'https://gosudc.kr'
beforeEach(async () => { await invalidateHomePopups(origin) })

type Call = { sql: string; args: unknown[] }
function fakeDB(rows: any[] = [], calls: Call[] = []) {
  return {
    calls,
    prepare(sql: string) {
      const stmt = (args: unknown[]) => ({
        all: async () => { calls.push({ sql, args }); return { results: rows } },
        first: async () => { calls.push({ sql, args }); return /MIN\(sort_order\)/.test(sql) ? { lo: 10, hi: 40 } : rows[0] || null },
        run: async () => { calls.push({ sql, args }); return { meta: { changes: 1, last_row_id: 7 } } },
      })
      return { ...stmt([]), bind: (...args: unknown[]) => stmt(args) }
    },
    async batch(list: any[]) { for (const s of list) await s.run(); return [] },
  }
}
const live = [
  { image_key: 'uploads/popups/202612-christmas.webp', width: 1080, height: 1350, alt: '성탄절 휴진 안내 <25일>', link_url: null },
  { image_key: 'uploads/popups/202612-ortho-schedule.webp', width: 1080, height: 1350, alt: '12월 교정 진료 일정', link_url: '/reservation' },
  { image_key: 'uploads/popups/202611-event.webp', width: 1080, height: 1350, alt: '개원 이벤트', link_url: 'https://booking.naver.com/x' },
]

test('home renders live DB popups in order, sized and escaped, and stays a public non-personal page', async () => {
  const calls: Call[] = []
  const res = await app.request(origin + '/', {}, { DB: fakeDB(live, calls) } as any)
  assert.equal(res.status, 200)
  const body = await res.text()
  const sql = calls.find((c) => /FROM popups/.test(c.sql))!
  assert.match(sql.sql, /enabled = 1 AND start_date <= \?1 AND end_date >= \?1/)
  assert.match(sql.sql, /ORDER BY sort_order ASC, id ASC/)
  assert.deepEqual(sql.args, [kstToday()])
  const order = [...body.matchAll(/<img data-src="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(order, live.map((r) => '/api/' + r.image_key))
  assert.match(body, /width="1080" height="1350"/)
  assert.match(body, /성탄절 휴진 안내 &lt;25일&gt;/)
  assert.match(body, /<a href="\/reservation" title="자세히 보기">/)
  assert.match(body, /<a href="https:\/\/booking.naver.com\/x" target="_blank" rel="noopener"/)
  assert.match(body, /오늘 하루 보지 않기/)
  assert.match(body, /1 \/ 3/)
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=0, must-revalidate')
  assert.equal(res.headers.get('Set-Cookie'), null)
})

test('home survives a database failure with the (empty) emergency list and no popup markup', async () => {
  assert.equal(POPUPS.length, 0)
  const DB = { prepare: () => { throw new Error('D1 unavailable') } }
  const res = await app.request(origin + '/', {}, { DB } as any)
  assert.equal(res.status, 200)
  assert.doesNotMatch(await res.text(), /id="gosu-popup"/)
})

test('row filter refuses keys and links that are not popup images or safe addresses', () => {
  assert.equal(rowToHomePopup({ image_key: 'uploads/cases/a.jpg', width: 1, height: 1 }), null)
  assert.equal(rowToHomePopup({ image_key: 'uploads/popups/../x.webp', width: 1, height: 1 }), null)
  assert.equal(rowToHomePopup({ image_key: 'uploads/popups/a.webp', width: 0, height: 1 }), null)
  assert.equal(rowToHomePopup({ image_key: 'uploads/popups/a.webp', width: 10, height: 10, link_url: 'javascript:alert(1)' })!.link, null)
  for (const bad of ['//evil.test', 'javascript:alert(1)', 'data:text/html,x', '/a b', 'https://x.test/"onmouseover']) assert.equal(popupLinkOk(bad), false, bad)
  for (const good of ['/reservation', 'https://booking.naver.com/booking/13/bizes/1', 'tel:041-337-2888']) assert.equal(popupLinkOk(good), true, good)
  assert.equal(popupDate('2026-12-25', '날'), '2026-12-25')
  for (const bad of ['2026-02-30', '2026-13-01', '26-12-01', '']) assert.throws(() => popupDate(bad, '날'))
})

test('popup admin page and API are closed without an admin session', async () => {
  const env = { DB: fakeDB(), SESSION_SECRET, ADMIN_PASSWORD } as any
  const page = await app.request(origin + '/admin/popups', {}, env)
  assert.equal(page.status, 302)
  assert.equal(page.headers.get('location'), '/admin/login')
  for (const [path, method] of [['/api/admin/popups', 'POST'], ['/api/admin/popups/1', 'PUT'], ['/api/admin/popups/1', 'DELETE'], ['/api/admin/popups-order', 'PUT']]) {
    const res = await app.request(origin + path, { method, headers: { Origin: origin, 'Content-Type': 'application/json' }, body: method === 'DELETE' ? undefined : '{}' }, env)
    assert.equal(res.status, 401, path + ' ' + method)
  }
})

function fakeWebp(bytes: number, width = 1080, height = 1350) {
  const b = new Uint8Array(bytes)
  b.set([0x52, 0x49, 0x46, 0x46], 0); new DataView(b.buffer).setUint32(4, bytes - 8, true)
  b.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8)
  const w = width - 1, h = height - 1
  b.set([w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255], 24)
  return new File([b], 'popup.webp', { type: 'image/webp' })
}

test('admin can create a popup (up to 8MB) stored under uploads/popups and listed with status', async () => {
  const calls: Call[] = []
  const puts: string[] = []
  const R2 = { put: async (key: string) => { puts.push(key) }, delete: async () => {} }
  const admin = await signToken({ t: 'admin' }, SESSION_SECRET, 60)
  const env = { DB: fakeDB([], calls), R2, SESSION_SECRET, ADMIN_PASSWORD } as any
  const form = new FormData()
  form.set('image', fakeWebp(6 * 1024 * 1024))
  form.set('start_date', '2026-12-02'); form.set('end_date', '2026-12-25')
  form.set('alt', '성탄절 휴진 안내'); form.set('enabled', '1'); form.set('position', 'first')
  const res = await app.request(origin + '/api/admin/popups', { method: 'POST', headers: { Origin: origin, Cookie: `gosu_admin=${admin}` }, body: form }, env)
  assert.equal(res.status, 200, await res.clone().text())
  assert.equal(puts.length, 1)
  assert.match(puts[0], /^uploads\/popups\/\d{8}-[0-9a-f]{16}\.webp$/)
  const insert = calls.find((c) => /INSERT INTO popups/.test(c.sql))!
  assert.deepEqual(insert.args, [puts[0], 1080, 1350, '성탄절 휴진 안내', null, '2026-12-02', '2026-12-25', 1, 0])

  const tooBig = new FormData()
  tooBig.set('image', fakeWebp(8 * 1024 * 1024 + 16)); tooBig.set('start_date', '2026-12-02'); tooBig.set('end_date', '2026-12-25'); tooBig.set('alt', 'x')
  assert.equal((await app.request(origin + '/api/admin/popups', { method: 'POST', headers: { Origin: origin, Cookie: `gosu_admin=${admin}` }, body: tooBig }, env)).status, 413)
  const backwards = new FormData()
  backwards.set('image', fakeWebp(1024)); backwards.set('start_date', '2026-12-25'); backwards.set('end_date', '2026-12-02'); backwards.set('alt', 'x')
  assert.equal((await app.request(origin + '/api/admin/popups', { method: 'POST', headers: { Origin: origin, Cookie: `gosu_admin=${admin}` }, body: backwards }, env)).status, 400)

  const today = kstToday()
  const rows = [
    { id: 1, image_key: 'uploads/popups/a.webp', width: 1080, height: 1350, alt: '지금', link_url: null, start_date: '2000-01-01', end_date: '2999-12-31', enabled: 1, sort_order: 10 },
    { id: 2, image_key: 'uploads/popups/b.webp', width: 1080, height: 1350, alt: '숨김', link_url: null, start_date: '2000-01-01', end_date: '2999-12-31', enabled: 0, sort_order: 20 },
    { id: 3, image_key: 'uploads/popups/c.webp', width: 1080, height: 1350, alt: '끝남', link_url: null, start_date: '2000-01-01', end_date: '2000-01-02', enabled: 1, sort_order: 30 },
  ]
  const page = await app.request(origin + '/admin/popups', { headers: { Cookie: `gosu_admin=${admin}` } }, { ...env, DB: fakeDB(rows) })
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('Cache-Control'), 'no-store')
  const html = await page.text()
  assert.match(html, /지금 홈에 보이는 중/)
  assert.match(html, /숨김 — 홈에 안 보임/)
  assert.match(html, /기간 끝남/)
  assert.match(html, /기준 홈에 보이는 팝업: 1장/)
  assert.ok(today.length === 10)
})

test('popup images are served from R2 with a long browser cache and a one-day CDN cache, other uploads unchanged', async () => {
  const R2 = { get: async (key: string) => (key.endsWith('.webp') ? { body: new Uint8Array([1]), httpMetadata: { contentType: 'image/webp' } } : null) }
  const pop = await app.request(origin + '/api/uploads/popups/202612-christmas.webp', {}, { R2 } as any)
  assert.equal(pop.status, 200)
  assert.equal(pop.headers.get('Cache-Control'), 'public, max-age=31536000, s-maxage=86400, immutable')
  assert.equal(pop.headers.get('X-Robots-Tag'), null)
  const other = await app.request(origin + '/api/uploads/abc.webp', {}, { R2 } as any)
  assert.equal(other.headers.get('Cache-Control'), 'public, max-age=3600')
  const missing = await app.request(origin + '/api/uploads/popups/none.jpg', {}, { R2 } as any)
  assert.equal(missing.status, 404)
  assert.equal(missing.headers.get('Cache-Control'), 'no-store')
})
