import { html, raw } from 'hono/html'
import { Layout } from '../layout'
import { PHOTOS } from '../data/photos'
import { photoFigure } from '../photo-gallery'
import { SITE, TREATMENTS, DOCTORS, EQUIPMENT } from '../data/site'
import { naepoCardGrid, naepoItemListSchema } from '../naepo-cards'
import { homePopup, type HomePopup } from '../popup'

export function homePage(popups: HomePopup[] = []) {
  const core = TREATMENTS.filter((t) => t.core)
  const others = TREATMENTS.filter((t) => !t.core)
  const coreImgs: Record<string, string> = {
    implant: '/static/img/treatment-implant-ai-20260915.webp',
    ortho: '/static/img/treatment-ortho-ai-20260915.webp',
    aesthetic: '/static/img/treatment-aesthetic-ai-20260915.webp',
  }

  const content = html`
<!-- HERO -->
<section class="hero" id="hero-section">
  <div class="hero-bg" style="background-image:url('/static/img/space/gosu-lobby-wide-20261126-hero.webp')"></div>
  <video class="hero-video" muted loop playsinline preload="none" aria-hidden="true" tabindex="-1" data-hero-video data-src="/static/video/gosu-hero-20261126.mp4" data-src-mobile="/static/video/gosu-hero-20261126-mobile.mp4"></video>
  <div class="hero-veil"></div>
  <div class="hero-hanja" aria-hidden="true">固守<b>高手</b></div>
  <span class="hero-seal" aria-hidden="true">高手</span>
  <div class="hero-inner">
    <p class="hero-eyebrow">GOSU DENTAL · <a href="/area/naepo" style="color:inherit;text-decoration:underline;text-underline-offset:3px">내포 치과</a> · 내포신도시 ${SITE.openDate}</p>
    <h1 class="hero-title">
      <span class="line"><span>지켜야 할 것을</span></span>
      <span class="line"><span>오래도록 <em>고수</em>하는 치과</span></span>
    </h1>
    <p class="hero-sub">좋은 결과를 고수합니다. 환자 중심의 진료를 고수합니다. 배움과 성장을 고수합니다. <br>— 우리 지역에도 충분히 믿고 치료받을 수 있는 치과가 있도록.</p>
    <div class="hero-actions">
      <a href="/reservation" class="hero-btn primary" data-cta="reserve">상담 예약하기</a>
      <a href="/mission" class="hero-btn outline">고수치과 이야기</a>
    </div>
  </div>
  <div class="hero-scroll">Scroll</div>
</section>

<!-- 원장님의 말 -->
<section class="quote-band" id="belief-quote-section">
  <blockquote class="reveal">치과의사는 <br><em>한 사람의 세상</em>을 바꿀 수 있습니다.</blockquote>
  <cite class="reveal reveal-d1">고수치과의원 대표원장 조원익</cite>
</section>

<section class="section" id="director-introduction">
  <div class="section-inner photo-story-split">
    ${photoFigure(PHOTOS[13], 'home-director', 'feature-portrait')}
    <article class="photo-story-copy">
      <p class="eyebrow">Meet the Director</p>
      <h2 class="h-display">고수치과 대표원장,<br><em>조원익</em>입니다</h2>
      <p class="lead">“잘 치료하는 것만큼, 오래 편안한 결과를 생각합니다.”</p>
      <p>진료실에서 지키고 싶은 원칙부터, 진료실 밖의 일상까지. 고수치과를 이끄는 사람의 이야기를 만나보세요.</p>
      <a href="/doctors/cho-wonik" class="hero-btn primary">조원익 원장 자세히 보기</a>
    </article>
  </div>
</section>

<!-- 철학 -->
<section class="section philosophy" id="philosophy-section">
  <div class="section-inner">
    <p class="eyebrow reveal" style="color:var(--sky)">Our Promise</p>
    <h2 class="h-display reveal reveal-d1" style="color:#fff">고수치과는 <br>세 가지를 <em style="color:var(--sky)">고수</em>합니다</h2>
    <p class="lead reveal reveal-d2" style="color:rgba(255,255,255,0.7)">固守 — 지켜야 할 것을 오래도록 지키며, 어제보다 더 나은 '고수(高手)'가 되어가는 치과.</p>
    <div class="phil-grid">
      <article class="phil-card reveal reveal-d1">
        <span class="phil-num">固守 一</span>
        <h3>좋은 결과를 고수합니다</h3>
        <p>비용보다 결과를 먼저 생각하며, 검증된 재료와 장비를 사용합니다. 치료의 질과 타협하지 않습니다.</p>
      </article>
      <article class="phil-card reveal reveal-d2">
        <span class="phil-num">固守 二</span>
        <h3>환자 중심의 진료를 고수합니다</h3>
        <p>환자분의 말만 듣는 것이 아니라, 그 말 뒤에 있는 걱정과 두려움까지 먼저 알아차리는 진료를 하겠습니다.</p>
      </article>
      <article class="phil-card reveal reveal-d3">
        <span class="phil-num">固守 三</span>
        <h3>배움과 성장을 고수합니다</h3>
        <p>어제보다 더 나은 진료를 위해 배움과 연구를 멈추지 않습니다. 전국의 고수들을 직접 찾아가 배웁니다.</p>
      </article>
    </div>
  </div>
</section>

<!-- 핵심 진료 -->
<section class="section" id="core-treatments-section">
  <div class="section-inner">
    <p class="eyebrow reveal">Core Treatments</p>
    <h2 class="h-display reveal reveal-d1">다시 <em>잘 먹을 수 있게</em>, <br>편하게 웃을 수 있게</h2>
    <p class="lead reveal reveal-d2">살릴 수 있는 치아는 오래 살리고, 잃어버린 치아는 제대로 회복해서, 다시 잘 먹을 수 있게 해드리는 것 — 고수치과 진료의 시작이자 끝입니다.</p>
    <div class="treat-grid">
      ${core.map((t, i) => html`
      <a href="/treatments/${t.slug}" class="treat-card reveal reveal-d${i + 1}">
        <div class="treat-card-img"><img src="${coreImgs[t.slug]}" srcset="${coreImgs[t.slug].replace('.webp', '-640.webp')} 640w, ${coreImgs[t.slug]} 1200w" sizes="(max-width:720px) 92vw, (max-width:1024px) 45vw, 420px" alt="${t.name} 진료 안내 이미지" width="1200" height="800" loading="lazy" decoding="async"></div>
        <div class="treat-card-body">
          <span class="treat-tag">Signature</span>
          <h3>${t.name}</h3>
          <p>${t.short}</p>
          <span class="treat-more">자세히 보기 <i class="fas fa-arrow-right"></i></span>
        </div>
      </a>`)}
    </div>
    <div class="treat-sub-grid">
      ${others.map((t) => html`
      <a href="/treatments/${t.slug}" class="treat-sub reveal">
        <h3>${t.name}</h3>
        <p>${t.short}</p>
      </a>`)}
    </div>
  </div>
</section>

<!-- 내포 진료 안내 — '내포 {진료}' 하위 페이지 사진 카드 6개 (2026-10-14) -->
<section class="section" id="naepo-area-cards" style="background:var(--sky-mist)">
  <div class="section-inner">
    <p class="eyebrow">Naepo Guide</p>
    <h2 class="h-display">내포 치과 <em>진료 안내</em></h2>
    <p class="lead">내포신도시에서 많이 찾으시는 진료 여섯 가지를, 검사·치료 순서와 자주 묻는 질문까지 진료별로 따로 정리했습니다. 위치·주차·의료진은 <a href="/area/naepo" style="color:inherit;text-decoration:underline;text-underline-offset:3px">내포 치과 종합 안내</a>에서 보실 수 있습니다.</p>
    ${raw(naepoCardGrid({ titleTag: 'h3' }))}
  </div>
</section>

<!-- 원장님의 약속 -->
<section class="quote-band" id="pain-quote-section" style="background:#fff">
  <blockquote class="reveal">치료 중 아프면 절대 억지로 이어가지 않겠습니다. <br><em>통증만큼은 제가 끝까지 신경 쓰겠습니다.</em></blockquote>
  <cite class="reveal reveal-d1">진료실에서 드리는 약속</cite>
</section>

<!-- 숫자 -->
<section class="section stats-band" id="stats-section">
  <div class="section-inner">
    <div class="stats-grid">
      <div class="reveal"><div class="stat-num"><span>${DOCTORS.length}</span><span class="unit">인</span></div><p class="stat-label">의료진 협진 체계</p></div>
      <div class="reveal reveal-d1"><div class="stat-num"><span>1</span><span class="unit">인</span></div><p class="stat-label">치과교정과 전문의</p></div>
      <div class="reveal reveal-d2"><div class="stat-num"><span>${TREATMENTS.length}</span><span class="unit">과목</span></div><p class="stat-label">한곳에서 해결하는 올인원 진료</p></div>
      <div class="reveal reveal-d3"><div class="stat-num"><span>${DOCTORS.reduce((sum, d) => sum + d.courses.length, 0)}</span><span class="unit">건</span></div><p class="stat-label">의료진 교육 · 학술 활동 이력</p></div>
    </div>
  </div>
</section>

<!-- 의료진 -->
<section class="section" id="doctors-section" style="background:#fff">
  <div class="section-inner">
    <p class="eyebrow reveal">Medical Team</p>
    <h2 class="h-display reveal reveal-d1">전국의 고수들을 찾아가 <br>배움을 멈추지 않는 <em>의료진</em></h2>
    <p class="lead reveal reveal-d2">스스로를 '고수'라고 이야기하는 치과보다, 환자분들께서 "여기는 정말 믿고 맡길 수 있는 치과다"라고 이야기해 주시는 치과가 되고자 합니다.</p>
    <div class="home-team-story">
      ${photoFigure(PHOTOS[1], 'home-team')}
      <article><p class="eyebrow">Three Doctors, One Team</p><h3>같이 고민하고,<br>함께 진료합니다</h3><p>조원익 대표원장, 김경환 치과교정과 전문의, 이민우 진료원장. 고수치과의 의료진을 소개합니다.</p><a href="/doctors" class="treat-more">의료진 전체 소개 <i class="fas fa-arrow-right" aria-hidden="true"></i></a></article>
    </div>
    <div class="doctor-grid">
      ${DOCTORS.map((d, i) => html`
      <a href="/doctors/${d.slug}" class="doctor-card reveal reveal-d${i + 1}">
        <div class="doctor-photo">
          <span class="badge">${d.role}</span>
          ${d.photo ? html`<img src="${d.photo}" alt="${d.name} ${d.role} 프로필 사진" width="800" height="1200" loading="lazy">` : html`<i class="fas fa-user-doctor" aria-hidden="true"></i>`}
        </div>
        <div class="doctor-body">
          <h3>${d.name} 원장</h3>
          <p class="role">${d.role === '교정과 전문의' ? '치과교정과 전문의 (보건복지부 인증)' : d.role}</p>
          <p>"${d.tagline}"</p>
        </div>
      </a>`)}
    </div>
  </div>
</section>

<section class="court-story" id="director-life-preview" aria-labelledby="court-story-title">
  <div class="court-inner">
    <header class="court-masthead">
      <p><span class="court-marker" aria-hidden="true"></span> GOSU PEOPLE <span class="court-divider">/</span> 조원익의 또 다른 모습</p>
      <span class="court-edition" aria-hidden="true">OFF THE CLOCK — 01</span>
    </header>
    <div class="court-editorial">
      <div class="court-intro">
        <p class="court-kicker">ANOTHER SIDE OF WONIK</p>
        <h2 id="court-story-title">가운을 벗고,<br><em>코트 위에서.</em></h2>
        <p class="court-description">진료실 밖, 조금 다른 조원익.<br>농구를 좋아하는 한 사람의 이야기를 만나보세요.</p>
      </div>
      <div class="court-feature">
        <span class="court-vertical" aria-hidden="true">BASKETBALL / PERSONAL ARCHIVE</span>
        ${photoFigure(PHOTOS[5], 'home-life', 'court-action')}
        <span class="court-frame-label" aria-hidden="true">IN THE MOMENT</span>
      </div>
      <div class="court-offcourt">
        ${photoFigure(PHOTOS[3], 'home-life', 'court-portrait')}
        <div class="court-side-note">
          <span class="court-note-number" aria-hidden="true">01 —</span>
          <h3>좋아하는 일에<br>몰입하는 시간.</h3>
          <p>코트에서 뛰고,<br>동료들과 호흡을 맞추고.<br>일상 속 또 하나의 즐거움.</p>
          <span class="court-handnote" aria-hidden="true">Beyond the clinic.</span>
        </div>
      </div>
    </div>
    <footer class="court-footer">
      <div class="court-archive">
        ${photoFigure(PHOTOS[10], 'home-life', 'court-contact-sheet')}
        <p><span>THE PERSONAL SIDE</span>승부의 순간도, 평범한 일상도.<br>조원익 원장의 코트 밖 이야기까지.</p>
      </div>
      <a href="/doctors/cho-wonik#doctor-life" class="court-story-link"><span>조원익의 일상 더 보기<small>EXPLORE THE STORY</small></span><span class="court-link-arrow" aria-hidden="true">↗</span></a>
    </footer>
  </div>
</section>

<!-- 공간 -->
<section class="section" id="space-section" style="background:var(--sky-mist)">
  <div class="section-inner">
    <p class="eyebrow reveal">Space</p>
    <h2 class="h-display reveal reveal-d1">두려움이 아닌 <br><em>편안함</em>이 먼저인 공간</h2>
    <p class="lead reveal reveal-d2">치과 문을 여는 순간부터 두려움이 아닌 편안함을 느끼실 수 있도록, 공간 하나하나를 설계했습니다.</p>
    <div class="space-gallery">
      <figure class="space-item sp-a reveal"><img src="/static/img/space/gosu-lounge-20261126-1600.webp" srcset="/static/img/space/gosu-lounge-20261126-800.webp 800w, /static/img/space/gosu-lounge-20261126-1600.webp 1600w" sizes="(max-width:768px) 92vw, 60vw" alt="고수치과 라운지 — 곡선 조명 아래 소파와 식물" loading="lazy" decoding="async"><figcaption class="cap">Lounge</figcaption></figure>
      <figure class="space-item sp-b reveal reveal-d1"><img src="/static/img/space/gosu-bookcafe-20261126-1600.webp" srcset="/static/img/space/gosu-bookcafe-20261126-800.webp 800w, /static/img/space/gosu-bookcafe-20261126-1600.webp 1600w" sizes="(max-width:768px) 92vw, 40vw" alt="고수치과 북카페 — 원목 테이블과 책장이 있는 기다림 공간" loading="lazy" decoding="async"><figcaption class="cap">Book Cafe</figcaption></figure>
      <figure class="space-item sp-c reveal"><img src="/static/img/space/gosu-clinic-zone-20261126-1600.webp" srcset="/static/img/space/gosu-clinic-zone-20261126-800.webp 800w, /static/img/space/gosu-clinic-zone-20261126-1600.webp 1600w" sizes="(max-width:768px) 92vw, 40vw" alt="고수치과 진료 존 — 칸막이로 나뉜 진료 체어" loading="lazy" decoding="async"><figcaption class="cap">Clinic</figcaption></figure>
      <figure class="space-item sp-d reveal reveal-d1"><img src="/static/img/space/gosu-waiting-20261126-1600.webp" srcset="/static/img/space/gosu-waiting-20261126-800.webp 800w, /static/img/space/gosu-waiting-20261126-1600.webp 1600w" sizes="(max-width:768px) 92vw, 40vw" alt="고수치과 대기 공간 — 곡선 조명 아래 소파" loading="lazy" decoding="async"><figcaption class="cap">Waiting</figcaption></figure>
      <figure class="space-item sp-e reveal reveal-d2"><img src="/static/img/space/gosu-hall-20261126-1600.webp" srcset="/static/img/space/gosu-hall-20261126-800.webp 800w, /static/img/space/gosu-hall-20261126-1600.webp 1600w" sizes="(max-width:768px) 92vw, 40vw" alt="고수치과 복도와 유리문 진료실" loading="lazy" decoding="async"><figcaption class="cap">Hall</figcaption></figure>
    </div>
    <p style="text-align:center;margin-top:40px" class="reveal"><a href="/tour" class="treat-more" style="font-size:16px">공간 전체 둘러보기 <i class="fas fa-arrow-right"></i></a></p>
  </div>
</section>

<!-- 장비 -->
<section class="section" id="equipment-section">
  <div class="section-inner">
    <p class="eyebrow reveal">Technology</p>
    <h2 class="h-display reveal reveal-d1">환자의 불편을 줄이는 <br><em>디지털 장비</em></h2>
    <p class="lead reveal reveal-d2">장비를 위한 장비가 아니라, 새로운 기술이 실제로 환자분의 불편을 줄이고 더 좋은 결과를 만드는지 먼저 고민해서 선택했습니다.</p>
    <div class="treat-sub-grid equipment-grid" style="margin-top:50px">
      ${EQUIPMENT.map((e, i) => html`
      <div class="treat-sub reveal reveal-d${(i % 3) + 1}">
        <h3>${e.name}</h3>
        <p>${e.desc}</p>
      </div>`)}
    </div>
  </div>
</section>

<!-- CTA -->
<section class="section" id="cta-section" style="padding-top:0">
  <div class="section-inner">
    <div class="cta-band reveal">
      <h2>잘 먹는 것에서 시작해, 편하게 웃을 수 있도록. <br>그리고 조금 더 자신 있게 나이 들어갈 수 있도록.</h2>
      <p><a href="/area/naepo" style="color:inherit;text-decoration:underline;text-underline-offset:3px">내포 치과</a> 고수치과 · ${SITE.addressShort} · ${SITE.openDate}</p>
      <a href="/reservation" class="hero-btn primary" data-cta="reserve">상담 예약하기</a>
    </div>
  </div>
</section>`

  return Layout(
    {
      title: '내포 치과 고수치과의원 | 내포신도시 임플란트·교정과 전문의 치아교정·심미보철',
      description:
        '내포 치과 고수치과의원 — 내포신도시 주키즈소아청소년과 건물 5층. 좋은 결과·환자 중심 진료·배움과 성장을 고수하는 치과 — 임플란트·교정과 전문의 치아교정·심미보철 올인원 진료. 2026년 11월 2일 개원, 월·목 야간진료.',
      path: '/',
      schema: [
        naepoItemListSchema('내포 치과 진료 안내'),
        // 화면의 대표 문구(h1·그 아래 소개)와 하단 위치·개원 안내 문장을 가리킨다. 화면에 없는 글은 넣지 않는다. (2026-11-10)
        { '@type': 'WebPage', speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '.hero-sub', '#cta-section .cta-band p'] } },
      ],
      immersive: true,
      overlay: homePopup(popups),
    },
    content
  )
}
