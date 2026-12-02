// ─────────────────────────────────────────────
// 홈 팝업 배너 — 비상용 코드 목록 (2026-12-02부터 비어 있음)
// - 평소 팝업은 D1 표 popups 에 있고, 원장이 관리자 /admin/popups(「팝업 관리」)에서 직접 등록·수정·삭제한다.
//   표 구조·손으로 넣는 법: migrations/0006_popups.sql, src/popup.ts 주석.
// - 이 목록은 D1 을 읽지 못할 때만 쓰인다. DB 에서 끈 팝업이 장애 때 되살아나지 않도록 평소에는 비워 둔다.
//   (2026-11-03 원장 요청 팝업 3장 중 아직 게시 중이던 이벤트·장비 소개 2장은 0006 마이그레이션으로 DB 에 옮겼다.)
// - 이미지 속 문구(가격·혜택)는 원장이 준 그대로. 사이트에서 문구를 덧붙이지 않는다(의료광고).
// ─────────────────────────────────────────────

export interface PopupItem {
  /** 이미지 주소(/static/… 또는 /api/uploads/popups/…) */
  src: string
  width: number
  height: number
  /** 이미지 속 글자 — 접근성·검색·AI 답변용 */
  alt: string
  /** 게시 마지막 날(KST, YYYY-MM-DD) */
  until: string
  /** 게시 시작일(KST, 선택) */
  from?: string
  /** 누르면 이동할 주소(선택). 없으면 이미지를 새 창에서 크게 보여 준다. */
  link?: string | null
}

export const POPUPS: PopupItem[] = []

/** 오늘(KST) 게시 중인 비상용 팝업 */
export function activePopups(now: Date = new Date()): PopupItem[] {
  const today = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10)
  return POPUPS.filter((p) => today <= p.until && (!p.from || today >= p.from))
}
