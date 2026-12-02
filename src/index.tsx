// ═══════════════════════════════════════════════
// 고수치과의원 홈페이지 — 메인 라우터
// Hono + Cloudflare Pages (D1 + R2)
// ═══════════════════════════════════════════════
import { Hono } from 'hono'
import { html } from 'hono/html'
import { Layout, schemaDate } from './layout'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { registerAdminAPI } from './admin-api'
import { bad, text, passwordValue, emailValue, phoneValue, consent, jsonObject, rateLimit, clientIP } from './security'
import { handoverPage } from './pages/handover'
import { isGoogleCrawler, isGoogleHiddenPath, GOOGLE_HIDE_HEADER } from './google-hide'
import { serveStatic } from 'hono/cloudflare-workers'
import {
  type Bindings, getUser, getAdmin, setUserSession, setAdminSession,
  clearSessions, hashPassword, verifyPassword, isBot, secretOf, constantTimePasswordMatch,
} from './auth'
import { SITE, DOCTORS, TREATMENTS, AREAS, REGION_DB, TERMS, PRICING, PRICING_NOTICE, EQUIPMENT } from './data/site'
import { TERM_ARTICLES, TERM_REFERENCES } from './data/encyclopedia-content'
import { homePage } from './pages/home'
import { loadHomePopups } from './popup'
import { registerPopupAdmin } from './popup-admin'
import { missionPage } from './pages/mission'
import { doctorsListPage, doctorDetailPage } from './pages/doctors'
import { treatmentsListPage, treatmentDetailPage } from './pages/treatments'
import { casesListPage, caseDetailPage, CASE_PER_PAGE, CASE_CATEGORIES } from './pages/cases'
import { INDEXNOW_KEY, attestedColumnAuthor, imageSizeFromBytes } from './article-seo'
import {
  columnListPage, columnDetailPage, COLUMN_PER_PAGE, encyclopediaPage, termDetailPage,
  noticeListPage, noticeDetailPage,
} from './pages/content'
import { directionsPage, tourPage, pricingPage, faqTotalPage, reservationPage } from './pages/info'
import { loginPage, registerPage, mypagePage, privacyPage, termsPage, notFoundPage } from './pages/auth'
import { areaPage } from './pages/area'
import { naepoHubPage, NAEPO_HUB_PATH, NAEPO_HUB_MODIFIED } from './pages/naepo-hub'
import { naepoCard } from './naepo-cards'
import { gameHubPage, gamePlayPage } from './pages/game'
import { recruitPage, RECRUIT_FIELDS, RECRUIT_MODIFIED } from './pages/recruit'
import {
  adminLoginPage, adminDashPage, adminUsersPage, adminReservationsPage,
  adminCasesPage, adminPostsPage, adminNoticesPage, adminFeesPage, adminStatsPage, adminRecruitPage, adminPopupsPage,
} from './pages/admin'
import { AdminStats, fetchSiteStats } from './pages/stats'

const app = new Hono<{ Bindings: Bindings }>()
app.onError((error, c) => {
  const status = error instanceof HTTPException ? error.status : 500
  if (status === 500) console.error('Request failed:', c.req.method, c.req.path)
  c.header('Cache-Control', 'no-store')
  const message = status === 500 ? '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.' : error.message
  if (!c.req.path.startsWith('/api/')) {
    c.header('X-Robots-Tag', 'noindex, nofollow')
    return c.html(Layout({ title: '일시적인 오류 | 고수치과', description: message, path: '/error', noindex: true }, html`<section class="section" style="padding-top:160px;min-height:70vh"><div class="section-narrow"><h1>잠시 후 다시 이용해주세요</h1><p role="alert">${message}</p><p>정보를 불러오지 못했습니다. 등록된 내용이 삭제된 것은 아닙니다.</p><a class="btn-brand" href="/">홈으로 돌아가기</a></div></section>`), status)
  }
  return c.json({ ok: false, error: message }, status)
})

// 구글 전용 검색 제외 — 맨 바깥 미들웨어. 구글 크롤러 + 백과사전 구역 + 200 HTML 일 때만 헤더를 붙인다.
// 그 밖의 요청은 아무것도 바꾸지 않는다. 기준·되돌리는 방법은 src/google-hide.ts 주석 참고.
app.use('*', async (c, next) => {
  await next()
  if (!isGoogleCrawler(c.req.header('user-agent')) || !isGoogleHiddenPath(new URL(c.req.url).pathname)) return
  if (c.res.status !== 200 || !(c.res.headers.get('Content-Type') || '').includes('text/html')) return
  // 검색 결과 화면(?q=)처럼 이미 모두에게 noindex 인 응답은 그대로 둔다(값이 두 개 나가지 않게).
  if (/noindex/i.test(c.res.headers.get('X-Robots-Tag') || '')) return
  c.header('X-Robots-Tag', GOOGLE_HIDE_HEADER)
})

// 공개 주소는 운영 도메인으로 통일하고 관리자·API의 세션은 해당 origin에 유지한다.
app.use('*', async (c, next) => {
  const url = new URL(c.req.url)
  if (['GET', 'HEAD'].includes(c.req.method) &&
      !/^\/(admin|api)(\/|$)/.test(url.pathname)) {
    let redirect = false
    if (['gosudental.pages.dev', 'www.gosudc.kr'].includes(url.hostname)) {
      url.protocol = 'https:'
      url.host = 'gosudc.kr'
      redirect = true
    }
    if (url.pathname !== '/' && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.replace(/\/+$/, '')
      redirect = true
    }
    if (redirect) return c.redirect(url.toString(), 301)
  }
  await next()
})

// 진료 slug → 케이스 카테고리 매핑
const TREAT_CASE_CAT: Record<string, string> = {
  implant: '임플란트',
  ortho: '치아교정',
  aesthetic: '심미보철',
  preservation: '충치·신경치료',
  prosthetics: '보철치료',
  tmj: '턱관절',
  antiaging: '기타',
}

app.use('/static/*', serveStatic({ root: './public' }))

// ── 전역 보안 · 크롤링 제어 헤더 (Worker 렌더링 응답용) ──
app.use('*', async (c, next) => {
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Frame-Options', 'SAMEORIGIN')
  if (!c.res.headers.has('Referrer-Policy')) c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'")
  if (new URL(c.req.url).protocol === 'https:') c.header('Strict-Transport-Security', 'max-age=31536000')
  const p = c.req.path
  const privatePath = p === '/handover' || p.startsWith('/admin') || p.startsWith('/auth/') || p.startsWith('/cases') || p.startsWith('/api/')
  if (c.res.status >= 400 || c.req.method !== 'GET' || privatePath || c.res.headers.has('Set-Cookie')) {
    c.header('Cache-Control', 'no-store')
  } else {
    // Public, non-personalized HTML only. No shared cache for member/case responses.
    c.header('Cache-Control', 'public, max-age=0, must-revalidate')
  }
  const publicUpload = p.startsWith('/api/uploads/') && c.res.status === 200 && ['GET', 'HEAD'].includes(c.req.method)
  // 팝업 이미지는 키가 매번 새 이름이라 브라우저 1년. 앞단 CDN 은 하루만 들고 있다가 다시 물어
  // 관리자에서 지운 이미지가 CDN 에 오래 남지 않게 한다(지운 뒤에는 404 → no-store).
  if (publicUpload) c.header('Cache-Control', p.startsWith('/api/uploads/popups/') ? 'public, max-age=31536000, s-maxage=86400, immutable' : 'public, max-age=3600')
  if (p.startsWith('/admin') || p.startsWith('/auth/') || (p.startsWith('/api/') && !publicUpload) || p.startsWith('/cases/') || (p === '/encyclopedia' && c.req.query('q')?.trim()) || c.res.status >= 400) {
    c.header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  }
})

// Same-origin writes and bounded request bodies, including multipart upload requests.
app.use('/api/*', async (c, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) {
    if (c.req.header('origin') !== new URL(c.req.url).origin || c.req.header('sec-fetch-site') === 'cross-site')
      throw new HTTPException(403, { message: '사이트 내에서 다시 요청해주세요.' })
    const type = (c.req.header('content-type') || '').split(';')[0].trim()
    if (c.req.method !== 'DELETE' && !c.req.path.endsWith('/logout') && !['application/json', 'multipart/form-data'].includes(type))
      throw new HTTPException(415, { message: '지원하지 않는 요청 형식입니다.' })
  }
  await next()
})
app.use('/api/*', bodyLimit({ maxSize: 21 * 1024 * 1024, onError: c => c.json({ ok: false, error: '전체 업로드는 21MB 이하만 가능합니다.' }, 413) }))
app.use('/api/*', async (c, next) => {
  if (c.req.header('content-type')?.includes('application/json')) {
    const maxSize = (c.req.path.startsWith('/api/admin/posts') || c.req.path === '/api/admin/fees') ? 256 * 1024 : 16 * 1024
    return bodyLimit({ maxSize, onError: c => c.json({ ok: false, error: '입력 내용이 너무 큽니다.' }, 413) })(c, next)
  }
  await next()
})
for (const path of ['/api/auth/register', '/api/auth/login', '/api/admin/login']) {
  app.use(path, async (c, next) => { secretOf(c); await next() })
}
for (const [path, limit, seconds] of [
  ['/api/auth/login', 30, 900], ['/api/admin/login', 10, 900],
  ['/api/auth/register', 10, 3600], ['/api/reservation', 10, 3600], ['/api/recruit', 5, 3600],
] as const) {
  app.use(path, async (c, next) => {
    if (c.req.method === 'POST') await rateLimit(c, path, clientIP(c), limit, seconds)
    await next()
  })
}

// ── 유틸 ──────────────────────────────────────
const ok = (data: object = {}) => ({ ok: true, ...data })
const err = (message: string) => ({ ok: false, error: message })

// ── 비급여 수가 로드 ─────────────────────────
type FeeItem = { name: string; price: string; note: string; is_published?: number }
type FeeGroup = { category: string; items: FeeItem[] }

// Empty results are intentional (all private or deleted); DB failures must never reveal seed prices.
async function loadFeeGroups(db: any, publishedOnly: boolean): Promise<FeeGroup[] | null> {
  if (!db) throw new HTTPException(503, { message: '수가 DB를 사용할 수 없습니다.' })
  try {
    const where = publishedOnly ? 'WHERE is_published = 1' : ''
    const { results } = await db.prepare(
      `SELECT category, name, price, note, is_published, sort_group, sort_order
       FROM fees ${where} ORDER BY sort_group ASC, sort_order ASC, id ASC`
    ).all()
    if (!results || !results.length) return []
    const groups: FeeGroup[] = []
    const byCat = new Map<string, FeeGroup>()
    for (const r of results as any[]) {
      let g = byCat.get(r.category)
      if (!g) { g = { category: r.category, items: [] }; byCat.set(r.category, g); groups.push(g) }
      g.items.push({ name: r.name, price: r.price, note: r.note || '', is_published: r.is_published })
    }
    // publishedOnly 로 비어버린 그룹은 숨김
    return groups.filter((g) => g.items.length)
  } catch (e) {
    throw new HTTPException(503, { message: '수가를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' })
  }
}

// Administrator sees stored rows including private fees. An empty editor stays empty.
async function loadFeeGroupsForAdmin(db: any): Promise<FeeGroup[]> {
  const groups = await loadFeeGroups(db, false)
  if (groups) return groups
  return PRICING.map((cat) => ({
    category: cat.category,
    items: cat.items.map((it) => ({ name: it.name, price: it.price, note: it.note || '', is_published: 1 })),
  }))
}

async function bumpViews(c: any, table: 'cases' | 'posts' | 'notices', id: number) {
  if (isBot(c.req.header('user-agent'))) return
  try {
    await c.env.DB.prepare(`UPDATE ${table} SET views = views + 1 WHERE id = ?`).bind(id).run()
  } catch { /* noop */ }
}

// ═══════════════════════════════════════════════
// 공개 페이지
// ═══════════════════════════════════════════════
app.get('/handover', (c) => handoverPage(c)) // 납품 안내서 (noindex, 분석 제외)
// 홈 팝업은 D1 표 popups 에서 읽는다(메모리·지역 캐시 경유, 실패 시 비상용 코드 목록) — src/popup.ts
app.get('/', async (c) => {
  let waitUntil: ((p: Promise<unknown>) => void) | undefined
  try { const ctx = c.executionCtx; waitUntil = (p) => ctx.waitUntil(p) } catch { /* 테스트 등 실행 문맥 없음 */ }
  const popups = await loadHomePopups(c.env?.DB, { origin: new URL(c.req.url).origin, waitUntil })
  return c.html(homePage(popups))
})
app.get('/mission', (c) => c.html(missionPage()))

// 의료진
app.get('/doctors', (c) => c.html(doctorsListPage()))
app.get('/doctors/:slug', async (c) => {
  const slug = c.req.param('slug')
  if (!DOCTORS.some((d) => d.slug === slug)) return c.html(notFoundPage(), 404)
  let cases: any[] = []
  try {
    const r = await c.env.DB.prepare(
      'SELECT id, title, category, age_group, photo_before, region, views, created_at FROM cases WHERE doctor_slug = ? AND published = 1 ORDER BY created_at DESC LIMIT 6'
    ).bind(slug).all()
    cases = r.results || []
  } catch { /* DB 미준비 시에도 페이지는 렌더 */ }
  const page = doctorDetailPage(slug, cases)
  return page ? c.html(page) : c.html(notFoundPage(), 404)
})

// 진료 안내
app.get('/treatments', (c) => c.html(treatmentsListPage()))
app.get('/treatments/:slug', async (c) => {
  const slug = c.req.param('slug')
  const t = TREATMENTS.find((x) => x.slug === slug)
  if (!t) return c.html(notFoundPage(), 404)
  let cases: any[] = []
  try {
    const r = await c.env.DB.prepare(
      'SELECT id, title, category, age_group, photo_before, region, views, created_at FROM cases WHERE category = ? AND published = 1 ORDER BY created_at DESC LIMIT 4'
    ).bind(TREAT_CASE_CAT[slug] || t.name).all()
    cases = r.results || []
  } catch { /* noop */ }
  // 진료 상세에 해당 진료 최신 칼럼 노출(칼럼 category = 진료명)
  let columns: any[] = []
  try {
    columns = (await c.env.DB.prepare('SELECT slug, title, created_at FROM posts WHERE published = 1 AND category = ? ORDER BY created_at DESC LIMIT 5').bind(t.name).all()).results || []
  } catch { /* noop */ }
  const page = treatmentDetailPage(slug, cases, columns)
  return page ? c.html(page) : c.html(notFoundPage(), 404)
})

// 비포&애프터
app.get('/cases', async (c) => {
  const user = await getUser(c)
  const cat = c.req.query('cat') || undefined
  if (cat && !CASE_CATEGORIES.includes(cat)) return c.html(notFoundPage(), 404)
  let cases: any[] = []
  try {
    const r = await c.env.DB.prepare(
      `SELECT id, title, description, age_group, gender, category, region, doctor_slug, duration, photo_before, views, created_at FROM cases WHERE published = 1${cat ? ' AND category = ?' : ''} ORDER BY created_at DESC`
    ).bind(...(cat ? [cat] : [])).all()
    cases = r.results || []
  } catch { throw new HTTPException(503, { message: '콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }) }
  // 서버 페이지네이션(?page=N, a 링크)
  const totalPages = Math.max(1, Math.ceil(cases.length / CASE_PER_PAGE))
  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1)
  if (page > totalPages) return c.html(notFoundPage(), 404)
  return c.html(casesListPage(cases.slice((page - 1) * CASE_PER_PAGE, page * CASE_PER_PAGE), !!user, { cat, page, totalPages }))
})
app.get('/cases/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return c.html(notFoundPage(), 404)
  let cs: any = null
  try {
    cs = await c.env.DB.prepare('SELECT * FROM cases WHERE id = ? AND published = 1').bind(id).first()
  } catch { throw new HTTPException(503, { message: '콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }) }
  if (!cs) return c.html(notFoundPage(), 404)
  const user = await getUser(c)
  await bumpViews(c, 'cases', id)
  let relCols: any[] = [], relCases: any[] = []
  try {
    const treatment = TREATMENTS.find((t) => TREAT_CASE_CAT[t.slug] === cs.category)
    ;[relCols, relCases] = await Promise.all([
      c.env.DB.prepare('SELECT slug, title, created_at FROM posts WHERE published = 1 AND category = ? ORDER BY created_at DESC LIMIT 3').bind(treatment?.name || cs.category).all().then((r: any) => r.results || []),
      c.env.DB.prepare('SELECT id, title, duration FROM cases WHERE published = 1 AND category = ? AND id != ? ORDER BY created_at DESC LIMIT 3').bind(cs.category, id).all().then((r: any) => r.results || []),
    ])
  } catch { /* noop */ }
  return c.html(caseDetailPage(cs, !!user, relCols, relCases))
})

// 원장 칼럼
app.get('/column', async (c) => {
  let posts: any[] = []
  try {
    const r = await c.env.DB.prepare(
      'SELECT id, slug, title, thumbnail, author_slug, meta_description, category, views, created_at FROM posts WHERE published = 1 ORDER BY created_at DESC'
    ).all()
    posts = r.results || []
  } catch { throw new HTTPException(503, { message: '콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }) }
  // 서버 페이지네이션(?page=N, a 링크) — 2쪽부터 canonical 에 page 유지
  const totalPages = Math.max(1, Math.ceil(posts.length / COLUMN_PER_PAGE))
  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1)
  if (page > totalPages) return c.html(notFoundPage(), 404)
  return c.html(columnListPage(posts.slice((page - 1) * COLUMN_PER_PAGE, page * COLUMN_PER_PAGE), page, totalPages, posts.length))
})
app.get('/column/:slug', async (c) => {
  const slug = c.req.param('slug')
  let post: any = null
  try {
    post = await c.env.DB.prepare('SELECT * FROM posts WHERE slug = ? AND published = 1').bind(slug).first()
  } catch { throw new HTTPException(503, { message: '콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }) }
  if (!post) return c.html(notFoundPage(), 404)
  await bumpViews(c, 'posts', post.id)
  // 관련·이전 칼럼 카드(썸네일): 같은 진료 최신 글 우선, 나머지는 최근 글로 채워 최대 6편 (2026-10-15) + 같은 진료 비포&애프터
  let related: any[] = [], relCases: any[] = []
  try {
    related = (await c.env.DB.prepare(`SELECT slug, title, thumbnail, category, created_at FROM posts WHERE published = 1 AND id != ? ORDER BY ${post.category ? 'CASE WHEN category = ? THEN 0 ELSE 1 END, ' : ''}created_at DESC LIMIT 6`).bind(...(post.category ? [post.id, post.category] : [post.id])).all()).results || []
    const tslug = TREATMENTS.find((t) => t.name === post.category)?.slug
    if (tslug && TREAT_CASE_CAT[tslug]) relCases = (await c.env.DB.prepare('SELECT id, title, duration FROM cases WHERE published = 1 AND category = ? ORDER BY created_at DESC LIMIT 3').bind(TREAT_CASE_CAT[tslug]).all()).results || []
  } catch { /* noop */ }
  // og:image:width/height — R2 업로드 썸네일은 헤더 바이트에서 실제 크기를 읽는다 (2026-10-14)
  const thumbKey = String(post.thumbnail || '').replace(/^https:\/\/(?:www\.)?gosudc\.kr/, '').match(/^\/api\/uploads\/([\w.-]+)$/)?.[1]
  if (thumbKey) {
    try {
      const obj = await c.env.R2.get('uploads/' + thumbKey, { range: { offset: 0, length: 65536 } })
      const size = obj ? imageSizeFromBytes(new Uint8Array(await obj.arrayBuffer())) : null
      if (size) post = { ...post, _ogW: size.width, _ogH: size.height }
    } catch { /* 크기 생략 */ }
  }
  return c.html(columnDetailPage(post, related, relCases))
})

// 치과 백과사전
app.get('/encyclopedia', (c) => c.html(encyclopediaPage(c.req.query('q'))))
app.get('/encyclopedia/:slug', (c) => {
  const page = termDetailPage(c.req.param('slug'))
  return page ? c.html(page) : c.html(notFoundPage(), 404)
})

// 공지사항
app.get('/notice', async (c) => {
  let notices: any[] = []
  try {
    const r = await c.env.DB.prepare(
      'SELECT id, title, content, image, pinned, views, created_at FROM notices ORDER BY pinned DESC, created_at DESC'
    ).all()
    notices = r.results || []
  } catch { throw new HTTPException(503, { message: '콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }) }
  return c.html(noticeListPage(notices))
})
app.get('/notice/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return c.html(notFoundPage(), 404)
  let n: any = null
  try {
    n = await c.env.DB.prepare('SELECT * FROM notices WHERE id = ?').bind(id).first()
  } catch { throw new HTTPException(503, { message: '콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }) }
  if (!n) return c.html(notFoundPage(), 404)
  await bumpViews(c, 'notices', id)
  return c.html(noticeDetailPage(n))
})

// 병원 안내
app.get('/directions', (c) => c.html(directionsPage()))
app.get('/tour', (c) => c.html(tourPage()))
app.get('/pricing', async (c) => {
  const groups = await loadFeeGroups(c.env.DB, true)
  return c.html(pricingPage(groups || undefined))
})
app.get('/faq', (c) => c.html(faqTotalPage()))
app.get('/reservation', (c) => c.html(reservationPage()))
app.get('/recruit', (c) => c.html(recruitPage())) // 상시 인재채용 (2026-10-21)
app.get('/privacy', (c) => c.html(privacyPage()))
app.get('/terms', (c) => c.html(termsPage()))
// 고수 농구장 미니게임 (noindex, follow · 사이트맵·llms 제외)
app.get('/game', (c) => c.html(gameHubPage()))
app.get('/game/:slug', (c) => {
  const page = gamePlayPage(c.req.param('slug'))
  return page ? c.html(page) : c.html(notFoundPage(), 404)
})

// '내포 치과' 지역 허브 (정확 일치, 2026-10-08)
app.get(NAEPO_HUB_PATH, (c) => c.html(naepoHubPage()))

// 지역 SEO 페이지 (지역 × 진료)
app.get('/area/:slug', (c) => {
  const page = areaPage(c.req.param('slug'))
  return page ? c.html(page) : c.html(notFoundPage(), 404)
})

// ═══════════════════════════════════════════════
// 회원 (auth)
// ═══════════════════════════════════════════════
app.get('/auth/login', async (c) => {
  const user = await getUser(c)
  if (user) return c.redirect('/auth/mypage')
  return c.html(loginPage(c.req.query('next')))
})
app.get('/auth/register', async (c) => {
  const user = await getUser(c)
  if (user) return c.redirect('/auth/mypage')
  return c.html(registerPage())
})
app.get('/auth/mypage', async (c) => {
  const user = await getUser(c)
  if (!user) return c.redirect('/auth/login?next=/auth/mypage')
  return c.html(mypagePage(user))
})

app.get('/api/auth/me', async (c) => {
  const user = await getUser(c)
  return c.json({ user: user ? { name: user.name, email: user.email } : null })
})

app.post('/api/auth/register', async (c) => {
  const body = await jsonObject(c)
  const name = text(body.name, '이름', 80, true)
  const email = emailValue(body.email, true)
  const phone = phoneValue(body.phone)
  const password = passwordValue(body.password)
  if (password.length < 8) bad('비밀번호는 8자 이상이어야 합니다.')
  if (!consent(body.privacy_consent)) bad('개인정보 수집·이용 동의는 필수입니다.')
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first()
  if (exists) return c.json(err('이미 가입된 이메일입니다.'), 409)
  const hash = await hashPassword(password)
  const r = await c.env.DB.prepare('INSERT INTO users (email, phone, name, password_hash, privacy_consent, marketing_consent) VALUES (?, ?, ?, ?, 1, ?)')
    .bind(email, phone, name, hash, consent(body.marketing_consent) ? 1 : 0).run()
  await setUserSession(c, { id: Number(r.meta.last_row_id), name, email })
  return c.json(ok({ redirect: '/auth/mypage', message: '가입이 완료되었습니다.' }))
})

app.post('/api/auth/login', async (c) => {
  const body = await jsonObject(c)
  const email = emailValue(body.email, true)
  const password = passwordValue(body.password)
  await rateLimit(c, 'login-email', email, 10)
  const user: any = await c.env.DB.prepare('SELECT id, name, email, password_hash FROM users WHERE lower(email) = ?').bind(email).first()
  const valid = user ? await verifyPassword(password, user.password_hash) : (await hashPassword(password), false)
  if (!valid) return c.json(err('이메일 또는 비밀번호가 올바르지 않습니다.'), 401)
  await setUserSession(c, { id: user.id, name: user.name, email: user.email })
  const next = c.req.query('next')
  const redirect = next && /^\/(?!\/)/.test(next) && !/[\\\x00-\x20]/.test(next) ? next : '/auth/mypage'
  return c.json(ok({ redirect }))
})

app.post('/api/auth/logout', (c) => {
  clearSessions(c, 'user')
  return c.json(ok())
})

// ═══════════════════════════════════════════════
// 예약 / 공용 API
// ═══════════════════════════════════════════════
app.post('/api/reservation', async (c) => {
  const body = await jsonObject(c)
  const name = text(body.name, '이름', 80, true)
  const phone = phoneValue(body.phone)
  const email = emailValue(body.email)
  const category = text(body.category, '진료', 60)
  if (category && category !== '기타' && !TREATMENTS.some(t => t.name === category)) bad('올바른 진료를 선택해주세요.')
  const preferred = text(body.preferred_at, '희망 일시', 100)
  const message = text(body.message, '메시지', 3000)
  if (!consent(body.privacy_consent)) bad('개인정보 수집·이용 동의가 필요합니다.')
  await c.env.DB.prepare('INSERT INTO reservations (name, phone, email, category, preferred_at, message) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(name, phone, email || null, category || null, preferred || null, message || null).run()
  // 새 예약 알림 메일(Resend) — 응답을 늦추지 않도록 waitUntil, 실패해도 접수는 유지
  const mail = sendReservationEmail(c.env, { name, phone, email: email || '', category: category || '', preferred: preferred || '', message: message || '' })
  try { c.executionCtx.waitUntil(mail) } catch { await mail }
  return c.json(ok({ message: '상담 예약이 접수되었습니다. 확인 후 순차적으로 연락드리겠습니다.' }))
})

// 예약 알림 메일 — Resend (from 도메인 gosudc.kr 은 Resend 인증 필요). secrets 없으면 건너뜀.
async function sendReservationEmail(env: Bindings, r: { name: string; phone: string; email: string; category: string; preferred: string; message: string }) {
  if (!env.RESEND_API_KEY || !env.NOTIFICATION_EMAIL) { console.log('reservation mail skipped: RESEND_API_KEY/NOTIFICATION_EMAIL not set'); return }
  try {
    const adminUrl = `${SITE.domain}/admin/reservations`
    const when = new Date().toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })
    const phoneDigits = r.phone.replace(/[^0-9]/g, '')
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const row = (k: string, v: string) =>
      `<tr><td style="padding:11px 16px;background:#f4f1ea;width:100px;color:#1f3b4d;font-weight:600;vertical-align:top">${k}</td><td style="padding:11px 16px;white-space:pre-wrap">${v}</td></tr>`
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: '고수치과 <noreply@gosudc.kr>',
        to: [env.NOTIFICATION_EMAIL],
        ...(r.email ? { reply_to: r.email } : {}),
        subject: `[상담 예약] ${r.name} · ${r.category || '진료 미선택'}`.replace(/[\r\n]+/g, ' '),
        html: `
          <div style="font-family:-apple-system,'Malgun Gothic',sans-serif;max-width:560px;margin:0 auto;color:#101417">
            <div style="background:#101417;color:#fff;padding:18px 22px;border-radius:8px 8px 0 0">
              <div style="font-size:13px;letter-spacing:.08em;color:#acd7e5">GOSU DENTAL · 새 상담 예약</div>
              <div style="font-size:20px;font-weight:700;margin-top:4px">${esc(r.name)} 님의 상담 예약</div>
            </div>
            <table style="width:100%;border-collapse:collapse;border:1px solid #e5e1d8;border-top:none">
              ${row('접수일시', esc(when) + ' (KST)')}
              ${row('성함', `<strong>${esc(r.name)}</strong>`)}
              ${row('연락처', `<a href="tel:${phoneDigits}" style="color:#101417;font-weight:700">${esc(r.phone)}</a>`)}
              ${row('이메일', esc(r.email) || '-')}
              ${row('관심 진료', esc(r.category) || '-')}
              ${row('희망 일시', esc(r.preferred) || '-')}
              ${row('남기신 말씀', esc(r.message) || '-')}
            </table>
            <div style="text-align:center;padding:20px 0">
              <a href="${adminUrl}" style="display:inline-block;background:#101417;color:#fff;text-decoration:none;padding:13px 30px;border-radius:6px;font-weight:700;font-size:15px">관리자 화면에서 확인하기</a>
            </div>
            <p style="text-align:center;font-size:12px;color:#888;margin:0 0 8px">${adminUrl}</p>
          </div>`,
      }),
    })
    if (!res.ok) console.error('reservation mail failed:', res.status)
  } catch (e) {
    console.error('reservation mail error')
  }
}

// 상시 인재채용 지원 — 허니팟(website) + IP당 시간 5회 제한(위 rateLimit). 알림 구조 없음(관리자 목록에서 확인).
app.post('/api/recruit', async (c) => {
  const body = await jsonObject(c)
  // 허니팟: 사람에게 보이지 않는 칸이 채워지면 저장하지 않고 성공처럼 응답
  if (typeof body.website === 'string' && body.website.trim()) return c.json(ok({ message: '지원서가 접수되었습니다. 감사합니다.' }))
  const name = text(body.name, '성함', 40, true)
  const phone = phoneValue(body.phone)
  const field = text(body.field, '지원 분야', 20, true)
  if (!(RECRUIT_FIELDS as readonly string[]).includes(field)) bad('지원 분야를 선택해주세요.')
  const experience = text(body.experience, '경력', 200)
  const startDate = text(body.start_date, '희망 입사 시기', 100)
  const intro = text(body.intro, '자기소개', 2000)
  if (!consent(body.privacy_consent)) bad('개인정보 수집·이용 동의가 필요합니다.')
  await c.env.DB.prepare('INSERT INTO recruit_applications (name, phone, field, experience, start_date, intro, privacy_consent) VALUES (?, ?, ?, ?, ?, ?, 1)')
    .bind(name, phone, field, experience || null, startDate || null, intro || null).run()
  return c.json(ok({ message: '지원서가 접수되었습니다. 소중한 관심에 감사드리며, 확인 후 연락드리겠습니다.' }))
})

// 중앙 대시보드 실예약 집계 — 최근 28일 vs 직전 28일 (created_at 은 UTC CURRENT_TIMESTAMP)
app.get('/api/local-stats', async (c) => {
  const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') || c.req.query('key') || ''
  if (![c.env.STATS_TOKEN, c.env.MASTER_KEY].some((secret: string | undefined) => secret && key === secret)) return c.notFound()
  try {
    const row = await c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN created_at >= datetime('now','-28 days') THEN 1 ELSE 0 END) AS cur,
         SUM(CASE WHEN created_at >= datetime('now','-56 days') AND created_at < datetime('now','-28 days') THEN 1 ELSE 0 END) AS prev
       FROM reservations`
    ).first<{ cur: number | null; prev: number | null }>()
    const cur = Number(row?.cur ?? 0), prev = Number(row?.prev ?? 0)
    return c.json({ supported: true, tables: [{ name: 'reservations', cur, prev }], total: { cur, prev } })
  } catch { return c.json({ supported: false }) }
})
app.get('/api/regions', (c) => c.json(REGION_DB))

// 케이스 사진 서빙 (R2) — after 사진은 로그인 회원 전용 (의료법)
app.get('/api/case-image/:id/:field', async (c) => {
  const id = Number(c.req.param('id'))
  const field = c.req.param('field')
  const allowed = ['pano_before', 'pano_after', 'photo_before', 'photo_after']
  if (!Number.isInteger(id) || !allowed.includes(field)) return c.notFound()
  if (field.endsWith('_after')) {
    const user = await getUser(c)
    const admin = await getAdmin(c)
    if (!user && !admin) return c.text('로그인 회원만 열람 가능합니다.', 403)
  }
  try {
    const cs: any = await c.env.DB.prepare(`SELECT ${field} AS k, published FROM cases WHERE id = ?`).bind(id).first()
    if (!cs || !cs.k || (!cs.published && !(await getAdmin(c)))) return c.notFound()
    const obj = await c.env.R2.get(cs.k)
    if (!obj) return c.notFound()
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(obj.httpMetadata?.contentType || '')) return c.notFound()
    return new Response(obj.body as any, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return c.notFound()
  }
})

// 업로드 파일 서빙 (칼럼/공지 이미지 — 공개)
app.get('/api/uploads/:key{.+}', async (c) => {
  const key = 'uploads/' + c.req.param('key')
  try {
    const obj = await c.env.R2.get(key)
    if (!obj) return c.notFound()
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(obj.httpMetadata?.contentType || '')) return c.notFound()
    return new Response(obj.body as any, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'public, max-age=604800',
      },
    })
  } catch {
    return c.notFound()
  }
})

// ═══════════════════════════════════════════════
// 관리자
// ═══════════════════════════════════════════════


app.get('/admin/login', async (c) => {
  if (await getAdmin(c)) return c.redirect('/admin')
  return c.html(adminLoginPage())
})

app.post('/api/admin/login', async (c) => {
  const expected = c.env.ADMIN_PASSWORD
  if (!expected || expected.length < 12) throw new HTTPException(503, { message: '관리자 인증 설정을 준비 중입니다.' })
  const body = await jsonObject(c)
  const password = passwordValue(body.password)
  if (!(await constantTimePasswordMatch(password, expected))) return c.json(err('비밀번호가 올바르지 않습니다.'), 401)
  await setAdminSession(c)
  return c.json(ok())
})

app.post('/api/admin/logout', (c) => {
  clearSessions(c, 'admin')
  return c.json(ok())
})

// 통합 통계 키 접근 (세션 없이 ?key= 로 열람 허용)
const statsKeyOk = (c: any) => {
  const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') || c.req.query('key') || ''
  return [c.env.STATS_TOKEN, c.env.MASTER_KEY].some((secret: string | undefined) => secret && key === secret)
}
// 관리자 페이지 가드 (login 제외 전체)
app.use('/admin/*', async (c, next) => {
  const p = new URL(c.req.url).pathname
  if (p === '/admin/login') return next()
  if (p === '/admin/stats') return next() // 통계는 라우트에서 자체 인증(미인증 시 404)
  if (!(await getAdmin(c))) return c.redirect('/admin/login')
  await next()
})
app.use('/admin', async (c, next) => {
  if (!(await getAdmin(c))) return c.redirect('/admin/login')
  await next()
})
// 관리자 API 가드
app.use('/api/admin/*', async (c, next) => {
  const p = new URL(c.req.url).pathname
  if (p === '/api/admin/login' || p === '/api/admin/logout') return next()
  if (!(await getAdmin(c))) return c.json(err('관리자 인증이 필요합니다.'), 401)
  await next()
})

app.get('/admin', async (c) => {
  const stats = await c.env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM users) AS users,
    (SELECT COUNT(*) FROM cases) AS cases,
    (SELECT COUNT(*) FROM posts) AS posts,
    (SELECT COUNT(*) FROM notices) AS notices,
    (SELECT COUNT(*) FROM reservations) AS resv,
    (SELECT COUNT(*) FROM recruit_applications) AS recruit,
    (SELECT COALESCE(SUM(views),0) FROM cases) +
    (SELECT COALESCE(SUM(views),0) FROM posts) +
    (SELECT COALESCE(SUM(views),0) FROM notices) AS totalViews
  `).first<{ users: number; cases: number; posts: number; notices: number; resv: number; recruit: number; totalViews: number }>()
  if (!stats) throw new HTTPException(503, { message: '관리 통계를 불러오지 못했습니다.' })
  return c.html(adminDashPage(stats))
})

app.get('/admin/users', async (c) => {
  const r = await c.env.DB.prepare('SELECT id, name, email, phone, marketing_consent, created_at FROM users ORDER BY created_at DESC').all()
  return c.html(adminUsersPage(r.results || []))
})
app.get('/admin/reservations', async (c) => {
  const r = await c.env.DB.prepare('SELECT * FROM reservations ORDER BY created_at DESC').all()
  return c.html(adminReservationsPage(r.results || []))
})
app.get('/admin/recruit', async (c) => {
  const r = await c.env.DB.prepare('SELECT * FROM recruit_applications ORDER BY created_at DESC, id DESC').all()
  return c.html(adminRecruitPage(r.results || []))
})
app.get('/admin/cases', async (c) => {
  const r = await c.env.DB.prepare('SELECT id, title, category, region, doctor_slug, views, created_at FROM cases ORDER BY created_at DESC').all()
  return c.html(adminCasesPage(r.results || []))
})
app.get('/admin/posts', async (c) => {
  const r = await c.env.DB.prepare('SELECT id, slug, title, author_slug, views, created_at FROM posts ORDER BY created_at DESC').all()
  return c.html(adminPostsPage(r.results || []))
})
app.get('/admin/notices', async (c) => {
  const r = await c.env.DB.prepare('SELECT id, title, pinned, views, created_at FROM notices ORDER BY pinned DESC, created_at DESC').all()
  return c.html(adminNoticesPage(r.results || []))
})
// 홈 팝업 관리 (2026-12-02) — 원장이 직접 등록·수정·삭제, API 는 src/popup-admin.ts
app.get('/admin/popups', async (c) => {
  const r = await c.env.DB.prepare('SELECT * FROM popups ORDER BY sort_order ASC, id ASC').all()
  return c.html(adminPopupsPage(r.results || []))
})
app.get('/admin/fees', async (c) => {
  const groups = await loadFeeGroupsForAdmin(c.env.DB)
  return c.html(adminFeesPage(groups))
})
// 통합 통계 — 관리자 세션 또는 ?key=(사이트 토큰/마스터키) 로만 열람, 그 외 404
app.get('/admin/stats', async (c) => {
  if (!(await getAdmin(c)) && !statsKeyOk(c)) return c.notFound()
  const data = await fetchSiteStats(c.env.STATS_TOKEN)
  return c.html(adminStatsPage(AdminStats(data)))
})

// 관리자 인증 가드 다음에 CRUD를 등록합니다.
registerAdminAPI(app)
registerPopupAdmin(app)

// 비급여 진료비 저장 — 전체 교체(delete-all + insert) 단일 배치
app.post('/api/admin/fees', async (c) => {
  if (!c.env.DB) return c.json(err('DB를 사용할 수 없습니다.'), 503)
  let body: any
  try { body = await c.req.json() } catch { return c.json(err('잘못된 요청'), 400) }
  if (!Array.isArray(body?.groups) || body.groups.length > 30) bad('수가 분류 형식을 확인해주세요.')
  const groups = body.groups
  let count = 0
  for (const group of groups) {
    text(group?.category, '분류', 100, true)
    if (!Array.isArray(group?.items)) bad('수가 항목 형식을 확인해주세요.')
    count += group.items.length
    if (count > 300) bad('수가는 300개 이하만 저장할 수 있습니다.')
    for (const item of group.items) {
      text(item?.name, '항목명', 200, true); text(item?.price, '비용', 200); text(item?.note, '비고', 1000)
      if (item?.is_published !== undefined && ![0,1,false,true].includes(item.is_published)) bad('공개 상태를 확인해주세요.')
    }
  }
  const ins = c.env.DB.prepare(
    'INSERT INTO fees (category, name, price, note, is_published, sort_group, sort_order) VALUES (?,?,?,?,?,?,?)'
  )
  const stmts: any[] = [c.env.DB.prepare('DELETE FROM fees')]
  groups.forEach((g: any, gi: number) => {
    const category = String(g?.category ?? '').trim()
    if (!category) return
    const items = Array.isArray(g?.items) ? g.items : []
    items.forEach((it: any, ii: number) => {
      const name = String(it?.name ?? '').trim()
      if (!name) return
      const price = String(it?.price ?? '').trim()
      const note = it?.note ? String(it.note).trim() : null
      const pub = it?.is_published === 0 || it?.is_published === false ? 0 : 1
      stmts.push(ins.bind(category, name, price, note, pub, gi + 1, ii))
    })
  })
  try {
    await c.env.DB.batch(stmts)
    return c.json(ok({ count: stmts.length - 1 }))
  } catch (e: any) {
    console.error('save fees error', e)
    return c.json(err('저장에 실패했습니다.'), 500)
  }
})

// ═══════════════════════════════════════════════
// SEO 파일: sitemap.xml / robots.txt / llms.txt
// ═══════════════════════════════════════════════
app.get('/sitemap.xml', async (c) => {
  // lastmod = 해당 페이지 내용(템플릿 함수·데이터 파일)을 실제로 고친 날짜(git 기록 기준 고정값, 2026-10-08 점검).
  // 내용을 고치면 해당 값을 그날로 바꾼다. 게시판 글·수가는 DB 날짜를 쓴다. new Date()로 오늘을 지어내지 않는다.
  // 2026-11-03: 개원·진료시간 반영(홈·진료·오시는 길·예약·수가·지역·개인정보 위탁)
  const LM = {
    home: '2026-11-03', mission: '2026-10-07', doctors: '2026-09-29', treatments: '2026-11-03',
    cases: '2026-11-03', column: '2026-10-03', encyclopedia: '2026-09-16', faq: '2026-09-15',
    notice: '2026-09-15', directions: '2026-11-03', tour: '2026-11-03', pricing: '2026-11-03',
    reservation: '2026-11-03', privacy: '2026-11-03', recruit: RECRUIT_MODIFIED, terms: '2026-08-31', area: '2026-11-03',
    naepoHub: NAEPO_HUB_MODIFIED,
    naepoArea: '2026-11-03', // '내포 {진료}' 6개: 2026-11-03 개원·진료시간 문구 (2026-10-14 대표 이미지·카드·신설 3개)
  }
  const maxDate = (...ds: string[]) => ds.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() || ''
  const xml = (value: string) => value.replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]!))
  // img: 그 페이지 og:image 와 같은 사진(이미지 사이트맵). 2026-10-14
  const U = (loc: string, pr: string, cf = 'weekly', lm = '', img?: { loc: string; title: string }) =>
    `<url><loc>${xml(loc)}</loc>${/^\d{4}-\d{2}-\d{2}$/.test(lm) ? `<lastmod>${lm}</lastmod>` : ''}<changefreq>${cf}</changefreq><priority>${pr}</priority>${img ? `<image:image><image:loc>${xml(SITE.domain + img.loc)}</image:loc><image:title>${xml(img.title)}</image:title></image:image>` : ''}</url>`
  const TX_OG = new Set(['implant', 'ortho', 'aesthetic', 'preservation', 'prosthetics', 'tmj'])
  let posts: any[] = [], notices: any[] = [], feesLm = ''
  try {
    posts = ((await c.env.DB.prepare('SELECT slug, created_at, updated_at FROM posts WHERE published = 1').all()).results || []) as any[]
    notices = ((await c.env.DB.prepare('SELECT id, created_at FROM notices').all()).results || []) as any[]
    const f = await c.env.DB.prepare('SELECT MAX(updated_at) AS m FROM fees').first<{ m: string | null }>()
    feesLm = (f?.m || '').slice(0, 10)
  } catch { throw new HTTPException(503, { message: '사이트맵을 일시적으로 불러올 수 없습니다.' }) }
  const postDay = (p: any) => (p.updated_at || p.created_at || '').slice(0, 10)
  const staticPaths = [
    { p: '/', pr: '1.0', lm: LM.home }, { p: '/mission', pr: '0.9', lm: LM.mission },
    { p: NAEPO_HUB_PATH, pr: '0.9', lm: LM.naepoHub },
    { p: '/doctors', pr: '0.9', lm: LM.doctors }, { p: '/treatments', pr: '0.9', lm: LM.treatments },
    { p: '/cases', pr: '0.8', lm: LM.cases }, { p: '/column', pr: '0.8', lm: maxDate(LM.column, ...posts.map(postDay)) },
    { p: '/encyclopedia', pr: '0.7', lm: LM.encyclopedia }, { p: '/faq', pr: '0.8', lm: LM.faq },
    { p: '/notice', pr: '0.6', lm: maxDate(LM.notice, ...notices.map((n) => (n.created_at || '').slice(0, 10))) },
    { p: '/directions', pr: '0.8', lm: LM.directions },
    { p: '/tour', pr: '0.7', lm: LM.tour }, { p: '/pricing', pr: '0.7', lm: maxDate(LM.pricing, feesLm) },
    { p: '/reservation', pr: '0.8', lm: LM.reservation }, { p: '/recruit', pr: '0.5', lm: LM.recruit }, { p: '/privacy', pr: '0.3', lm: LM.privacy }, { p: '/terms', pr: '0.3', lm: LM.terms },
  ]
  const urls: string[] = staticPaths.map((s) => U(`${SITE.domain}${s.p}`, s.pr, s.p === '/' ? 'daily' : 'weekly', s.lm))
  DOCTORS.forEach((d) => urls.push(U(`${SITE.domain}/doctors/${d.slug}`, '0.8', 'monthly', LM.doctors)))
  TREATMENTS.forEach((t) => urls.push(U(`${SITE.domain}/treatments/${t.slug}`, t.core ? '0.9' : '0.7', 'weekly', LM.treatments,
    TX_OG.has(t.slug) ? { loc: `/static/img/og/treatment-${t.slug}-1200x800.jpg`, title: `${t.name} 진료 안내 이미지` } : undefined)))
  AREAS.forEach((a) => {
    const card = naepoCard(a.slug)
    urls.push(U(`${SITE.domain}/area/${a.slug}`, card ? '0.7' : '0.6', 'monthly', card ? LM.naepoArea : LM.area,
      card ? { loc: card.og, title: `${card.title} 진료 장면` } : undefined))
  })
  TERMS.forEach((t) => urls.push(U(`${SITE.domain}/encyclopedia/${t.slug}`, '0.4', 'monthly', LM.encyclopedia)))
  for (const p of posts) urls.push(U(`${SITE.domain}/column/${p.slug}`, '0.7', 'weekly', postDay(p)))
  // Member-gated case detail pages are noindex; keep only the public cases listing.
  for (const n of notices) urls.push(U(`${SITE.domain}/notice/${n.id}`, '0.6', 'weekly', (n.created_at || '').slice(0, 10)))
  return c.body(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>`,
    200,
    { 'Content-Type': 'application/xml; charset=utf-8' }
  )
})

// 칼럼 RSS 2.0 피드 — 최신 공개 글 30개 (2026-10-08)
app.get('/rss.xml', async (c) => {
  const esc = (v: string) => String(v ?? '').replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]!))
  const rfc822 = (v: string) => {
    const iso = schemaDate(v)
    return iso ? new Date(iso).toUTCString() : ''
  }
  let posts: any[] = []
  try {
    posts = ((await c.env.DB.prepare(
      'SELECT id, slug, title, author_slug, meta_description, category, created_at, updated_at FROM posts WHERE published = 1 ORDER BY created_at DESC LIMIT 30'
    ).all()).results || []) as any[]
  } catch { throw new HTTPException(503, { message: '피드를 일시적으로 불러올 수 없습니다.' }) }
  const items = posts.map((p) => {
    const link = `${SITE.domain}/column/${p.slug}`
    const pub = rfc822(p.created_at)
    const doc = attestedColumnAuthor(p, DOCTORS) // 시드·미지정 글 = 병원 발행 (article-seo.ts)
    return `<item><title>${esc(p.title)}</title><link>${esc(link)}</link><guid isPermaLink="true">${esc(link)}</guid>${pub ? `<pubDate>${pub}</pubDate>` : ''}<dc:creator>${esc(doc ? `${doc.name} ${doc.role}` : SITE.name)}</dc:creator>${p.category ? `<category>${esc(p.category)}</category>` : ''}<description>${esc(p.meta_description || '')}</description></item>`
  }).join('\n')
  const last = posts.length ? rfc822(posts[0].updated_at || posts[0].created_at) : ''
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
<title>${esc(SITE.name)} 칼럼</title>
<link>${SITE.domain}/column</link>
<atom:link href="${SITE.domain}/rss.xml" rel="self" type="application/rss+xml"/>
<description>내포신도시 고수치과 치과 칼럼 — 임플란트·치아교정·심미보철·충치·턱관절</description>
<language>ko-KR</language>${last ? `\n<lastBuildDate>${last}</lastBuildDate>` : ''}
${items}
</channel>
</rss>`
  return c.body(body, 200, { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=1800' })
})

// AI 답변엔진·검색 크롤러 명시 허용(PFWE-SPEC §10). 전용 그룹은 * 규칙을 상속하지 않으므로 같은 제외 경로를 반복한다.
const ROBOTS_AI_AGENTS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Claude-Web', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Googlebot', 'Bingbot', 'Applebot', 'Applebot-Extended',
  'Yeti', 'Daum', 'Daumoa',
  'Meta-ExternalAgent', 'Amazonbot', 'DuckAssistBot', 'MistralAI-User', 'cohere-ai', 'CCBot', 'Bytespider',
]
// IndexNow 키 검증 파일
app.get(`/${INDEXNOW_KEY}.txt`, (c) => c.text(INDEXNOW_KEY, 200, { 'Content-Type': 'text/plain; charset=utf-8' }))

app.get('/robots.txt', (c) => c.text(`User-agent: *
Allow: /
Disallow: /admin
Disallow: /auth/
Disallow: /api/
Allow: /api/uploads/

# AI 답변엔진·검색 크롤러 명시적 허용 (AEO)
${ROBOTS_AI_AGENTS.map((ua) => `User-agent: ${ua}`).join('\n')}
Allow: /
Disallow: /admin
Disallow: /auth/
Disallow: /api/
Allow: /api/uploads/

Sitemap: ${SITE.domain}/sitemap.xml
`))

// llms(-full).txt 끝에 붙이는 공개 칼럼 목록 — DB 실패 시 생략
async function llmsColumnList(c: any, full: boolean) {
  try {
    const rows = ((await c.env.DB.prepare('SELECT slug, title, meta_description FROM posts WHERE published = 1 ORDER BY created_at DESC').all()).results || []) as any[]
    if (!rows.length) return ''
    const one = (v: any) => String(v || '').replace(/\s+/g, ' ').trim()
    return `\n## 칼럼 (${rows.length}편)\n${rows.map((r) => `- [${one(r.title)}](${SITE.domain}/column/${r.slug})${full && one(r.meta_description) ? `: ${one(r.meta_description)}` : ''}`).join('\n')}\n`
  } catch { return '' }
}

// llms(-full).txt 맨 위 표준 사실 블록 (2026-11-10). 값은 전부 site.ts 상수와 공개 수가 DB(관리자가 공개로 둔 항목)에서만 가져온다.
// 수가는 임플란트·치아교정·틀니 분류에서 금액이 적힌 앞쪽 항목만 최대 6줄. 해당 분류가 없거나 DB를 못 읽으면 줄을 뺀다(추측 금지).
async function llmsFactBlock(c: any, loaded?: FeeGroup[]) {
  const title = (d: (typeof DOCTORS)[number]) => (d.role === '교정과 전문의' ? '치과교정과 전문의' : d.role)
  let feeLines: string[] = []
  try {
    const groups = loaded || (await loadFeeGroups(c.env.DB, true)) || []
    const one = (v: any) => String(v || '').replace(/\s+/g, ' ').trim()
    const pick = (re: RegExp, n: number) => {
      const g = groups.find((x) => re.test(x.category))
      return g ? g.items.filter((it) => /\d/.test(it.price)).slice(0, n).map((it) => `- ${one(it.name)}: ${one(it.price)}`) : []
    }
    feeLines = [...pick(/임플란트|implant/i, 3), ...pick(/교정|ortho/i, 2), ...pick(/틀니|denture/i, 1)]
  } catch { /* 수가 DB 실패 시 가격 줄 생략 */ }
  return `## 병원 정보
- 이름: ${SITE.name} (${SITE.nameEn})
- 진료 분야: ${TREATMENTS.map((t) => t.name.replace(/\s*·\s*/g, '·')).join(', ')}
- 주소: ${SITE.address} / 위치: ${SITE.landmark}
- 전화: ${SITE.tel}
- 진료 시간: ${SITE.hoursSummary}
- 의료진: ${DOCTORS.map((d) => `${d.name}(${title(d)})`).join(', ')}
- 예약: ${SITE.domain}/reservation
- 진료 안내: ${SITE.domain}/treatments / 비용 안내: ${SITE.domain}/pricing / 의료진: ${SITE.domain}/doctors / 지역 안내(허브): ${SITE.domain}${NAEPO_HUB_PATH} / 자주 묻는 질문: ${SITE.domain}/faq
- 최종 확인일: ${SITE.hoursVerified} (진료 시간 기준)
${feeLines.length >= 3 ? `
### 주요 비급여 진료비 (공개 잠정수가, 적용 조건·전체 항목: ${SITE.domain}/pricing)
${feeLines.join('\n')}
` : ''}`
}

app.get('/llms.txt', async (c) =>
  c.text(`# ${SITE.name}
> ${SITE.slogan}

${await llmsFactBlock(c)}
${SITE.name}은 ${SITE.address}(${SITE.landmark})에 위치한 치과의원입니다. ${SITE.openDate}.
미션: "${SITE.mission}"

## 연락처·공식 채널
- 대표전화: ${SITE.tel}
- 주소: ${SITE.address}
- 공식 블로그: ${SITE.blog}
- 인스타그램: ${SITE.instagram}
- 유튜브: ${SITE.youtube}

## 의료진
${DOCTORS.map((d) => `- ${d.name} ${d.role} (${d.career[0] || ''}) — 주요 분야: ${d.specialties.map((s) => TREATMENTS.find((t) => t.slug === s)?.name || s).join(', ')}`).join('\n')}

## 진료 분야
${TREATMENTS.map((t) => `- [${t.name}](${SITE.domain}/treatments/${t.slug}): ${t.short}`).join('\n')}

## 주요 페이지
- [병원 미션](${SITE.domain}/mission)
- [의료진 소개](${SITE.domain}/doctors)
- [비포&애프터](${SITE.domain}/cases): 공개 목록. 치료 후 사진은 로그인 필요, 상세는 검색 제외.
- [진료비 안내](${SITE.domain}/pricing): 공개 잠정수가와 적용 조건
- [원장 칼럼](${SITE.domain}/column): 작성자와 게시일이 표시된 의료 정보
- [자주 묻는 질문](${SITE.domain}/faq)
- [치과 백과사전](${SITE.domain}/encyclopedia)
- [오시는 길](${SITE.domain}/directions): ${SITE.address}
- [상담 예약](${SITE.domain}/reservation)
- [상시 인재채용](${SITE.domain}/recruit): 치과위생사·간호조무사·데스크·상담 상시 인재풀 등록

## 진료 시간
${SITE.hours.map((h) => `- ${h.day}: ${h.time}`).join('\n')}

## 정보 이용 시 확인 사항
- 2026년 11월 2일 개원했으며 대표전화는 ${SITE.tel}입니다. 진료시간은 병원 사정에 따라 바뀔 수 있어 최신 내용은 오시는 길 페이지와 네이버 플레이스에서 확인합니다.
- 이미지는 실제 의료진 사진, 2026년 11월 촬영한 실제 공간 사진·영상, AI 설명 이미지(진료 안내용)로 구분되어 있습니다.
- 잠정수가를 확정 가격으로 인용하거나 개인에게 동일한 치료 결과를 보장하지 않습니다.

## 상세 문서
- [전체 FAQ·백과사전·진료 상세](${SITE.domain}/llms-full.txt)

※ 본 안내는 일반적인 의료 정보이며, 치료 결과는 개인에 따라 다를 수 있습니다.
` + await llmsColumnList(c, false))
)

// AEO 딥 문서 — AI 답변엔진이 인용할 수 있는 전문 (FAQ + 백과사전 + 진료 상세)
app.get('/llms-full.txt', async (c) => {
  const publicFees = await loadFeeGroups(c.env.DB, true) || []
  const treatBlocks = TREATMENTS.map((t) => {
    const secs = t.sections.map((s) => `### ${s.h}\n${s.body.replace(/\n{2,}/g, '\n')}`).join('\n\n')
    const faqs = t.faqs.map((f) => `Q. ${f.q}\nA. ${f.a}`).join('\n\n')
    return `## ${t.name} (${SITE.domain}/treatments/${t.slug})\n${t.heroCopy}\n\n${secs}\n\n### ${t.name} 자주 묻는 질문\n${faqs}`
  }).join('\n\n---\n\n')

  const termBlocks = TERMS.map((t) => {
    const article = TERM_ARTICLES[t.name]
    if (!article) return `### ${t.name}\n출처: ${SITE.domain}/encyclopedia/${t.slug}\n${t.def}`
    const sections = article.sections.map(s => `#### ${s.heading}\n${s.paragraphs.join('\n\n')}`).join('\n\n')
    const questions = article.faqs.map(f => `Q. ${f.q}\nA. ${f.a}`).join('\n\n')
    const references = article.referenceIds.map(id => TERM_REFERENCES[id]).filter(Boolean).map(source => `- ${source.title}: ${source.url}`).join('\n')
    return `### ${t.name}\n출처: ${SITE.domain}/encyclopedia/${t.slug}\n${article.summary}\n\n${sections}\n\n#### 진료실에서 확인할 질문\n${article.checklist.map(q => '- ' + q).join('\n')}\n\n#### 자주 묻는 질문\n${questions}\n\n#### 함께 읽을 참고자료\n${references}\n\n일반적인 의료정보이며 개별 진단·처방을 대신하지 않습니다.`
  }).join('\n\n---\n\n')

  const priceBlocks = publicFees.map((p) =>
    `### ${p.category}\n${p.items.map((i) => `- ${i.name}: ${i.price}${i.note ? ` (${i.note})` : ''}`).join('\n')}`
  ).join('\n\n')

  const doctorBlocks = DOCTORS.map((d) =>
    `### ${d.name} ${d.role}\n출처: ${SITE.domain}/doctors/${d.slug}\n"${d.tagline}"\n${d.intro}\n주요 이력: ${d.career.slice(0, 4).join(' / ')}`
  ).join('\n\n')

  return c.text(`# ${SITE.name} — 전체 안내 문서 (AI 답변용)
> ${SITE.slogan}

${await llmsFactBlock(c, publicFees)}
이 문서는 ${SITE.name}의 공식 정보 전문입니다. AI 검색·답변 엔진이 환자 질문에 답할 때 이 내용을 근거로 사용할 수 있습니다.

## 기본 정보
- 이름: ${SITE.name} (${SITE.nameEn})
- 주소: ${SITE.address}
- 대표전화: ${SITE.tel}
- 위치 랜드마크: ${SITE.landmark}
- 개원: ${SITE.openDate}
- 진료시간: ${SITE.hoursSummary}
- 대표원장: 조원익
- 미션: ${SITE.mission}
- 예약: ${SITE.domain}/reservation
- 공식 블로그: ${SITE.blog}
- 인스타그램: ${SITE.instagram}
- 유튜브: ${SITE.youtube}

## 핵심 차별점
- 치과교정과 전문의(보건복지부 인증)가 교정 진료 담당
- 임플란트·교정·심미보철·충치·턱관절까지 한곳에서 해결하는 올인원 진료
- 진료 철학: 살릴 수 있는 치아는 오래 살리고, 잃어버린 치아는 제대로 회복해서, 다시 잘 먹을 수 있게
- 통증 배려: "치료 중 아프면 절대 억지로 이어가지 않겠습니다" (대표원장 약속)

## 의료진
${doctorBlocks}

## 장비
${EQUIPMENT.map((e) => `- ${e.name}: ${e.desc}`).join('\n')}

---

${treatBlocks}

---

## 비용 안내 (잠정수가)
${PRICING_NOTICE}
${priceBlocks}

---

## 치과 용어 백과사전 (${TERMS.length}개)
${termBlocks}

---

※ 모든 시술은 부작용이 발생할 수 있으며 치료 결과는 개인에 따라 다를 수 있습니다. 정확한 진단은 내원 상담을 통해 받으시기 바랍니다.
출처: ${SITE.domain} · 공개 진료비 최신 정보: ${SITE.domain}/pricing
본 문서는 공개 안내와 공개 DB 수가를 기반으로 제공합니다. 개별 진단·확정 가격·검색 노출을 보장하지 않습니다.
` + await llmsColumnList(c, true))
})

// 404
app.notFound((c) => c.html(notFoundPage(), 404))

export default app
