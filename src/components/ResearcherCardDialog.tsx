import { useMemo, useState } from 'react';
import { FileDown, IdCard, Layers, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useModalA11y } from '@/lib/useModalA11y';
import type { ReservationGroup } from '@/lib/reservationUtils';
import {
  PRINTED_CARD_YEAR,
  collectStudentNames,
  todayIsoDate,
  findUnsupportedNames,
  parseIssueDate,
  parseNameLines,
} from '@/lib/researcherCard';
import { researcherCardPageCount, type ResearcherCardInput } from '@/lib/researcherCardPdf';

/**
 * 주니어 연구원증 만들기 창.
 *
 * 자율주행 회차 카드에서 열면 확정 예약의 학생 이름과 이용일을 미리 채워 두고,
 * '직접 만들기'로 열면(group = null) 빈 이름 칸과 오늘 날짜로 시작한다. 직원이 고친 뒤 PDF로 내려받는다.
 * [개인정보 보호] 이름은 이 창의 로컬 상태에만 있고 닫으면 사라진다.
 * 네트워크 요청·로그 출력·브라우저 저장소 저장을 하지 않는다.
 */

interface ResearcherCardDialogProps {
  /** 예약 회차에서 열었으면 그 회차, 직접 만들기면 null */
  group: ReservationGroup | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: ResearcherCardInput) => void;
}

const FIELD = 'w-full bg-white/70 border border-white rounded-xl px-3 py-2 text-sm font-medium text-brand-dark placeholder:text-brand-muted/60';
const LABEL = 'block text-xs font-bold text-brand-dark mb-1.5';
const HINT = 'text-2xs font-medium text-brand-muted mt-1.5 leading-relaxed';
const WARN = 'mt-1.5 flex items-start gap-1.5 text-2xs font-bold text-amber-700 leading-relaxed';

export default function ResearcherCardDialog({ group, busy, onClose, onSubmit }: ResearcherCardDialogProps) {
  const initial = useMemo(
    () => (group ? collectStudentNames(group.entries) : { names: [] as string[], missingCount: 0 }),
    [group],
  );
  const [namesText, setNamesText] = useState(() => initial.names.join('\n'));
  const [issueDate, setIssueDate] = useState(() => group?.useDate || todayIsoDate());
  // 기본은 원본 인쇄용 PDF처럼 디자인 앞·뒷면까지 넣는다
  const [withDesign, setWithDesign] = useState(true);
  const dialogRef = useModalA11y(true, busy ? undefined : onClose);

  const names = useMemo(() => parseNameLines(namesText), [namesText]);
  const unsupported = useMemo(() => findUnsupportedNames(names), [names]);
  const date = parseIssueDate(issueDate);
  const canSubmit = !busy && names.length > 0 && unsupported.length === 0 && date !== null;

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({ names, issueDate, withDesign });
  };

  return (
    <div className="fixed inset-0 bg-brand-black/40 backdrop-blur-sm z-[100] flex justify-center items-center p-4 animate-fade-in">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="researcher-card-title"
        tabIndex={-1}
        className="bg-white/80 backdrop-blur-[24px] rounded-[2rem] w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-white/80"
      >
        <div className="flex items-center justify-between gap-2 p-5 border-b border-white/50 bg-white/50">
          <div className="flex items-center gap-2 min-w-0">
            <div className="bg-brand-blue/10 p-2 rounded-xl text-brand-blue border border-brand-blue/20 shrink-0">
              <IdCard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="researcher-card-title" className="text-lg font-bold text-brand-dark tracking-tight truncate">
                주니어 연구원증 만들기
              </h2>
              <p className="text-2xs font-medium text-brand-muted truncate">
                {group ? (
                  <>
                    {group.programName} · {group.useDate}
                    {group.timeRange && ` ${group.timeRange}`}
                  </>
                ) : (
                  '직접 입력 — 예약 파일 없이 만듭니다'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="연구원증 만들기 닫기"
            className="min-h-11 min-w-11 shrink-0 flex items-center justify-center text-brand-muted hover:text-brand-dark hover:bg-white/50 rounded-full transition-all disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          <p className="text-xs font-medium text-brand-muted leading-relaxed">
            학생 <strong className="text-brand-dark">이름</strong>과 <strong className="text-brand-dark">발급일의 월·일</strong>을 넣은
            연구원증 PDF를 만듭니다. 원본 인쇄용 PDF처럼 학생마다 <strong className="text-brand-dark">앞면 → 뒷면</strong> 2쪽씩
            이어집니다.
          </p>

          <div>
            <label htmlFor="researcher-card-date" className={LABEL}>
              발급일
            </label>
            <input
              id="researcher-card-date"
              type="date"
              value={issueDate}
              onChange={(event) => setIssueDate(event.target.value)}
              className={cn(FIELD, 'tnum')}
            />
            {date === null ? (
              <p className={WARN}>
                <TriangleAlert className="w-4 h-4 shrink-0" />
                <span>발급일을 골라 주세요.</span>
              </p>
            ) : date.year !== PRINTED_CARD_YEAR ? (
              <p className={WARN}>
                <TriangleAlert className="w-4 h-4 shrink-0" />
                <span>
                  카드에는 연도 '{PRINTED_CARD_YEAR}.'이 인쇄돼 있어 {date.year}년 날짜도{' '}
                  <span className="tnum">
                    '{PRINTED_CARD_YEAR}. {date.month}. {date.day}.'
                  </span>
                  로 찍힙니다. 날짜를 확인해 주세요.
                </span>
              </p>
            ) : (
              <p className={HINT}>
                카드에는{' '}
                <span className="font-bold text-brand-dark tnum">
                  {PRINTED_CARD_YEAR}. {date.month}. {date.day}.
                </span>
                로 보입니다. 연도는 인쇄돼 있어 월·일만 찍습니다.
              </p>
            )}
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
              <label htmlFor="researcher-card-names" className="text-xs font-bold text-brand-dark">
                학생 이름 <span className="font-medium text-brand-muted">(한 줄에 한 명)</span>
              </label>
              <span className="text-2xs font-bold text-brand-blue shrink-0">
                <span className="tnum">{names.length}</span>명
              </span>
            </div>
            <textarea
              id="researcher-card-names"
              value={namesText}
              onChange={(event) => setNamesText(event.target.value)}
              rows={8}
              // 브라우저 맞춤법 검사가 이름을 외부로 보내지 않도록 끈다
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              placeholder="학생 이름을 한 줄에 한 명씩 적어 주세요"
              className={cn(FIELD, 'resize-y leading-relaxed text-selectable')}
            />
            {initial.missingCount > 0 && (
              <p className={HINT}>
                학생 이름 칸이 비어 있는 예약이 <span className="font-bold text-brand-dark tnum">{initial.missingCount}</span>건
                있습니다. 필요하면 직접 추가해 주세요.
              </p>
            )}
            {unsupported.length > 0 && (
              <p className={WARN}>
                <TriangleAlert className="w-4 h-4 shrink-0" />
                <span>
                  <span className="tnum">{unsupported.join(', ')}</span>번째 이름에 카드 글꼴에 없는 글자(한자·특수문자 등)가
                  있습니다. 한글이나 영문으로 고쳐 주세요.
                </span>
              </p>
            )}
          </div>

          <button
            type="button"
            aria-pressed={withDesign}
            onClick={() => setWithDesign((previous) => !previous)}
            className={cn(
              'w-full min-h-11 text-left rounded-2xl p-4 border transition-all active:scale-[0.99]',
              withDesign ? 'bg-brand-blue/10 border-brand-blue/30' : 'bg-white/40 border-white/60 shadow-sm',
            )}
          >
            <p className="text-xs font-bold text-brand-dark flex items-center">
              <Layers className="w-4 h-4 mr-1.5" />
              카드 디자인 겹쳐 넣기 (앞·뒷면) {withDesign ? '켜짐' : '꺼짐'}
            </p>
            <p className="text-2xs font-medium text-brand-muted mt-1 leading-relaxed">
              {withDesign
                ? 'CR80 카드(85.6 × 54mm) 크기 쪽에 디자인을 깔고, 학생마다 앞면 다음에 뒷면을 넣습니다.'
                : '글자만 — 미리 인쇄한 CR80 카드에 이름·월·일만 찍을 때 씁니다. 학생마다 1쪽입니다.'}
            </p>
          </button>

          <p className="text-2xs font-medium text-brand-muted leading-relaxed">
            {withDesign ? (
              <>
                카드 프린터에서 <strong className="text-brand-dark">양면 인쇄</strong>, 배율은{' '}
                <strong className="text-brand-dark">실제 크기(100%)</strong>로 뽑으세요. 쪽마다 카드 한 면(85.6 × 54mm)입니다.
              </>
            ) : (
              <>
                카드 프린터 배율은 <strong className="text-brand-dark">실제 크기(100%)</strong>로 인쇄하세요. 위치가 어긋나면
                디자인을 켠 파일을 먼저 한 장 뽑아 카드와 겹쳐 확인해 주세요.
              </>
            )}
          </p>
        </div>

        <div className="p-4 border-t border-white/50 bg-white/50 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 min-h-11 rounded-xl bg-white/70 hover:bg-white border border-white text-brand-dark text-sm font-bold transition-all active:scale-95 disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="flex-[2] min-h-11 flex items-center justify-center gap-2 rounded-xl bg-brand-dark hover:bg-brand-blue text-white text-sm font-bold shadow-md transition-all active:scale-95 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>
              PDF 내려받기 (<span className="tnum">{researcherCardPageCount({ names, withDesign })}</span>쪽)
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
