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
 * - 돌아온 문장의 숫자가 사실에 없거나, 월요일을 붐비는 요일처럼 말하면 그 주제는 버리고 1단계 문장을 쓴다.
 *
 * [비용·개인정보]
 * - 같은 사실(기준일·범위·숫자)이면 이 기기에 저장한 결과를 다시 쓴다. 실패하면 30분 동안 다시 부르지 않는다.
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

const SYSTEM_INSTRUCTION = [
  '당신은 서울로봇인공지능과학관 체험관 운영 데이터를 직원에게 설명하는 분석가입니다.',
  '규칙:',
  '1. 사용자가 준 JSON의 숫자만 쓰세요. 합·차·비율을 새로 계산하거나 숫자를 지어내지 마세요.',
  '2. 과학관은 월요일 정기 휴관입니다. 공휴일과 문을 연 월요일은 holiday 항목에만 있고 요일 비교(weekly)에는 없습니다. 월요일을 붐비는 요일로 말하지 마세요.',
  '3. openDays·sessions가 4보다 작은 항목은 단정하지 말고 표본이 적다고 밝히세요.',
  '4. 주제마다 2~3문장, 존댓말로 쓰세요. 첫 문장은 핵심 수치, 마지막 문장은 데이터에 근거한 실행 제안 하나입니다.',
  '5. 핵심 수치는 **굵게**로 감싸고, 제목·목록·링크 같은 다른 마크다운은 쓰지 마세요.',
  '6. 데이터에 없는 원인은 단정하지 말고 가능성으로만 말하세요.',
].join('\n');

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
          const model = aiModule.getGenerativeModel(ai, {
            model: modelName,
            systemInstruction: SYSTEM_INSTRUCTION,
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 2048,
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
          });
          const result = await model.generateContent(prompt);
          return result.response.text();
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
  const hash = hashOf(factsJson);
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
