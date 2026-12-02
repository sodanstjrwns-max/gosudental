-- ─────────────────────────────────────────────
-- 홈 팝업 배너 (2026-12-02) — 원장이 관리자 /admin/popups 에서 직접 등록·수정·삭제
-- - 홈('/')에는 enabled=1 이고 오늘(한국 날짜)이 start_date~end_date 안에 드는 것만 sort_order 순으로 뜬다.
-- - 이미지는 R2(gosudental-bucket)의 image_key 에 있고, 화면 주소는 '/api/' || image_key.
--   키는 한 번 쓰면 다시 쓰지 않는다(1년 캐시). 새 이미지는 항상 새 이름으로 올린다.
-- - 손으로 넣을 때도 아래 CHECK 가 형식을 지킨다(날짜 YYYY-MM-DD, 키 uploads/popups/…, 크기 양수).
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS popups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image_key TEXT NOT NULL CHECK (image_key GLOB 'uploads/popups/?*.webp' OR image_key GLOB 'uploads/popups/?*.jpg' OR image_key GLOB 'uploads/popups/?*.png'),
  width INTEGER NOT NULL CHECK (width > 0 AND width < 20000),
  height INTEGER NOT NULL CHECK (height > 0 AND height < 20000),
  alt TEXT NOT NULL CHECK (length(trim(alt)) > 0),         -- 이미지 속 글자(대체 텍스트)
  link_url TEXT,                                            -- 누르면 이동할 주소(선택). 없으면 이미지 크게 보기
  start_date TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'), -- 한국 날짜, 그날 0시부터
  end_date TEXT NOT NULL CHECK (end_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),     -- 한국 날짜, 그날 밤 12시까지
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),                                  -- 1 공개, 0 숨김
  sort_order INTEGER NOT NULL DEFAULT 0,                                                         -- 작을수록 먼저
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  CHECK (start_date <= end_date)
);
CREATE INDEX IF NOT EXISTS idx_popups_live ON popups (enabled, end_date, start_date);

-- 코드(src/data/popups.ts)에 있던 팝업 중 아직 게시 중인 2장을 그대로 옮긴다(2026-11-03 원장 카톡 요청분).
-- 이미지는 public/static/img/popup-202611-2.webp·-3.webp 와 같은 파일을 R2 에 올려 둔다(운영 반영 때 wrangler r2 object put).
INSERT INTO popups (image_key, width, height, alt, start_date, end_date, enabled, sort_order)
SELECT 'uploads/popups/202611-event.webp', 1080, 1350,
  '내포 치과 개원 기념, 고수가 준비한 혜택. 이벤트 기간 ~2026년 12월 31일(목)까지, 내원 상담 시 자세히 안내해 드립니다. EVENT 01 치아교정과 전문의 진단 — 교정 정밀진단비 200,000원에서 5만원 할인된 150,000원. EVENT 02 3회 패키지 — 전문가 치아 미백 400,000원에서 10만원 할인된 300,000원. EVENT 03 임플란트 수술 시 원하는 혜택 하나 더 — 임플란트 등급 업그레이드, 슈링크 300샷 1회, 리쥬란 2cc 1회 중 1가지 선택. 상담·예약 문의 041-337-2888, 충남 예산군 예학로 93, 5층. 이벤트 내용은 병원 사정에 따라 변경될 수 있습니다.',
  '2026-11-03', '2026-12-31', 1, 30
WHERE NOT EXISTS (SELECT 1 FROM popups WHERE image_key = 'uploads/popups/202611-event.webp');

INSERT INTO popups (image_key, width, height, alt, start_date, end_date, enabled, sort_order)
SELECT 'uploads/popups/202611-equipment.webp', 1080, 1920,
  '고수치과 장비 소개 — 정확한 진단에서 시작하는, 함께 보는 진료(디지털 정밀 진단, 편안하고 섬세한 치료). 01 TRIOS 6 구강스캐너: 인상재 대신 구강 내부를 3D 디지털 데이터로 구현해 편안하고 정밀한 인상채득을 돕습니다. 02 RAY 5D CT(3D CT): 치아와 잇몸뼈, 신경관 등 구강 구조를 입체적으로 분석해 진단과 치료계획 수립을 돕고 3D 영상으로 이해를 돕습니다. 03 RAY 안면스캐너: 얼굴 형태와 미소를 3D 데이터로 분석해 심미보철·교정 치료계획에 활용합니다. 04 아쿠아케어: 물과 공기, 미세 분말로 치아 표면 착색을 제거하고 레진 접착을 위한 표면 처리를 합니다. 05 물방울 레이저: 치아와 잇몸 조직을 처치하며 치주질환·연조직 치료와 라미네이트·지르코니아 보철물 제거에 활용합니다. 06 치과용 3D 프린터: 맞춤형 임시치아를 제작하고 임플란트 수술 후 즉시 임시 보철물을 연결하는 치료에 활용합니다.',
  '2026-11-03', '2026-12-31', 1, 40
WHERE NOT EXISTS (SELECT 1 FROM popups WHERE image_key = 'uploads/popups/202611-equipment.webp');
