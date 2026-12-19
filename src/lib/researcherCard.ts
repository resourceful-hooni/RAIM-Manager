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
 * name·date 좌표는 src/assets/researcher-card/주니어_연구원증_인쇄용.pdf(작업 크기)에서 잰 값이다.
 * - 디자인 포함(기본): 원본 인쇄용 PDF와 같은 작업 크기(92 × 52mm) 페이지에 잰 좌표 그대로 찍는다.
 * - 글자만: 미리 인쇄해 재단한 카드(90 × 50mm) 페이지라 trimOffset만큼 빼서 옮긴다.
 *   (디자인 PDF에 TrimBox가 따로 없어, 제작 사양대로 재단선이 가운데에 있다고 본다)
 * - 이름: '이름' 글자(Pretendard Medium 5.4pt)와 같은 기준선에 오른쪽으로 이어 쓴다.
 * - 월·일: 인쇄된 '2027.' 뒤의 점 두 개 바로 앞에 쓴다. 원본 '2027.'은 Pretendard 굵기 750·6pt·자간 0.02em에
 *   커닝을 켠 글자라(잰 위치와 오차 0), 같은 글꼴·자간·커닝으로 놓아 '2027. 3. 15.'처럼 한 줄로 읽히게 한다.
 * 카드 디자인이 바뀌면 이 값을 다시 재야 한다.
 */
export const RESEARCHER_CARD_LAYOUT = {
  /** 디자인 PDF 페이지 크기 = 디자인 포함 출력 페이지 (작업 크기 92 × 52mm, 재단 여분 포함) */
  designWidth: DESIGN_WIDTH,
  designHeight: DESIGN_HEIGHT,
  /** 재단된 카드 크기 = 글자만 출력 페이지 (90 × 50mm) */
  cardWidth: CARD_WIDTH,
  cardHeight: CARD_HEIGHT,
  /** 디자인 좌표 → 재단된 카드 좌표로 옮길 때 빼는 재단 여분 (약 1mm) */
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
    /** 자간 (em) — 원본 '2027.'과 같다 */
    letterSpacing: 0.02,
    /** 월 뒤에 인쇄된 점의 시작 위치 (두 번째 점) */
    monthDotX: 218.58,
    /** 일 뒤에 인쇄된 점의 시작 위치 (세 번째 점) */
    dayDotX: 239.1,
  },
} as const;

/**
 * Pretendard 굵기 750의 숫자 커닝 (em, 0이 아닌 쌍만). 글꼴 파일에서는 커닝 표를 뺐으므로 여기 둔다.
 * PretendardVariable.ttf를 wght=750으로 harfbuzz에서 kern 켜고/끄고 셰이핑한 차이다.
 */
const DIGIT_KERNING: Record<string, number> = {
  '07': -0.0195, '0.': -0.0293, '1.': -0.0371, '24': -0.0151, '3.': -0.0205, '41': -0.0098, '4.': -0.0107,
  '5.': -0.022, '6.': -0.0288, '70': -0.0151, '73': -0.0166, '74': -0.0566, '75': -0.0098, '76': -0.0151,
  '77': 0.0195, '78': -0.0137, '79': -0.0098, '7.': -0.1216, '8.': -0.0205, '97': -0.0195, '9.': -0.0293,
};

/**
 * 숫자를 인쇄된 점(.) 바로 앞에 놓을 때 글자마다 왼쪽 x 위치 (pt).
 * 브라우저가 '2027.'을 그린 방식과 같게, 글자 뒤마다 자간을 더하고 숫자-숫자·숫자-점 커닝을 적용한다.
 * advanceOf는 글꼴의 글자 폭(pt, 해당 크기)이다.
 */
export const layoutDigitsBeforeDot = (
  digits: string,
  dotX: number,
  fontSize: number,
  advanceOf: (char: string) => number,
): { char: string; x: number }[] => {
  const chars = Array.from(digits);
  const spacing = RESEARCHER_CARD_LAYOUT.date.letterSpacing * fontSize;
  const kern = (left: string, right: string) => (DIGIT_KERNING[left + right] ?? 0) * fontSize;
  const placed: { char: string; x: number }[] = [];
  // 다음 글자(처음엔 점)가 시작하는 자리에서 거꾸로 채운다: 다음 시작 = 이 글자 시작 + 폭 + 커닝 + 자간
  let nextStart = dotX;
  let next = '.';
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const char = chars[i];
    const charX = nextStart - kern(char, next) - spacing - advanceOf(char);
    placed.unshift({ char, x: charX });
    nextStart = charX;
    next = char;
  }
  return placed;
};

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
  const textOnly = options.withDesign === false ? ' (글자만)' : '';
  const name = `${group.mmdd} 연구원증_${group.programShortName}${time}${textOnly}`
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${name}.pdf`;
};
