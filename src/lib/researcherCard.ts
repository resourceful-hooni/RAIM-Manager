import type { ReservationEntry, ReservationGroup } from './reservationUtils';

/**
 * 자율주행 '주니어 연구원증'에 학생 이름과 발급일(월·일)을 찍는 기능의 가벼운 부분.
 * (PDF를 만드는 무거운 부분은 researcherCardPdf.ts에 있고 버튼을 누를 때 불러온다)
 *
 * [개인정보 보호]
 * 학생 이름은 출석부 화면의 로컬 상태에서 받아 PDF로만 내보낸다.
 * 네트워크 요청·로그 출력·브라우저 저장소 저장을 하지 않는다.
 */

/** 1mm = 72/25.4 pt */
const MM = 72 / 25.4;
/** 디자인 PDF(작업 크기 92 × 52mm, 사방 1mm 여분)의 실제 페이지 크기 */
const DESIGN_WIDTH = 261.12;
const DESIGN_HEIGHT = 147.12;
/** 재단된 카드 크기 (명함 90 × 50mm) */
const CARD_WIDTH = 90 * MM;
const CARD_HEIGHT = 50 * MM;

/**
 * 연구원증 앞면 좌표 (단위 pt, 왼쪽 위 기준).
 * name·date 좌표는 src/assets/researcher-card/주니어_연구원증_인쇄용.pdf(작업 크기)에서 잰 값이고,
 * PDF를 만들 때 trimOffset만큼 빼서 재단된 카드(90 × 50mm) 기준으로 옮긴다.
 * (디자인 PDF에 TrimBox가 따로 없어, 제작 사양대로 재단선이 가운데에 있다고 본다)
 * - 이름: '이름' 글자(Pretendard Medium 5.4pt)와 같은 기준선에 오른쪽으로 이어 쓴다.
 * - 월·일: 인쇄된 '2027.' 뒤의 점 두 개 바로 앞에 오른쪽 맞춤으로 쓴다
 *   ('2027.'과 같은 Pretendard Bold 6pt·같은 색이라 붙여 쓰면 '2027. 3. 15.'처럼 읽힌다).
 * 카드 디자인이 바뀌면 이 값을 다시 재야 한다.
 */
export const RESEARCHER_CARD_LAYOUT = {
  /** 출력 페이지 = 재단된 카드 크기 (90 × 50mm) */
  pageWidth: CARD_WIDTH,
  pageHeight: CARD_HEIGHT,
  /** 디자인 PDF 페이지 크기 (시험 인쇄용 배경 그림을 이 크기로 깐다) */
  designWidth: DESIGN_WIDTH,
  designHeight: DESIGN_HEIGHT,
  /** 디자인 좌표 → 카드 좌표로 옮길 때 빼는 재단 여분 (약 1mm) */
  trimOffsetX: (DESIGN_WIDTH - CARD_WIDTH) / 2,
  trimOffsetY: (DESIGN_HEIGHT - CARD_HEIGHT) / 2,
  /** 인쇄된 글자색 #0F1A30 */
  textColor: [15, 26, 48] as const,
  name: {
    x: 34,
    baseline: 99.74,
    fontSize: 11,
    /** 이름이 길면 이 폭 안에 들어가도록 글자를 줄인다 (오른쪽 신호등 그림과 겹치지 않게) */
    maxWidth: 100,
    minFontSize: 6,
  },
  date: {
    baseline: 131.94,
    fontSize: 6,
    /** 월이 끝나는 자리 (두 번째 점의 왼쪽 끝) */
    monthRight: 218.58,
    /** 일이 끝나는 자리 (세 번째 점의 왼쪽 끝) */
    dayRight: 239.1,
  },
} as const;

/** 카드에 미리 인쇄된 발급 연도 */
export const PRINTED_CARD_YEAR = 2027;

/** 연구원증을 쓰는 프로그램인지 (회차명·프로그램명에 '자율주행'이 들어간 회차) */
export const isResearcherCardProgram = (group: Pick<ReservationGroup, 'programName' | 'sessionLabel'>): boolean =>
  `${group.programName} ${group.sessionLabel}`.replace(/\s+/g, '').includes('자율주행');

/**
 * 확정된 예약의 참여 학생 이름을 카드 한 장에 한 명씩 펼친다.
 * 자녀가 여럿이면 예약 파일에 ", "로 이어 붙어 있으므로 나눈다.
 * 학생 이름 칸이 빈 예약 수도 함께 돌려줘 직원이 직접 채우게 한다.
 */
export const collectStudentNames = (
  entries: Pick<ReservationEntry, 'studentNames' | 'confirmed'>[],
): { names: string[]; missingCount: number } => {
  const names: string[] = [];
  let missingCount = 0;
  entries
    .filter((entry) => entry.confirmed)
    .forEach((entry) => {
      const split = splitNames(entry.studentNames);
      if (split.length === 0) missingCount += 1;
      names.push(...split);
    });
  return { names, missingCount };
};

const splitNames = (text: string): string[] =>
  text
    .split(/[,/·\n]+/)
    .map((name) => name.normalize('NFC').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/** 입력란(한 줄에 한 명) → 이름 목록. 빈 줄은 건너뛴다 */
export const parseNameLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.normalize('NFC').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/** 카드 글꼴(RAIM Card Sans: 한글 음절·자모, 기본 라틴, 가운뎃점)에 있는 글자만으로 된 이름인지 */
const SUPPORTED_NAME = /^[\u0020-\u007E\u00B7\u3131-\u318E\uAC00-\uD7A3]+$/;

/** 글꼴에 없는 글자(한자·이모지 등)가 섞인 이름이 몇 번째인지 (1부터) */
export const findUnsupportedNames = (names: string[]): number[] =>
  names.flatMap((name, index) => (SUPPORTED_NAME.test(name.normalize('NFC')) ? [] : [index + 1]));

/** "2027-03-15" → { year: 2027, month: 3, day: 15 } (없는 날짜면 null) */
export const parseIssueDate = (value: string): { year: number; month: number; day: number } | null => {
  const matched = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!matched) return null;
  const [year, month, day] = matched.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
};

/** 오늘 날짜 "2027-03-15" (기기 시간대 기준, 직접 만들기의 발급일 기본값) */
export const todayIsoDate = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** 직접 만들기의 파일 이름 정보 (→ "0315 연구원증_직접 입력.pdf") */
export const manualCardSource = (issueDate: string): Pick<ReservationGroup, 'mmdd' | 'programShortName' | 'timeRange'> => ({
  mmdd: issueDate.slice(5).replace('-', ''),
  programShortName: '직접 입력',
  timeRange: '',
});

/** "0315 연구원증_자율주행.pdf" — 회차 정보만 넣고 학생 이름은 넣지 않는다 */
export const researcherCardFileName = (
  group: Pick<ReservationGroup, 'mmdd' | 'programShortName' | 'timeRange'>,
  options: { withTime?: boolean; withDesign?: boolean } = {},
): string => {
  const start = options.withTime ? group.timeRange.match(/(\d{1,2}):(\d{2})/) : null;
  const time = start ? ` ${start[1].padStart(2, '0')}${start[2]}` : '';
  const proof = options.withDesign ? ' (시험 인쇄)' : '';
  const name = `${group.mmdd} 연구원증_${group.programShortName}${time}${proof}`
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${name}.pdf`;
};
