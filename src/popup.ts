// 홈 팝업 배너 — 데이터는 D1 표 popups(관리자 /admin/popups 에서 원장이 직접 관리, 2026-12-02)
// - 게시 기간은 서버가 한국 날짜로 판정: enabled=1 AND start_date <= 오늘 <= end_date, sort_order·id 순.
// - D1 은 미국 동부(ENAM)라 홈 요청마다 묻지 않는다: 작업 단위 메모리 30초 → 지역 캐시(caches.default) 60초 → D1.
//   관리자에서 저장하면 그 자리의 메모리·지역 캐시는 바로 비우고, 다른 지역은 늦어도 1~2분 안에 바뀐다.
//   캐시에는 공개 중인 팝업의 공개 정보(이미지 주소·크기·글자·링크)만 들어간다. 홈 응답 캐시 헤더는 그대로(public, 재검증).
// - D1 을 못 읽으면 src/data/popups.ts 의 비상용 목록(평소 비어 있음)을 쓴다.
// - 손으로 넣기: R2 gosudental-bucket 에 uploads/popups/<새 이름>.webp 를 올리고 popups 표에 한 줄 INSERT
//   (형식은 migrations/0006_popups.sql). 이미지 주소는 /api/<image_key>, 1년 캐시라 같은 키를 다시 쓰지 않는다.
// - 이미지는 열릴 때 data-src → src 로 넣어 첫 화면(LCP)을 막지 않는다.
// - '오늘 하루 보지 않기'는 localStorage(KST 날짜), 저장소가 막혀 있으면 이번 방문만 닫힌다.
// - Lenis(홈 스크롤 연출)가 팝업 안 스크롤·스와이프를 가로채지 않게 data-lenis-prevent.
import { html, raw } from 'hono/html'
import { activePopups, type PopupItem } from './data/popups'

export type HomePopup = Pick<PopupItem, 'src' | 'width' | 'height' | 'alt' | 'link'>

/** R2 키 형식 — 관리자 업로드·손 입력 모두 이 형식만 화면에 낸다 */
export const POPUP_KEY_RE = /^uploads\/popups\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(?:webp|jpg|png)$/
/** 누르면 이동할 주소 — 사이트 안 경로(/…) 또는 http(s)·tel 주소만 */
export function popupLinkOk(v: string) {
  return /^(?:https?:\/\/[^\s/]|\/(?!\/)|tel:[0-9+-])/i.test(v) && !/[\\\x00-\x20<>"']/.test(v) && v.length <= 500
}

export function kstToday(now: Date = new Date()) {
  return new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10)
}

export const LIVE_POPUPS_SQL = `SELECT image_key, width, height, alt, link_url FROM popups
  WHERE enabled = 1 AND start_date <= ?1 AND end_date >= ?1
  ORDER BY sort_order ASC, id ASC LIMIT 12`

export function rowToHomePopup(r: any): HomePopup | null {
  const key = String(r?.image_key || '')
  const width = Number(r?.width), height = Number(r?.height)
  if (!POPUP_KEY_RE.test(key) || !(width > 0 && height > 0)) return null
  const link = r?.link_url ? String(r.link_url).trim() : ''
  return { src: '/api/' + key, width, height, alt: String(r?.alt || ''), link: link && popupLinkOk(link) ? link : null }
}

const MEMO_MS = 30_000
let memo: { day: string; at: number; items: HomePopup[] } | null = null
// 지역 캐시 열쇠 — www 관리자 화면에서 저장해도 같은 열쇠를 지우도록 운영 도메인으로 맞춘다(같은 영역)
const cacheKey = (origin: string, day: string) => new Request(new URL('/__home-popups?d=' + day, origin.replace('://www.gosudc.kr', '://gosudc.kr')).toString())
function edgeCache(): Cache | null {
  try { return (globalThis as any).caches?.default || null } catch { return null }
}

/** 오늘 홈에 띄울 팝업. 실패해도 예외를 던지지 않는다(홈은 항상 뜬다). */
export async function loadHomePopups(db: D1Database | undefined, opts: { origin: string; waitUntil?: (p: Promise<unknown>) => void; now?: Date }): Promise<HomePopup[]> {
  const now = opts.now || new Date()
  const day = kstToday(now)
  if (memo && memo.day === day && Date.now() - memo.at < MEMO_MS) return memo.items
  const cache = edgeCache()
  const key = cacheKey(opts.origin, day)
  if (cache) {
    try {
      const hit = await cache.match(key)
      if (hit) {
        const items = ((await hit.json()) as any[]).map(rowToHomePopup).filter(Boolean) as HomePopup[]
        memo = { day, at: Date.now(), items }
        return items
      }
    } catch { /* 캐시 문제는 D1 로 */ }
  }
  try {
    if (!db) throw new Error('no DB')
    const { results } = await db.prepare(LIVE_POPUPS_SQL).bind(day).all()
    const rows = (results || []).map((r: any) => ({ image_key: r.image_key, width: r.width, height: r.height, alt: r.alt, link_url: r.link_url }))
    const items = rows.map(rowToHomePopup).filter(Boolean) as HomePopup[]
    memo = { day, at: Date.now(), items }
    if (cache) {
      const put = cache.put(key, new Response(JSON.stringify(rows), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } })).catch(() => {})
      if (opts.waitUntil) opts.waitUntil(put); else await put
    }
    return items
  } catch {
    return activePopups(now).map((p) => ({ src: p.src, width: p.width, height: p.height, alt: p.alt, link: p.link || null }))
  }
}

/** 관리자 저장 뒤: 이 작업 단위 메모리와 이 지역 캐시를 비운다 */
export async function invalidateHomePopups(origin: string, now: Date = new Date()) {
  memo = null
  const cache = edgeCache()
  if (!cache) return
  const today = kstToday(now)
  const tomorrow = kstToday(new Date(now.getTime() + 86400_000))
  for (const d of [today, tomorrow]) { try { await cache.delete(cacheKey(origin, d)) } catch { /* noop */ } }
}

const CSS = `
.gp-overlay{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(10,13,15,.62);overscroll-behavior:contain;opacity:0;transition:opacity .25s var(--ease)}
.gp-overlay[hidden]{display:none}
.gp-overlay.is-open{opacity:1}
.gp-dialog{position:relative;width:min(420px,100%);max-height:100%;display:flex;flex-direction:column;background:var(--paper);border:1.5px solid var(--ink);box-shadow:7px 7px 0 var(--sky);font-family:var(--sans);outline:none}
.gp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px 10px 16px;border-bottom:1px solid var(--line)}
.gp-title{font-size:15px;font-weight:700;color:var(--ink);margin:0;letter-spacing:-.01em}
.gp-count{font-size:12px;color:var(--ink-mute);font-variant-numeric:tabular-nums;margin-left:auto}
.gp-x{width:40px;height:40px;border:0;background:none;color:var(--ink);font-size:22px;line-height:1;cursor:pointer;display:grid;place-items:center}
.gp-x:hover{color:var(--seal)}
.gp-body{position:relative;flex:1 1 auto;min-height:0}
.gp-track{display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scrollbar-width:none;height:min(calc(100dvh - 170px),calc(min(420px,100vw - 32px) * 1.62));max-height:680px;background:var(--sky-mist)}
.gp-track::-webkit-scrollbar{display:none}
.gp-slide{flex:0 0 100%;scroll-snap-align:center;display:flex;align-items:center;justify-content:center;margin:0}
.gp-slide a{display:block;height:100%;width:100%}
.gp-slide img{display:block;width:100%;height:100%;object-fit:contain}
.gp-nav{width:36px;height:36px;border:1.5px solid var(--ink);background:rgba(252,253,254,.92);color:var(--ink);font-size:18px;cursor:pointer;display:grid;place-items:center}
.gp-nav:hover{background:var(--sky)}
.gp-nav[disabled]{opacity:.3;cursor:default}
.gp-dots{display:flex;justify-content:center;align-items:center;gap:4px;padding:6px 0 0}.gp-dots .gp-nav{margin:0 8px}
.gp-dot{width:28px;height:28px;border:0;background:none;cursor:pointer;display:grid;place-items:center;padding:0}
.gp-dot::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--line);border:1px solid var(--ink-mute)}
.gp-dot[aria-current="true"]::before{background:var(--ink);border-color:var(--ink)}
.gp-foot{display:flex;border-top:1px solid var(--line);margin-top:4px}
.gp-foot button{flex:1;min-height:46px;border:0;background:none;font:inherit;font-size:14px;color:var(--ink-soft);cursor:pointer}
.gp-foot button+button{border-left:1px solid var(--line);color:var(--ink);font-weight:700}
.gp-foot button:hover{background:var(--sky-mist)}
.gp-overlay :focus-visible{outline:2px solid var(--sky-deep);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.gp-overlay{transition:none}.gp-track{scroll-behavior:auto}}
`

const JS = `(function(){
var o=document.getElementById('gosu-popup');if(!o)return;
var K='gosu-popup-hide',today=new Date(Date.now()+324e5).toISOString().slice(0,10);
try{if(localStorage.getItem(K)===today)return}catch(e){}
var d=o.querySelector('.gp-dialog'),t=o.querySelector('.gp-track'),s=[].slice.call(o.querySelectorAll('.gp-slide')),dots=[].slice.call(o.querySelectorAll('.gp-dot')),
pv=o.querySelector('.gp-prev'),nx=o.querySelector('.gp-next'),cnt=o.querySelector('.gp-count'),last=null,i=0;
function cur(){return Math.round(t.scrollLeft/Math.max(1,t.clientWidth))}
function sync(){i=Math.min(s.length-1,Math.max(0,cur()));dots.forEach(function(b,k){b.setAttribute('aria-current',k===i?'true':'false')});
if(pv){pv.disabled=i===0;nx.disabled=i===s.length-1}if(cnt)cnt.textContent=(i+1)+' / '+s.length}
function go(k){k=Math.max(0,Math.min(s.length-1,k));t.scrollTo({left:k*t.clientWidth,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
function close(hide){if(hide){try{localStorage.setItem(K,today)}catch(e){}}
o.classList.remove('is-open');o.hidden=true;document.removeEventListener('keydown',key,true);if(last&&last.focus)try{last.focus({preventScroll:true})}catch(e){}}
function key(e){if(e.key==='Escape'){e.preventDefault();close(false);return}
if(e.key==='ArrowRight'&&s.length>1&&!/INPUT|TEXTAREA/.test(e.target.tagName)){go(i+1)}
if(e.key==='ArrowLeft'&&s.length>1){go(i-1)}
if(e.key==='Tab'){var f=[].slice.call(d.querySelectorAll('button:not([disabled]),a[href]')).filter(function(x){return x.offsetParent!==null});if(!f.length)return;
var a=f[0],z=f[f.length-1];if(e.shiftKey&&(document.activeElement===a||document.activeElement===d)){e.preventDefault();z.focus()}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}}}
function open(){o.querySelectorAll('img[data-src]').forEach(function(m){m.src=m.getAttribute('data-src');m.removeAttribute('data-src')});
last=document.activeElement;o.hidden=false;requestAnimationFrame(function(){o.classList.add('is-open')});sync();d.focus({preventScroll:true});document.addEventListener('keydown',key,true)}
var tm;t.addEventListener('scroll',function(){clearTimeout(tm);tm=setTimeout(sync,60)},{passive:true});
if(pv){pv.addEventListener('click',function(){go(i-1)});nx.addEventListener('click',function(){go(i+1)})}
dots.forEach(function(b,k){b.addEventListener('click',function(){go(k)})});
o.querySelector('.gp-x').addEventListener('click',function(){close(false)});
o.querySelector('.gp-close').addEventListener('click',function(){close(false)});
o.querySelector('.gp-today').addEventListener('click',function(){close(true)});
o.addEventListener('click',function(e){if(e.target===o)close(false)});
window.addEventListener('resize',function(){if(!o.hidden)go(i)});
function later(){setTimeout(open,700)}
if(document.readyState==='complete')later();else window.addEventListener('load',later,{once:true});
})();`

// 링크가 있으면 그 주소로(바깥 주소만 새 창), 없으면 예전처럼 이미지를 새 창에서 크게 보기
function slideLink(p: HomePopup) {
  if (!p.link) return html`<a href="${p.src}" target="_blank" rel="noopener" title="크게 보기(새 창)">`
  const external = /^https?:\/\//i.test(p.link) && !/^https?:\/\/(?:www\.)?gosudc\.kr(?:[/?#]|$)/i.test(p.link)
  return external
    ? html`<a href="${p.link}" target="_blank" rel="noopener" title="자세히 보기(새 창)">`
    : html`<a href="${p.link}" title="자세히 보기">`
}

export function homePopup(items: HomePopup[]) {
  if (!items.length) return ''
  const many = items.length > 1
  return html`<style>${raw(CSS)}</style>
<div class="gp-overlay" id="gosu-popup" hidden data-lenis-prevent>
  <div class="gp-dialog" role="dialog" aria-modal="true" aria-labelledby="gp-title" tabindex="-1">
    <div class="gp-head">
      <h2 class="gp-title" id="gp-title">고수치과 안내</h2>
      ${many ? html`<span class="gp-count" aria-live="polite">1 / ${items.length}</span>` : ''}
      <button type="button" class="gp-x" aria-label="팝업 닫기">×</button>
    </div>
    <div class="gp-body">
      <div class="gp-track" tabindex="0" aria-label="안내 이미지 ${items.length}장, 옆으로 넘겨 보기">
        ${items.map((p, k) => html`<figure class="gp-slide" aria-roledescription="slide" aria-label="${k + 1} / ${items.length}">${slideLink(p)}<img data-src="${p.src}" alt="${p.alt}" width="${p.width}" height="${p.height}" decoding="async"></a></figure>`)}
      </div>
    </div>
    ${many ? html`<div class="gp-dots"><button type="button" class="gp-nav gp-prev" aria-label="이전 안내">‹</button>${items.map((_, k) => html`<button type="button" class="gp-dot" aria-label="${k + 1}번째 안내 보기" aria-current="${k === 0 ? 'true' : 'false'}"></button>`)}<button type="button" class="gp-nav gp-next" aria-label="다음 안내">›</button></div>` : ''}
    <div class="gp-foot">
      <button type="button" class="gp-today">오늘 하루 보지 않기</button>
      <button type="button" class="gp-close">닫기</button>
    </div>
  </div>
</div>
<script>${raw(JS)}</script>`
}
