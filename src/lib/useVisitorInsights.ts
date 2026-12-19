import { useEffect, useMemo, useState } from 'react';
import type { ProgramType, VisitorRecord } from '@/store/useStore';
import { aiInsightAvailability, generateAiInsights } from './aiInsights';
import { buildAutoInsights, buildInsightFacts, insightBaseDate, type Insight } from './visitorInsights';

export type InsightSource = 'gemini' | 'auto';
export type AiStatus = 'off' | 'loading' | 'ready' | 'failed';

export interface ShownInsight extends Insight {
  source: InsightSource;
}

/**
 * 대시보드 인사이트: 1단계 문장을 바로 보여 주고, Gemini를 쓸 수 있으면 검사를 통과한 주제만 Gemini 문장으로 바꾼다.
 * 기준일은 어제까지라 오늘 실시간 집계로는 사실이 바뀌지 않는다 → Gemini도 하루에 범위별로 한 번 정도만 부른다.
 */
export function useVisitorInsights(
  records: readonly VisitorRecord[],
  isInitialized: boolean,
  program: 'all' | ProgramType,
  viewMode: 'daily' | 'weekly' | 'monthly' | 'yearly',
  selectedDate: string,
) {
  const baseDate = insightBaseDate(viewMode, selectedDate);
  const facts = useMemo(() => buildInsightFacts(records, { program, baseDate }), [records, program, baseDate]);
  const factsKey = useMemo(() => (facts ? JSON.stringify(facts) : ''), [facts]);
  // 사실이 같으면 문장도 같다 (실시간 집계로 records가 바뀌어도 다시 만들지 않는다)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const autoInsights = useMemo(() => buildAutoInsights(facts), [factsKey]);

  const [ai, setAi] = useState<{ factsKey: string; texts: Partial<Record<string, string>>; model: string } | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus>('off');

  useEffect(() => {
    if (!isInitialized || !facts) return;
    if (!aiInsightAvailability().available) {
      setAiStatus('off');
      return;
    }
    let cancelled = false;
    setAiStatus('loading');
    // 처음 열 때 기록이 캐시 → 서버 순으로 연달아 들어오므로 잠깐 기다렸다가 부른다
    const timer = window.setTimeout(() => {
      generateAiInsights(facts, `${program}|${baseDate}`)
        .then((result) => {
          if (cancelled) return;
          setAi({ factsKey, texts: result.texts, model: result.model });
          setAiStatus('ready');
        })
        .catch(() => {
          if (!cancelled) setAiStatus('failed');
        });
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [factsKey, isInitialized]);

  const insights: ShownInsight[] = autoInsights.map((item) => {
    const text = ai && ai.factsKey === factsKey ? ai.texts[item.topic] : undefined;
    return text ? { ...item, text, source: 'gemini' } : { ...item, source: 'auto' };
  });

  return {
    insights,
    aiStatus,
    aiModel: ai && ai.factsKey === factsKey ? ai.model : null,
    aiEnabled: aiStatus !== 'off',
  };
}
