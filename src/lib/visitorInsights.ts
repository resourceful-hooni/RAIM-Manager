/**
 * 대시보드 'AI 데이터 분석 인사이트'의 1단계: 방문 기록에서 사실(숫자)을 계산하고, 그 숫자만으로 문장을 만든다.
 *
 * - 2단계(Gemini, aiInsights.ts)도 여기서 계산한 사실만 받아 문장을 다듬는다. 숫자는 늘 이 파일이 정한다.
 * - 과학관은 월요일 정기 휴관이다. 공휴일과 월요일에 문을 연 날은 '공휴일·특별 개관일'로 따로 묶고
 *   요일 비교에서 뺀다. (공휴일 월요일 3일만으로 월요일이 관람 정점이 되던 문제)
 * - 평균은 기록(회차) 1건이 아니라 '문을 연 날' 하루 기준이다.
 * - 오늘처럼 아직 끝나지 않은 날은 넣지 않는다 (기준일은 호출하는 쪽이 정한다).
 * - 예약자 개인정보는 다루지 않는다. 방문 기록의 인원수만 쓴다.
 */
import type { ProgramType, VisitorRecord } from '@/store/useStore';
import { getHolidayName } from './koreanHolidays';

export type InsightTopic = 'weekly' | 'holiday' | 'peakHour' | 'reservation' | 'trend' | 'program' | 'demographic';

export const INSIGHT_TOPIC_LABELS: Readonly<Record<InsightTopic, string>> = Object.freeze({
  weekly: '요일별 흐름',
  holiday: '공휴일·특별 개관',
  peakHour: '붐비는 시간',
  reservation: '예약 회차',
  trend: '최근 추이',
  program: '체험관 비교',
  demographic: '관람객 구성',
});

/** 순위·비교에 쓰려면 이만큼의 운영일(또는 회차)이 있어야 한다 */
export const MIN_SAMPLE = 4;
/** 최근 추이를 비교할 기간 (그 전 같은 기간과 비교) */
const TREND_WINDOWS = [28, 7] as const;
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const;
const PROGRAMS: readonly ProgramType[] = ['무인자동차', '스낵헌터', '메디봇'];
const COUNT_KEYS = ['adult_m', 'adult_f', 'youth_m', 'youth_f', 'child_m', 'child_f', 'infant_m', 'infant_f'] as const;

export interface InsightScope {
  program: 'all' | ProgramType;
  /** 이 날까지의 기록만 쓴다 (YYYY-MM-DD) */
  baseDate: string;
}

/**
 * 1단계 문장과 Gemini 다듬기가 함께 쓰는 사실. Gemini에는 이 JSON이 그대로 넘어가므로,
 * 항목을 더하거나 뜻·단위를 바꾸면 aiInsights.ts의 DATA_GUIDE도 같이 고친다.
 */
export interface InsightFacts {
  scope: { program: string; periodStart: string; periodEnd: string };
  days: { open: number; regular: number; special: number };
  totalVisitors: number;
  weekly?: {
    closedDay: '월';
    byDay: { day: string; openDays: number; avgPerDay: number }[];
    busiest: { day: string; avgPerDay: number };
    quietest: { day: string; avgPerDay: number };
    weekendAvgPerDay: number;
    weekdayAvgPerDay: number;
    weekendToWeekdayRatio: number;
  };
  holiday?: {
    openDays: number;
    avgPerDay: number;
    weekendAvgPerDay: number | null;
    toWeekendRatio: number | null;
    busiestDay: { date: string; name: string; visitors: number };
  };
  peakHour?: {
    openDays: number;
    busiest: { hour: string; avgPerDay: number; sharePct: number };
    quietest: { hour: string; avgPerDay: number };
  };
  reservation?: {
    booked: number;
    attended: number;
    noShow: number;
    cancelled: number;
    noShowRatePct: number;
    cancelRatePct: number;
    bestSession: { label: string; avgAttended: number; sessions: number } | null;
    worstSession: { label: string; avgAttended: number; sessions: number } | null;
    groupVisits: { sessions: number; visitors: number };
  };
  trend?: {
    windowDays: number;
    recent: { from: string; to: string; openDays: number; avgPerDay: number };
    previous: { from: string; to: string; openDays: number; avgPerDay: number };
    changePct: number;
  };
  program?: { items: { program: string; openDays: number; avgPerDay: number; sharePct: number }[] };
  demographic?: {
    age: { label: string; pct: number }[];
    femalePct: number;
    malePct: number;
    childAndInfantPct: number;
  };
}

export interface Insight {
  topic: InsightTopic;
  title: string;
  /** **굵게** 표시만 쓰는 한두 문장 */
  text: string;
  /** 기준 기간·표본 설명 */
  basis: string;
}

// ───────────────────────── 날짜 도우미 ─────────────────────────

const parseYmd = (ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const toYmd = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const addDays = (ymd: string, days: number): string => {
  const date = parseYmd(ymd);
  date.setDate(date.getDate() + days);
  return toYmd(date);
};

/** '2026-08-17' → '8월 17일' */
export const formatMonthDay = (ymd: string): string => {
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}월 ${d}일`;
};

/** '2026-04-08' ~ '2026-12-18' → '2026.4.8~12.18' */
const formatPeriod = (from: string, to: string): string => {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return fy === ty ? `${fy}.${fm}.${fd}~${tm}.${td}` : `${fy}.${fm}.${fd}~${ty}.${tm}.${td}`;
};

const round = (value: number, digits = 0): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const pct = (part: number, whole: number, digits = 0): number => (whole > 0 ? round((part / whole) * 100, digits) : 0);

const num = (value: number): string => value.toLocaleString('ko-KR');

/** 받침에 맞는 조사 ('메디봇' → '이', '스낵헌터' → '가') */
const josa = (word: string, withBatchim: string, withoutBatchim: string): string => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? withBatchim : withoutBatchim;
};

const visitorsOf = (record: VisitorRecord): number =>
  COUNT_KEYS.reduce((sum, key) => sum + Math.max(0, Number(record.counts?.[key]) || 0), 0);

const programOf = (record: VisitorRecord): ProgramType => record.program || '무인자동차';

/** 공휴일이거나, 정기 휴관일(월요일)인데 문을 연 날 */
const specialDayName = (ymd: string): string | null => {
  const holiday = getHolidayName(ymd);
  if (holiday) return holiday;
  return parseYmd(ymd).getDay() === 1 ? '특별 개관(월요일)' : null;
};

// ───────────────────────── 사실 계산 ─────────────────────────

export const buildInsightFacts = (records: readonly VisitorRecord[], scope: InsightScope): InsightFacts | null => {
  const inScope = records.filter(
    (record) =>
      typeof record.date === 'string' &&
      record.date <= scope.baseDate &&
      (scope.program === 'all' || programOf(record) === scope.program),
  );

  const dayTotals = new Map<string, number>();
  for (const record of inScope) dayTotals.set(record.date, (dayTotals.get(record.date) ?? 0) + visitorsOf(record));
  const openDates = [...dayTotals.entries()].filter(([, total]) => total > 0).map(([date]) => date).sort();
  if (openDates.length === 0) return null;

  const specialDates = openDates.filter((date) => specialDayName(date) !== null);
  const regularDates = openDates.filter((date) => specialDayName(date) === null);
  const totalVisitors = openDates.reduce((sum, date) => sum + (dayTotals.get(date) ?? 0), 0);

  const facts: InsightFacts = {
    scope: { program: scope.program === 'all' ? '전체 체험관' : scope.program, periodStart: openDates[0], periodEnd: scope.baseDate },
    days: { open: openDates.length, regular: regularDates.length, special: specialDates.length },
    totalVisitors,
  };

  // 요일별 (공휴일·특별 개관일 제외, 월요일은 정기 휴관)
  const byDow = new Map<number, { days: number; total: number }>();
  for (const date of regularDates) {
    const dow = parseYmd(date).getDay();
    const entry = byDow.get(dow) ?? { days: 0, total: 0 };
    entry.days += 1;
    entry.total += dayTotals.get(date) ?? 0;
    byDow.set(dow, entry);
  }
  const byDay = [2, 3, 4, 5, 6, 0]
    .filter((dow) => byDow.has(dow))
    .map((dow) => {
      const entry = byDow.get(dow)!;
      return { day: DAY_NAMES[dow], openDays: entry.days, avgPerDay: round(entry.total / entry.days) };
    });
  const rankable = byDay.filter((item) => item.openDays >= MIN_SAMPLE);
  const sumDays = (dows: number[]) =>
    dows.reduce((acc, dow) => {
      const entry = byDow.get(dow);
      return entry ? { days: acc.days + entry.days, total: acc.total + entry.total } : acc;
    }, { days: 0, total: 0 });
  const weekend = sumDays([6, 0]);
  const weekdays = sumDays([2, 3, 4, 5]);
  if (rankable.length >= 2) {
    const sorted = [...rankable].sort((a, b) => b.avgPerDay - a.avgPerDay);
    const weekendAvg = weekend.days ? weekend.total / weekend.days : 0;
    const weekdayAvg = weekdays.days ? weekdays.total / weekdays.days : 0;
    facts.weekly = {
      closedDay: '월',
      byDay,
      busiest: { day: sorted[0].day, avgPerDay: sorted[0].avgPerDay },
      quietest: { day: sorted[sorted.length - 1].day, avgPerDay: sorted[sorted.length - 1].avgPerDay },
      weekendAvgPerDay: round(weekendAvg),
      weekdayAvgPerDay: round(weekdayAvg),
      weekendToWeekdayRatio: weekdayAvg > 0 ? round(weekendAvg / weekdayAvg, 1) : 0,
    };
  }

  // 공휴일·특별 개관일
  if (specialDates.length > 0) {
    const total = specialDates.reduce((sum, date) => sum + (dayTotals.get(date) ?? 0), 0);
    const busiest = [...specialDates].sort((a, b) => (dayTotals.get(b) ?? 0) - (dayTotals.get(a) ?? 0))[0];
    const avg = total / specialDates.length;
    const weekendAvg = weekend.days >= MIN_SAMPLE ? weekend.total / weekend.days : null;
    facts.holiday = {
      openDays: specialDates.length,
      avgPerDay: round(avg),
      weekendAvgPerDay: weekendAvg === null ? null : round(weekendAvg),
      toWeekendRatio: weekendAvg ? round(avg / weekendAvg, 1) : null,
      busiestDay: { date: busiest, name: specialDayName(busiest) ?? '', visitors: dayTotals.get(busiest) ?? 0 },
    };
  }

  // 자율 관람 시간대 ('10시'~'17시')
  const hourTotals = new Map<string, { total: number; dates: Set<string> }>();
  const autoDates = new Set<string>();
  let autoTotal = 0;
  for (const record of inScope) {
    if (record.type !== 'autonomous' || !/^\d{1,2}시$/.test(record.session)) continue;
    const visitors = visitorsOf(record);
    if (visitors <= 0) continue;
    const entry = hourTotals.get(record.session) ?? { total: 0, dates: new Set<string>() };
    entry.total += visitors;
    entry.dates.add(record.date);
    hourTotals.set(record.session, entry);
    autoDates.add(record.date);
    autoTotal += visitors;
  }
  // 점심시간처럼 거의 운영하지 않는 시간은 비교에서 뺀다 (운영일의 1/4 이상 관람객이 있던 시간만)
  const regularHours = [...hourTotals.entries()]
    .filter(([, entry]) => entry.dates.size >= Math.max(MIN_SAMPLE, autoDates.size / 4))
    .sort((a, b) => b[1].total - a[1].total);
  if (autoDates.size >= MIN_SAMPLE && regularHours.length >= 2) {
    const [busyHour, busy] = regularHours[0];
    const [quietHour, quiet] = regularHours[regularHours.length - 1];
    facts.peakHour = {
      openDays: autoDates.size,
      busiest: { hour: busyHour, avgPerDay: round(busy.total / autoDates.size), sharePct: pct(busy.total, autoTotal) },
      quietest: { hour: quietHour, avgPerDay: round(quiet.total / autoDates.size) },
    };
  }

  // 예약 회차 (단체는 따로)
  let attended = 0;
  let noShow = 0;
  let cancelled = 0;
  let groupSessions = 0;
  let groupVisitors = 0;
  const sessionStats = new Map<string, { sessions: number; attended: number }>();
  for (const record of inScope) {
    if (record.type !== 'reserved') continue;
    const visitors = visitorsOf(record);
    if (record.session === '단체') {
      if (visitors > 0) {
        groupSessions += 1;
        groupVisitors += visitors;
      }
      continue;
    }
    const rNoShow = Math.max(0, Number(record.counts?.noShow) || 0);
    const rCancelled = Math.max(0, Number(record.counts?.cancelled) || 0);
    if (visitors + rNoShow + rCancelled === 0) continue;
    attended += visitors;
    noShow += rNoShow;
    cancelled += rCancelled;
    const label = scope.program === 'all' ? `${programOf(record)} ${record.session}` : record.session;
    const entry = sessionStats.get(label) ?? { sessions: 0, attended: 0 };
    entry.sessions += 1;
    entry.attended += visitors;
    sessionStats.set(label, entry);
  }
  const booked = attended + noShow + cancelled;
  if (booked > 0) {
    const ranked = [...sessionStats.entries()]
      .filter(([, entry]) => entry.sessions >= MIN_SAMPLE)
      .map(([label, entry]) => ({ label, avgAttended: round(entry.attended / entry.sessions, 1), sessions: entry.sessions }))
      .sort((a, b) => b.avgAttended - a.avgAttended);
    facts.reservation = {
      booked,
      attended,
      noShow,
      cancelled,
      noShowRatePct: pct(noShow, attended + noShow, 1),
      cancelRatePct: pct(cancelled, booked, 1),
      bestSession: ranked.length >= 2 ? ranked[0] : null,
      worstSession: ranked.length >= 2 ? ranked[ranked.length - 1] : null,
      groupVisits: { sessions: groupSessions, visitors: groupVisitors },
    };
  }

  // 최근 추이: 최근 N일과 그 전 N일의 운영일 하루 평균
  for (const windowDays of TREND_WINDOWS) {
    const recentFrom = addDays(scope.baseDate, -(windowDays - 1));
    const previousTo = addDays(recentFrom, -1);
    const previousFrom = addDays(previousTo, -(windowDays - 1));
    const summarize = (from: string, to: string) => {
      const dates = openDates.filter((date) => date >= from && date <= to);
      const total = dates.reduce((sum, date) => sum + (dayTotals.get(date) ?? 0), 0);
      return { from, to, openDays: dates.length, avgPerDay: dates.length ? round(total / dates.length) : 0, total };
    };
    const recent = summarize(recentFrom, scope.baseDate);
    const previous = summarize(previousFrom, previousTo);
    const minDays = windowDays >= 28 ? 8 : 3;
    if (recent.openDays >= minDays && previous.openDays >= minDays && previous.avgPerDay > 0) {
      const recentAvg = recent.total / recent.openDays;
      const previousAvg = previous.total / previous.openDays;
      facts.trend = {
        windowDays,
        recent: { from: recent.from, to: recent.to, openDays: recent.openDays, avgPerDay: recent.avgPerDay },
        previous: { from: previous.from, to: previous.to, openDays: previous.openDays, avgPerDay: previous.avgPerDay },
        changePct: round(((recentAvg - previousAvg) / previousAvg) * 100),
      };
      break;
    }
  }

  // 체험관 비교 (전체 보기에서만)
  if (scope.program === 'all') {
    const items = PROGRAMS.map((program) => {
      const perDate = new Map<string, number>();
      for (const record of inScope) {
        if (programOf(record) !== program) continue;
        perDate.set(record.date, (perDate.get(record.date) ?? 0) + visitorsOf(record));
      }
      const days = [...perDate.values()].filter((total) => total > 0);
      const total = days.reduce((sum, value) => sum + value, 0);
      return { program, openDays: days.length, total };
    }).filter((item) => item.openDays >= MIN_SAMPLE);
    if (items.length >= 2) {
      facts.program = {
        items: items
          .map((item) => ({
            program: item.program,
            openDays: item.openDays,
            avgPerDay: round(item.total / item.openDays),
            sharePct: pct(item.total, totalVisitors),
          }))
          .sort((a, b) => b.avgPerDay - a.avgPerDay),
      };
    }
  }

  // 관람객 구성
  const sums = Object.fromEntries(COUNT_KEYS.map((key) => [key, 0])) as Record<(typeof COUNT_KEYS)[number], number>;
  for (const record of inScope) for (const key of COUNT_KEYS) sums[key] += Math.max(0, Number(record.counts?.[key]) || 0);
  const ageTotals = [
    { label: '성인', value: sums.adult_m + sums.adult_f },
    { label: '청소년', value: sums.youth_m + sums.youth_f },
    { label: '어린이', value: sums.child_m + sums.child_f },
    { label: '유아', value: sums.infant_m + sums.infant_f },
  ];
  const male = sums.adult_m + sums.youth_m + sums.child_m + sums.infant_m;
  const female = sums.adult_f + sums.youth_f + sums.child_f + sums.infant_f;
  if (male + female >= 50) {
    facts.demographic = {
      age: ageTotals.map((item) => ({ label: item.label, pct: pct(item.value, male + female) })).sort((a, b) => b.pct - a.pct),
      femalePct: pct(female, male + female),
      malePct: pct(male, male + female),
      childAndInfantPct: pct(ageTotals[2].value + ageTotals[3].value, male + female),
    };
  }

  return facts;
};

/** 문장을 만들 수 있는 주제 (보여 주는 순서) */
export const availableTopics = (facts: InsightFacts): InsightTopic[] =>
  (['weekly', 'holiday', 'peakHour', 'reservation', 'trend', 'program', 'demographic'] as const).filter(
    (topic) => facts[topic] !== undefined,
  );

// ───────────────────────── 문장 만들기 ─────────────────────────

const basisOf = (facts: InsightFacts, extra?: string): string => {
  const parts = [
    `${facts.scope.program} · ${formatPeriod(facts.scope.periodStart, facts.scope.periodEnd)}`,
    `운영일 ${num(facts.days.open)}일`,
  ];
  if (extra) parts.push(extra);
  return parts.join(' · ');
};

const buildText = (facts: InsightFacts, topic: InsightTopic): { text: string; basis: string } | null => {
  switch (topic) {
    case 'weekly': {
      const w = facts.weekly;
      if (!w) return null;
      const ratioText =
        w.weekendToWeekdayRatio >= 1.3
          ? `주말(토·일) 하루 평균 **${num(w.weekendAvgPerDay)}명**은 평일(화~금) **${num(w.weekdayAvgPerDay)}명**의 **${w.weekendToWeekdayRatio}배**이니, 주말 안내·운영 인력을 평일보다 넉넉히 두는 것이 좋습니다.`
          : `주말(토·일)과 평일(화~금) 하루 평균은 **${num(w.weekendAvgPerDay)}명**, **${num(w.weekdayAvgPerDay)}명**으로 큰 차이가 없습니다.`;
      return {
        text: `공휴일을 뺀 요일별 하루 평균은 **${w.busiest.day}요일 ${num(w.busiest.avgPerDay)}명**이 가장 많고, **${w.quietest.day}요일 ${num(w.quietest.avgPerDay)}명**이 가장 적습니다. ${ratioText}`,
        basis: basisOf(
          facts,
          facts.days.special > 0 ? `월요일 정기 휴관, 공휴일·특별 개관 ${facts.days.special}일 제외` : '월요일 정기 휴관',
        ),
      };
    }
    case 'holiday': {
      const h = facts.holiday;
      if (!h) return null;
      const compare =
        h.weekendAvgPerDay !== null && h.toWeekendRatio !== null
          ? `, 주말 하루 평균(**${num(h.weekendAvgPerDay)}명**)의 **${h.toWeekendRatio}배**입니다`
          : '입니다';
      return {
        text: `공휴일·특별 개관일 **${h.openDays}일**의 하루 평균은 **${num(h.avgPerDay)}명**${compare}. 가장 붐빈 날은 **${formatMonthDay(h.busiestDay.date)} ${h.busiestDay.name} ${num(h.busiestDay.visitors)}명**이었으니, 연휴 전에는 회차 정원과 현장 인력을 미리 늘려 두세요.`,
        basis: basisOf(facts, h.openDays < MIN_SAMPLE ? '표본이 적어 참고용' : undefined),
      };
    }
    case 'peakHour': {
      const p = facts.peakHour;
      if (!p) return null;
      return {
        text: `자율 관람은 **${p.busiest.hour}**에 가장 많이 들어옵니다(운영일 하루 평균 **${num(p.busiest.avgPerDay)}명**, 자율 관람의 **${p.busiest.sharePct}%**). 가장 한산한 시간은 **${p.quietest.hour}**(**${num(p.quietest.avgPerDay)}명**)이니, 안내 인력은 붐비는 시간에 모으고 단체 일정은 한산한 시간에 잡는 것이 좋습니다.`,
        basis: basisOf(facts, `자율 관람 운영일 ${p.openDays}일`),
      };
    }
    case 'reservation': {
      const r = facts.reservation;
      if (!r) return null;
      const sessions =
        r.bestSession && r.worstSession
          ? ` 참여가 가장 많은 회차는 **${r.bestSession.label}**(회당 평균 **${r.bestSession.avgAttended}명**), 가장 적은 회차는 **${r.worstSession.label}**(**${r.worstSession.avgAttended}명**)입니다.`
          : '';
      const advice = r.noShowRatePct >= 10 ? ' 노쇼가 많은 편이니 전날 안내 문자를 꼭 보내 주세요.' : '';
      return {
        text: `예약 회차의 노쇼율은 **${r.noShowRatePct}%**, 취소율은 **${r.cancelRatePct}%**입니다(예약 ${num(r.booked)}명 중 참여 ${num(r.attended)}명).${sessions}${advice}`,
        basis: basisOf(facts, r.groupVisits.sessions ? `단체 ${r.groupVisits.sessions}회 ${num(r.groupVisits.visitors)}명은 따로` : undefined),
      };
    }
    case 'trend': {
      const t = facts.trend;
      if (!t) return null;
      const change =
        Math.abs(t.changePct) < 3
          ? `비슷한 수준입니다`
          : `**${Math.abs(t.changePct)}% ${t.changePct > 0 ? '늘었습니다' : '줄었습니다'}**`;
      return {
        text: `최근 ${t.windowDays}일 운영일 하루 평균은 **${num(t.recent.avgPerDay)}명**으로, 그 전 ${t.windowDays}일(**${num(t.previous.avgPerDay)}명**)보다 ${change}.`,
        basis: `${facts.scope.program} · 최근 ${formatPeriod(t.recent.from, t.recent.to)} 운영일 ${t.recent.openDays}일, 그 전 ${formatPeriod(t.previous.from, t.previous.to)} 운영일 ${t.previous.openDays}일`,
      };
    }
    case 'program': {
      const p = facts.program;
      if (!p) return null;
      const list = p.items.map((item) => `${item.program} **${num(item.avgPerDay)}명**`).join(', ');
      const top = [...p.items].sort((a, b) => b.sharePct - a.sharePct)[0];
      return {
        text: `체험관별 운영일 하루 평균은 ${list}입니다. **${top.program}**${josa(top.program, '이', '가')} 전체 관람객의 **${top.sharePct}%**를 차지합니다.`,
        basis: basisOf(facts),
      };
    }
    case 'demographic': {
      const d = facts.demographic;
      if (!d) return null;
      const [first, second] = d.age;
      const advice = d.childAndInfantPct >= 50 ? ' 어린이 눈높이 안내와 보호자 동반 동선을 먼저 챙기는 것이 좋습니다.' : '';
      return {
        text: `관람객은 **${first.label} ${first.pct}%**가 가장 많고, 그다음은 ${second.label} ${second.pct}%입니다. 성별은 여성 **${d.femalePct}%**, 남성 **${d.malePct}%**입니다.${advice}`,
        basis: basisOf(facts, `관람객 ${num(facts.totalVisitors)}명`),
      };
    }
  }
};

/** 계산한 사실로 주제별 문장을 만든다 (Gemini를 쓰지 못할 때도 그대로 보여 준다) */
export const buildAutoInsights = (facts: InsightFacts | null): Insight[] => {
  if (!facts) return [];
  return availableTopics(facts)
    .map((topic) => {
      const built = buildText(facts, topic);
      return built ? { topic, title: INSIGHT_TOPIC_LABELS[topic], ...built } : null;
    })
    .filter((item): item is Insight => item !== null);
};

/**
 * 분석 기준일: 보고 있는 기간의 마지막 날. 다만 오늘(아직 끝나지 않은 날)과 미래는 빼고 어제까지로 자른다.
 */
export const insightBaseDate = (
  viewMode: 'daily' | 'weekly' | 'monthly' | 'yearly',
  selectedDate: string,
  today: Date = new Date(),
): string => {
  const selected = parseYmd(selectedDate);
  let end: Date;
  if (viewMode === 'monthly') end = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);
  else if (viewMode === 'yearly') end = new Date(selected.getFullYear(), 11, 31);
  else end = selected;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  return toYmd(end < yesterday ? end : yesterday);
};
