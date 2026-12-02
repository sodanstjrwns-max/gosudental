// 홈 팝업 관리 API (2026-12-02) — /api/admin/* 관리자 인증 가드 뒤에 등록한다(index.tsx registerPopupAdmin).
// - 이미지: JPG·PNG·WebP 8MB 이하, 실제 파일 서명 검사 후 R2 uploads/popups/<날짜>-<무작위>.<확장자> 에 저장.
//   가로·세로는 브라우저가 읽은 값(사진 회전 반영)을 쓰고, 없으면 파일 머리에서 읽는다.
// - 저장할 때마다 홈 팝업 메모리·지역 캐시를 비운다(src/popup.ts invalidateHomePopups).
// - 지운 팝업·바꾼 이미지의 R2 파일은 DB 반영이 끝난 뒤 지운다(실패해도 화면은 깨지지 않음).
import type { Hono, Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { Bindings } from './auth'
import { bad, text, positiveId, jsonObject, validateImage } from './security'
import { imageSizeFromBytes } from './article-seo'
import { invalidateHomePopups, popupLinkOk, POPUP_KEY_RE } from './popup'

type App = Hono<{ Bindings: Bindings }>
export const POPUP_MAX_BYTES = 8 * 1024 * 1024
const ok = (extra = {}) => ({ ok: true, ...extra })
const missing = () => new HTTPException(404, { message: '팝업을 찾을 수 없습니다. 목록을 새로 고쳐 주세요.' })

/** 한국 날짜 'YYYY-MM-DD' — 달력에 없는 날은 거절 */
export function popupDate(value: unknown, label: string) {
  const s = text(value, label, 10, true)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) bad(`${label}을(를) 달력에서 골라 주세요.`)
  const d = new Date(s + 'T00:00:00Z')
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== s) bad(`${label}이(가) 달력에 없는 날짜입니다.`)
  return s
}
function intIn(value: unknown, min: number, max: number) {
  const s = String(value ?? '').trim()
  if (!/^\d{1,6}$/.test(s)) return null
  const n = Number(s)
  return n >= min && n <= max ? n : null
}
const isOn = (v: unknown) => v === '1' || v === 'on' || v === 'true' || v === true || v === 1

/** 공통 입력(기간·글자·링크·공개) */
export function popupFields(fd: FormData) {
  const start = popupDate(fd.get('start_date'), '보이기 시작하는 날')
  const end = popupDate(fd.get('end_date'), '마지막으로 보이는 날')
  if (end < start) bad('마지막 날이 시작하는 날보다 빠릅니다. 날짜를 다시 골라 주세요.')
  const alt = text(fd.get('alt'), '이미지 속 글자', 3000, true)
  const link = text(fd.get('link_url'), '누르면 이동할 주소', 500)
  if (link && !popupLinkOk(link)) bad('누르면 이동할 주소는 /reservation 처럼 / 로 시작하거나 https:// 로 시작하게 적어 주세요.')
  return { start, end, alt, link: link || null, enabled: isOn(fd.get('enabled')) ? 1 : 0 }
}

async function storeImage(env: Bindings, file: unknown, fd: FormData) {
  if (!(file instanceof File) || !file.size) return null
  const { bytes, ext, mime } = await validateImage(file, POPUP_MAX_BYTES)
  let width = intIn(fd.get('width'), 1, 19999), height = intIn(fd.get('height'), 1, 19999)
  if (!width || !height) {
    const size = imageSizeFromBytes(bytes)
    if (!size) bad('이미지 크기를 읽지 못했습니다. 다른 파일로 다시 시도해 주세요.')
    width = size.width; height = size.height
  }
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '')
  const key = `uploads/popups/${day}-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}.${ext}`
  await env.R2.put(key, bytes, { httpMetadata: { contentType: mime } })
  return { key, width, height }
}
async function dropImage(env: Bindings, key: string | null | undefined) {
  if (!key || !POPUP_KEY_RE.test(key)) return
  try { await env.R2.delete(key) } catch { console.error('popup image cleanup failed') }
}
async function refresh(c: Context<{ Bindings: Bindings }>) {
  const origin = new URL(c.req.url).origin
  try { c.executionCtx.waitUntil(invalidateHomePopups(origin)) } catch { await invalidateHomePopups(origin) }
}

export function registerPopupAdmin(app: App) {
  // 새 팝업 (multipart) — position=first 면 맨 앞, 아니면 맨 뒤
  app.post('/api/admin/popups', async (c) => {
    const fd = await c.req.formData()
    const f = popupFields(fd)
    const img = await storeImage(c.env, fd.get('image'), fd)
    if (!img) bad('팝업 이미지를 골라 주세요.')
    try {
      const edge: any = await c.env.DB.prepare('SELECT MIN(sort_order) AS lo, MAX(sort_order) AS hi FROM popups').first()
      const order = fd.get('position') === 'first' ? Number(edge?.lo ?? 10) - 10 : Number(edge?.hi ?? 0) + 10
      const r = await c.env.DB.prepare('INSERT INTO popups (image_key, width, height, alt, link_url, start_date, end_date, enabled, sort_order) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(img.key, img.width, img.height, f.alt, f.link, f.start, f.end, f.enabled, order).run()
      await refresh(c)
      return c.json(ok({ id: Number(r.meta.last_row_id) }))
    } catch (e) { await dropImage(c.env, img.key); throw e }
  })

  // 수정 (multipart) — 새 이미지를 고르지 않으면 기존 이미지·크기 유지
  app.put('/api/admin/popups/:id', async (c) => {
    const id = positiveId(c.req.param('id'))
    const existing: any = await c.env.DB.prepare('SELECT id, image_key FROM popups WHERE id = ?').bind(id).first()
    if (!existing) throw missing()
    const fd = await c.req.formData()
    const f = popupFields(fd)
    const img = await storeImage(c.env, fd.get('image'), fd)
    try {
      if (img) {
        await c.env.DB.prepare('UPDATE popups SET image_key=?, width=?, height=?, alt=?, link_url=?, start_date=?, end_date=?, enabled=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .bind(img.key, img.width, img.height, f.alt, f.link, f.start, f.end, f.enabled, id).run()
      } else {
        await c.env.DB.prepare('UPDATE popups SET alt=?, link_url=?, start_date=?, end_date=?, enabled=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .bind(f.alt, f.link, f.start, f.end, f.enabled, id).run()
      }
    } catch (e) { if (img) await dropImage(c.env, img.key); throw e }
    if (img) await dropImage(c.env, existing.image_key)
    await refresh(c)
    return c.json(ok({ id }))
  })

  // 공개/숨김만 바꾸기 (JSON {enabled: 0|1})
  app.put('/api/admin/popups/:id/enabled', async (c) => {
    const id = positiveId(c.req.param('id'))
    const body = await jsonObject(c)
    if (![0, 1, true, false].includes(body.enabled as any)) bad('공개 여부를 올바르게 보내 주세요.')
    const r = await c.env.DB.prepare('UPDATE popups SET enabled=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(body.enabled ? 1 : 0, id).run()
    if (!r.meta.changes) throw missing()
    await refresh(c)
    return c.json(ok())
  })

  // 순서 저장 (JSON {ids:[앞에서부터 id…]}) — 10, 20, 30… 으로 다시 매긴다
  app.put('/api/admin/popups-order', async (c) => {
    const body = await jsonObject(c)
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => positiveId(v)) : bad('순서 목록이 필요합니다.')
    if (!ids.length || ids.length > 200 || new Set(ids).size !== ids.length) bad('순서 목록을 확인해 주세요.')
    const stmt = c.env.DB.prepare('UPDATE popups SET sort_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
    await c.env.DB.batch(ids.map((id, i) => stmt.bind((i + 1) * 10, id)))
    await refresh(c)
    return c.json(ok())
  })

  app.delete('/api/admin/popups/:id', async (c) => {
    const id = positiveId(c.req.param('id'))
    const item: any = await c.env.DB.prepare('SELECT id, image_key FROM popups WHERE id = ?').bind(id).first()
    if (!item) throw missing()
    await c.env.DB.prepare('DELETE FROM popups WHERE id = ?').bind(id).run()
    await dropImage(c.env, item.image_key)
    await refresh(c)
    return c.json(ok())
  })
}
