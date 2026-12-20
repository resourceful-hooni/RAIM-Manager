/**
 * 대시보드 'AI 데이터 분석 인사이트'의 2단계: 1단계(visitorInsights.ts)가 계산한 사실을 Gemini가 문장으로 다듬는다.
 *
 * [구성]
 * - Firebase AI Logic(Gemini Developer API)을 브라우저에서 바로 부른다. API 키는 쓰지 않고,
 *   Firebase App Check(reCAPTCHA Enterprise) 토큰으로 이 사이트에서 온 요청만 받게 한다.
 * - 모델 이름은 Remote Config의 `ai_insight_model` 값으로 바꿀 수 있다 (없으면 기본값). 모델이 단종되면 콘솔에서 바꾼다.
 * - `appCheckSiteKey`가 비어 있거나 운영 주소가 아니면 Gemini를 부르지 않고 1단계 문장만 보여 준다.
 *
 * [지어내기 방지]
 * - Gemini에는 계산한 사실(JSON)만 넘기고, 새 숫자를 계산하지 말라고 지시한다.
 * - 숫자의 단위·뜻은 DATA_GUIDE로 함께 알려 준다. 알려 주지 않으면 예약 '인원'을 '건'으로,
 *   회차당 평균 참여 인원을 '참석률'로 바꿔 읽었다.
 * - 돌아온 문장의 숫자가 사실에 없거나, 월요일을 붐비는 요일처럼 말하면 그 주제는 버리고 1단계 문장을 쓴다.
 *
 * [속도]
 * - 숫자를 문장으로 옮기는 일이라 생각(thinking) 수준을 LOW로 둔다. 모델 기본값(medium)으로는 응답에 50초 넘게 걸렸다.
 * - temperature는 Gemini 3.5 Flash 이후·Gemini 4 모델에서 지원이 끝나(요청에서 빼라는 안내) 넣지 않는다.
 *
 * [비용·개인정보]
 * - 같은 사실(기준일·범위·숫자)과 같은 지시문이면 이 기기에 저장한 결과를 다시 쓴다. 실패하면 30분 동안 다시 부르지 않는다.
 * - 넘기는 것은 방문 인원 집계뿐이다. 예약자 이름·연락처는 이 기능과 관계가 없다.
 * - reCAPTCHA 스크립트(외부 코드)가 한 번 들어오면 window.__raimRecaptchaLoaded를 켠다. 예약자 정보를 다루는
 *   출석부 화면으로 가면 Layout이 페이지를 새로 불러 그 스크립트를 내린다.
 */
import { firebaseApp } from './firebase';
import { availableTopics, INSIGHT_TOPIC_LABELS, type InsightFacts, type InsightTopic } from './visitorInsights';

export const AI_INSIGHT_CONFIG = Object.freeze({
  /**
   * reCAPTCHA Enterprise '점수 기반' 웹 키의 사이트 키 (공개되는 값, 비밀 키 아님).
   * Google Cloud 콘솔 > 보안 > Fraud Defense의 'RAIM Manager App Check' 키 (도메인 raim.kimjihoon.me).
   * Firebase App Check에 이 키로 웹 앱을 등록했고, AI Logic에는 App Check가 적용돼 있다.
   */
  appCheckSiteKey: '6LdF9EsuAAAAACZJtolUoORAIN-jED6HEYnr3dlk',
  /** Gemini를 부를 수 있는 주소 (reCAPTCHA 키에 등록한 도메인과 같아야 한다) */
  allowedHosts: ['raim.kimjihoon.me'] as readonly string[],
  /** Remote Config에 값이 없을 때 쓰는 모델 (Spark 요금제에서 쓸 수 있는 안정 버전) */
  defaultModel: 'gemini-3.8-flash',
  modelConfigKey: 'ai_insight_model',
  retryAfterFailureMs: 30 * 60 * 1000,
  maxCacheEntries: 12,
});

declare global {
  interface Window {
    __raimRecaptchaLoaded?: boolean;
  }
}

export type AiAvailability = { available: true } | { available: false; reason: 'not-configured' | 'other-host' | 'offline' };

export const aiInsightAvailability = (): AiAvailability => {
  if (!AI_INSIGHT_CONFIG.appCheckSiteKey) return { available: false, reason: 'not-configured' };
  if (!AI_INSIGHT_CONFIG.allowedHosts.includes(window.location.hostname)) return { available: false, reason: 'other-host' };
  if (!navigator.onLine) return { available: false, reason: 'offline' };
  return { available: true };
};

// ───────────────────────── 사실 검증 ─────────────────────────

/** 사실 JSON에 들어 있는 모든 숫자 (문자열 속 숫자 포함) */
const collectAllowedNumbers = (facts: InsightFacts): number[] => {
  const values: number[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value)) values.push(value, Math.abs(value));
    else if (typeof value === 'string') for (const match of value.match(/\d+(?:\.\d+)?/g) ?? []) values.push(Number(match));
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(facts);
  // 몇 주, 몇째 같은 작은 수는 문장에서 자연스럽게 쓰인다
  for (let small = 0; small <= 12; small += 1) values.push(small);
  return values;
};

const matchesAllowed = (value: number, allowed: number[]): boolean =>
  allowed.some((candidate) => Math.abs(candidate - value) < 0.051 || Math.round(candidate) === value);

/**
 * Gemini 문장 검사. 통과하면 다듬은 문장, 아니면 null.
 * - 숫자는 모두 사실에 있어야 한다 (반올림 차이만 허용)
 * - 월요일은 '휴관'과 함께일 때만 말할 수 있다
 * - 제목·목록·링크 같은 마크다운은 쓰지 않는다 (**굵게**만 허용)
 */
export const validateAiText = (raw: unknown, facts: InsightFacts): string | null => {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 20 || text.length > 500) return null;
  if (/[#`<>]|\]\(|^\s*[-*]\s/.test(text)) return null;
  if ((text.match(/\*\*/g) ?? []).length % 2 !== 0) return null;
  if (text.includes('월요일') && !text.includes('휴관')) return null;
  const allowed = collectAllowedNumbers(facts);
  for (const token of text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) {
    const value = Number(token.replace(/,/g, ''));
    if (!Number.isFinite(value) || !matchesAllowed(value, allowed)) return null;
  }
  return text;
};

// ───────────────────────── 저장 (이 기기) ─────────────────────────

const CACHE_KEY = 'raim.aiInsights.v1';
const FAILED_AT_KEY = 'raim.aiInsights.failedAt';

interface CacheEntry {
  key: string;
  hash: string;
  model: string;
  at: number;
  texts: Partial<Record<InsightTopic, string>>;
}

/** FNV-1a 32비트 (같은 사실인지 비교하는 용도) */
const hashOf = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
};

const readCache = (): CacheEntry[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeCache = (entry: CacheEntry) => {
  try {
    const rest = readCache().filter((item) => item.key !== entry.key);
    localStorage.setItem(CACHE_KEY, JSON.stringify([entry, ...rest].slice(0, AI_INSIGHT_CONFIG.maxCacheEntries)));
  } catch {
    // 저장하지 못해도 이번 화면에서는 쓴다
  }
};

const recentlyFailed = (): boolean => {
  try {
    return Date.now() - Number(localStorage.getItem(FAILED_AT_KEY) || 0) < AI_INSIGHT_CONFIG.retryAfterFailureMs;
  } catch {
    return false;
  }
};

const markFailed = () => {
  try {
    localStorage.setItem(FAILED_AT_KEY, String(Date.now()));
  } catch {
    // 무시
  }
};

// ───────────────────────── Gemini 호출 ─────────────────────────

/**
 * Gemini에 넘기는 사실(InsightFacts)의 뜻과 단위. visitorInsights.ts의 InsightFacts를 바꾸면 여기도 고친다.
 * (바꾸면 지시문이 달라지므로 기기에 저장해 둔 Gemini 문장도 새로 받는다)
 */
const DATA_GUIDE = [
  '데이터 설명 (단위와 뜻을 바꿔 말하지 마세요):',
  '- 인원은 모두 "명"입니다. avgPerDay는 문을 연 날 하루 평균 인원이고, openDays는 그 평균을 낸 운영일 수입니다.',
  '- weekly: 공휴일을 뺀 화~일의 요일별 하루 평균입니다. weekendToWeekdayRatio는 주말(토·일) 평균이 평일(화~금) 평균의 몇 배인지입니다.',
  '- holiday: 공휴일·대체공휴일과 문을 연 월요일의 하루 평균입니다. toWeekendRatio는 주말 평균의 몇 배인지, busiestDay.visitors는 그날 하루 인원입니다.',
  '- peakHour: 자율 관람의 시간대별 하루 평균입니다. sharePct는 자율 관람 인원 중 그 시간대가 차지하는 비중(%)입니다.',
  '- reservation: booked·attended·noShow·cancelled는 예약 건수가 아니라 인원(명)이고, booked는 참여·노쇼·취소를 더한 값입니다. noShowRatePct는 참여와 노쇼 중 노쇼의 비율, cancelRatePct는 booked 중 취소의 비율입니다.',
  '- reservation의 bestSession·worstSession: avgAttended는 그 회차 1회당 평균 참여 인원(명)이고 sessions는 그 회차가 열린 횟수입니다. 회차별 참석률·노쇼율은 데이터에 없으니 회차를 참석률·노쇼율로 비교하지 마세요. groupVisits는 회차 비교에서 뺀 단체 방문(횟수·인원)입니다.',
  '- trend: recent·previous는 길이가 같은 두 기간의 하루 평균이고, changePct는 그 증감률(%)입니다.',
  '- program: 체험관별 하루 평균과, 전체 관람객 중 그 체험관이 차지하는 비중(sharePct, %)입니다.',
  '- demographic: 관람객의 연령대·성별 비율(%)입니다.',
].join('\n');

const SYSTEM_INSTRUCTION = [
  '당신은 서울로봇인공지능과학관 체험관 운영 데이터를 직원에게 설명하는 분석가입니다.',
  '규칙:',
  '1. 사용자가 준 JSON의 숫자만 쓰세요. 합·차·비율을 새로 계산하거나 숫자를 지어내지 마세요.',
  '2. 과학관은 월요일 정기 휴관입니다. 공휴일과 문을 연 월요일은 holiday 항목에만 있고 요일 비교(weekly)에는 없습니다. 월요일을 붐비는 요일로 말하지 마세요.',
  '3. openDays·sessions가 4보다 작은 항목은 단정하지 말고 표본이 적다고 밝히세요.',
  '4. 주제마다 2~3문장, 존댓말로 쓰세요. 첫 문장은 핵심 수치, 마지막 문장은 데이터에 근거한 실행 제안 하나입니다.',
  '5. 핵심 수치는 **굵게**로 감싸고, 제목·목록·링크 같은 다른 마크다운은 쓰지 마세요.',
  '6. 데이터에 없는 원인은 단정하지 말고 가능성으로만 말하세요.',
  '7. 날짜는 "8월 17일"처럼 월·일로 쓰세요.',
  '',
  DATA_GUIDE,
].join('\n');

/** Gemini 2.x 이하는 thinkingLevel을 받지 않는다 (2.5는 thinkingBudget을 쓴다) */
const supportsThinkingLevel = (modelName: string): boolean => !/^gemini-[0-2](?:[.-]|$)/.test(modelName);

interface AiRuntime {
  modelName: string;
  generate: (prompt: string, topics: InsightTopic[]) => Promise<string>;
}

let runtimePromise: Promise<AiRuntime> | null = null;

const loadRuntime = (): Promise<AiRuntime> => {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const [appCheckModule, aiModule, remoteConfigModule] = await Promise.all([
        import('firebase/app-check'),
        import('firebase/ai'),
        import('firebase/remote-config'),
      ]);

      // App Check: AI Logic은 App Check 토큰이 없으면 요청을 거절한다 (2026-11부터 강제)
      appCheckModule.initializeAppCheck(firebaseApp, {
        provider: new appCheckModule.ReCaptchaEnterpriseProvider(AI_INSIGHT_CONFIG.appCheckSiteKey),
        isTokenAutoRefreshEnabled: false,
      });
      window.__raimRecaptchaLoaded = true;

      // 모델 이름은 Remote Config에서 (실패하면 기본값)
      let modelName: string = AI_INSIGHT_CONFIG.defaultModel;
      try {
        const remoteConfig = remoteConfigModule.getRemoteConfig(firebaseApp);
        remoteConfig.settings.minimumFetchIntervalMillis = 6 * 60 * 60 * 1000;
        remoteConfig.defaultConfig = { [AI_INSIGHT_CONFIG.modelConfigKey]: AI_INSIGHT_CONFIG.defaultModel };
        await remoteConfigModule.fetchAndActivate(remoteConfig);
        const configured = remoteConfigModule.getValue(remoteConfig, AI_INSIGHT_CONFIG.modelConfigKey).asString().trim();
        if (/^[a-z0-9][a-z0-9.-]{2,60}$/.test(configured)) modelName = configured;
      } catch {
        // Remote Config를 못 읽어도 기본 모델로 계속한다
      }

      const ai = aiModule.getAI(firebaseApp, { backend: new aiModule.GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
      const { Schema } = aiModule;

      return {
        modelName,
        generate: async (prompt, topics) => {
          const request = (withThinkingLevel: boolean) =>
            aiModule
              .getGenerativeModel(ai, {
                model: modelName,
                systemInstruction: SYSTEM_INSTRUCTION,
                generationConfig: {
                  // 생각(thinking) 토큰도 이 한도에 들어간다
                  maxOutputTokens: 4096,
                  ...(withThinkingLevel ? { thinkingConfig: { thinkingLevel: aiModule.ThinkingLevel.LOW } } : {}),
                  responseMimeType: 'application/json',
                  responseSchema: Schema.object({
                    properties: {
                      insights: Schema.array({
                        items: Schema.object({
                          properties: {
                            topic: Schema.enumString({ enum: topics }),
                            text: Schema.string(),
                          },
                        }),
                      }),
                    },
                  }),
                },
              })
              .generateContent(prompt);
          const withThinkingLevel = supportsThinkingLevel(modelName);
          try {
            return (await request(withThinkingLevel)).response.text();
          } catch (error) {
            // Remote Config로 바꾼 모델이 생각 수준(LOW)을 받지 않으면(400) 생각 설정 없이 한 번만 다시 부른다
            const status = (error as { customErrorData?: { status?: number } })?.customErrorData?.status;
            if (!withThinkingLevel || status !== 400) throw error;
            return (await request(false)).response.text();
          }
        },
      };
    })().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
};

export interface AiInsightResult {
  model: string;
  /** 검사를 통과한 주제별 문장 */
  texts: Partial<Record<InsightTopic, string>>;
  /** 검사에서 떨어져 1단계 문장을 쓰는 주제 */
  rejected: InsightTopic[];
  fromCache: boolean;
}

/** scopeKey: 범위·기준일 (예: '전체|2026-12-18') */
export const generateAiInsights = async (facts: InsightFacts, scopeKey: string): Promise<AiInsightResult> => {
  const topics = availableTopics(facts);
  if (topics.length === 0) return { model: '', texts: {}, rejected: [], fromCache: false };

  const factsJson = JSON.stringify(facts);
  // 지시문(데이터 설명 포함)을 고치면 저장해 둔 문장 대신 새로 받는다
  const hash = hashOf(`${SYSTEM_INSTRUCTION}\n${factsJson}`);
  const cached = readCache().find((entry) => entry.key === scopeKey && entry.hash === hash);
  if (cached) {
    const texts: Partial<Record<InsightTopic, string>> = {};
    for (const topic of topics) {
      const checked = validateAiText(cached.texts[topic], facts);
      if (checked) texts[topic] = checked;
    }
    return { model: cached.model, texts, rejected: topics.filter((topic) => !texts[topic]), fromCache: true };
  }

  if (recentlyFailed()) throw new Error('recently-failed');

  try {
    const runtime = await loadRuntime();
    const prompt = [
      `다음 주제마다 인사이트를 하나씩 써 주세요: ${topics.map((topic) => `${topic}(${INSIGHT_TOPIC_LABELS[topic]})`).join(', ')}.`,
      '데이터(JSON):',
      factsJson,
    ].join('\n');
    const raw = await runtime.generate(prompt, topics);
    const parsed = JSON.parse(raw) as { insights?: { topic?: string; text?: string }[] };
    const texts: Partial<Record<InsightTopic, string>> = {};
    for (const item of parsed.insights ?? []) {
      const topic = item.topic as InsightTopic;
      if (!topics.includes(topic) || texts[topic]) continue;
      const checked = validateAiText(item.text, facts);
      if (checked) texts[topic] = checked;
    }
    writeCache({ key: scopeKey, hash, model: runtime.modelName, at: Date.now(), texts });
    return { model: runtime.modelName, texts, rejected: topics.filter((topic) => !texts[topic]), fromCache: false };
  } catch (error) {
    markFailed();
    // 데이터는 남기지 않고 원인만 남긴다 (App Check 403, 한도 429, 단종 모델 404 등)
    const code = (error as { code?: string; status?: number })?.code ?? (error as { status?: number })?.status ?? '';
    console.warn('[AI 인사이트] Gemini를 부르지 못해 자동 분석을 보여 줍니다.', code || (error as Error)?.message);
    throw error;
  }
};
