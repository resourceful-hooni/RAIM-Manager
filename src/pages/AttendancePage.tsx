import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { toast } from 'sonner';
import {
  ChevronDown,
  ClipboardList,
  Eye,
  EyeOff,
  FileArchive,
  FileSpreadsheet,
  FileText,
  IdCard,
  MessageSquare,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ReservationGroup,
  ReservationParseError,
  SortOrder,
  buildAttendanceTitle,
  buildCompositionNote,
  buildSmsList,
  maskName,
  maskNameList,
  maskPhone,
  parseReservationWorkbook,
  resolveGroup,
  serviceNameFromFileName,
  titleLabelFromService,
} from '@/lib/reservationUtils';
import { CsvEncoding, XLSX_MIME, attendanceFileName, smsFileName, smsMessageFileName } from '@/lib/attendanceExport';
import {
  downloadAttendanceXlsx,
  downloadAttendanceZip,
  downloadResearcherCards,
  downloadSmsCsv,
  downloadSmsMessageTxt,
} from '@/lib/attendanceDownload';
import { collectStudentNames, isResearcherCardProgram, manualCardSource } from '@/lib/researcherCard';
import type { ResearcherCardInput } from '@/lib/researcherCardPdf';
import ResearcherCardDialog from '@/components/ResearcherCardDialog';
import { collectDroppedFiles, expandToWorkbooks } from '@/lib/fileDropUtils';
import { buildSmsMessage } from '@/lib/smsMessage';
import {
  RAIM_EXTENSION_STORE_URL,
  RAIM_EXTENSION_ZIP_URL,
  connectExtensionBridge,
  detectExtension,
  type ExtensionStatus,
} from '@/lib/extensionBridge';

/**
 * 예약현황조회(.xlsx) → 출석부(.xlsx) + 문자발송 명단(.csv) + 문자 내용(.txt) 변환 페이지.
 *
 * [개인정보 보호]
 * 업로드한 파일은 브라우저 밖으로 나가지 않는다. 서버 전송·Firestore 저장·콘솔 출력이 없고,
 * 신청자 정보는 이 페이지의 로컬 상태에만 머물다가 초기화하면 사라진다.
 * 화면에는 기본적으로 이름·번호를 가려서 보여준다.
 */

const CARD = 'bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-6 relative overflow-hidden';
const CARD_HEADING = 'text-sm font-extrabold text-brand-dark mb-2 flex items-center tracking-tight';
const CARD_DESC = 'text-xs font-medium text-brand-muted mb-5 leading-relaxed';
const SUB_PANEL = 'bg-white/40 border border-white/60 shadow-sm backdrop-blur-sm rounded-2xl p-4';
// min-h-11 = 2.75rem — 이 앱의 루트 폰트(17px)에서 46.75px로, 태블릿 터치 최소 크기를 넘긴다
const PILL = 'inline-flex items-center justify-center px-3 py-1.5 text-xs font-bold rounded-xl transition-all active:scale-95 border';
const PILL_ON = 'bg-white/80 text-brand-blue border-white shadow-sm';
const PILL_OFF = 'bg-transparent text-brand-muted border-transparent hover:text-brand-dark';
const ACTION_BUTTON = 'flex items-center justify-center space-x-2 min-h-11 py-3 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-50';

/** 태블릿 세로에서 열이 뭉개지지 않도록 표에 주는 최소 폭 (넘치면 가로 스크롤) */
const TABLE_MIN_WIDTH = 'min-w-[38rem]';

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: 'applied', label: '신청일 순' },
  { value: 'name', label: '이름 순 (가나다)' },
];

const ENCODING_OPTIONS: { value: CsvEncoding; label: string }[] = [
  { value: 'cp949', label: 'CP949 (문자발송 프로그램)' },
  { value: 'utf8', label: 'UTF-8 (엑셀에서 열기)' },
];

export default function AttendancePage() {
  const [rawGroups, setRawGroups] = useState<ReservationGroup[]>([]);
  /** 직접 고친 제목 문구 (키는 서비스명, 직접 올린 파일은 '') */
  const [labelEdits, setLabelEdits] = useState<Record<string, string>>({});
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>('applied');
  const [csvEncoding, setCsvEncoding] = useState<CsvEncoding>('cp949');
  const [showPersonalData, setShowPersonalData] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  /** 연구원증 만들기 창을 연 회차 (옵션이 바뀌어도 최신 명단을 쓰도록 id로 기억한다) */
  const [cardGroupId, setCardGroupId] = useState<string | null>(null);
  /** 예약 파일 없이 연구원증을 직접 만드는 창 */
  const [isManualCardOpen, setIsManualCardOpen] = useState(false);
  /** 크롬 확장 연결 상태 (확인 전에는 null) */
  const [extensionStatus, setExtensionStatus] = useState<ExtensionStatus | null>(null);

  const groups = useMemo(
    () => rawGroups.map((group) => resolveGroup(group, { includeCancelled, sortOrder })),
    [rawGroups, includeCancelled, sortOrder],
  );

  // 초기화로 회차가 사라지면 창도 함께 닫힌다
  const cardGroup = groups.find((group) => group.id === cardGroupId) ?? null;

  // 회차마다 양식을 골라 날짜만 바꾼 문자 내용 (신청자 정보와 무관해 옵션이 바뀌어도 같다)
  const cards = useMemo(() => groups.map((group) => ({ group, message: buildSmsMessage(group) })), [groups]);

  const totalEntries = groups.reduce((sum, group) => sum + group.entries.length, 0);

  // 제목 문구는 서비스마다 따로 정한다 (위크앤드·브레인 에듀투어를 함께 받아도 섞이지 않게)
  const services = useMemo(() => Array.from(new Set(groups.map((group) => group.serviceName))), [groups]);
  const labelFor = (group: Pick<ReservationGroup, 'serviceName'>) =>
    labelEdits[group.serviceName] ?? titleLabelFromService(group.serviceName);

  // 같은 날 같은 프로그램이 두 회차 이상이면 파일명·제목이 겹치므로 시간을 덧붙인다
  const needsTime = useMemo(() => {
    const seen = new Map<string, number>();
    groups.forEach((group) => {
      const key = `${group.mmdd}__${group.programShortName}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    });
    return (group: ReservationGroup) => (seen.get(`${group.mmdd}__${group.programShortName}`) ?? 0) > 1;
  }, [groups]);

  /**
   * 파일 선택·드래그앤드롭·크롬 확장 공통 처리.
   * 폴더나 ZIP을 받으면 안에 든 엑셀까지 꺼내서 한 번에 변환한다.
   * 반환값은 파일 이름별로 읽어 낸 회차 수다 (읽지 못한 파일은 빠진다).
   */
  const ingestFiles = async (files: File[]): Promise<Map<string, number>> => {
    const sessionsByFile = new Map<string, number>();
    if (files.length === 0) return sessionsByFile;

    try {
      setIsProcessing(true);
      const { workbooks, skipped } = await expandToWorkbooks(files);

      if (workbooks.length === 0) {
        toast.error('엑셀 파일을 찾지 못했습니다. 예약현황조회 .xlsx 파일이나 그 파일이 든 폴더·ZIP을 올려 주세요.');
        return sessionsByFile;
      }

      const parsed: ReservationGroup[] = [];
      const failures: { fileName: string; message: string }[] = [];

      /**
       * 한 번에 올린 파일들 사이에서 날짜·시간·회차명이 같은 회차가 나오면
       * 명단까지 같을 때(같은 파일을 두 번 올림)는 하나로 합치고,
       * 명단이 다를 때(회차명이 같은 다른 서비스)는 덮어쓰지 않고 따로 둔다.
       * 비교용 키는 메모리 안에서만 쓰고 어디에도 내보내지 않는다.
       */
      const batchGroups = new Map<string, ReservationGroup>();
      let separatedCount = 0;
      const rosterKey = (group: ReservationGroup) =>
        [...group.entries, ...group.excludedEntries]
          .map((entry) => `${entry.phoneDigits}|${entry.appliedAt}|${entry.status}`)
          .sort()
          .join('\n');

      // 파일 하나가 잘못돼도 나머지 파일은 살린다
      for (const [index, workbook] of workbooks.entries()) {
        try {
          const fileGroups = parseReservationWorkbook(workbook.buffer, serviceNameFromFileName(workbook.name)).map((group) => {
            const sameId = batchGroups.get(group.id);
            if (!sameId || rosterKey(sameId) === rosterKey(group)) return group;
            separatedCount += 1;
            return { ...group, id: `${group.id}__file${index}` };
          });
          fileGroups.forEach((group) => batchGroups.set(group.id, group));
          parsed.push(...fileGroups);
          sessionsByFile.set(workbook.name, fileGroups.length);
        } catch (error) {
          // 오류 메시지에 예약자 정보가 섞이지 않도록 안내 문구만 모은다
          failures.push({
            fileName: workbook.name,
            message:
              error instanceof ReservationParseError
                ? error.message
                : '엑셀 파일을 읽는 중 오류가 발생했습니다.',
          });
        }
      }

      if (parsed.length > 0) {
        // 같은 회차를 다시 올리면 최신 파일 기준으로 대체한다.
        // 확장에서 들어온 파일은 등록 시점의 함수로 처리될 수 있어, 이전 상태는 함수형 갱신으로 받는다.
        setRawGroups((previous) => {
          const merged = new Map<string, ReservationGroup>();
          [...previous, ...parsed].forEach((group) => merged.set(group.id, group));
          return Array.from(merged.values()).sort(
            (a, b) =>
              a.useDate.localeCompare(b.useDate) ||
              a.timeRange.localeCompare(b.timeRange) ||
              a.programName.localeCompare(b.programName),
          );
        });
        toast.success(`${parsed.length}개 회차를 불러왔습니다.`);
        if (separatedCount > 0) {
          toast.warning(
            `날짜·시간·회차명이 같은데 명단이 다른 회차 ${separatedCount}개를 따로 표시했습니다. 서로 다른 서비스일 수 있으니 확인해 주세요.`,
          );
        }
      }

      if (failures.length === 1) {
        // 파일명에는 사람 이름이 들어 있을 수 있어 화면에 그대로 띄우지 않는다
        toast.error(failures[0].message);
      } else if (failures.length > 1) {
        toast.error(`${failures.length}개 파일을 읽지 못했습니다. 예약현황조회 원본 파일인지 확인해 주세요.`);
      }

      if (skipped.length > 0) {
        toast.warning(`엑셀이 아니어서 건너뛴 파일 ${skipped.length}개가 있습니다.`);
      }
    } catch {
      // 압축 해제·파일 읽기 자체가 실패하면 여기로 온다.
      // 잡지 않으면 처리 중 상태가 풀리지 않아 업로드 버튼이 영영 눌리지 않는다.
      toast.error('파일을 읽지 못했습니다. 파일을 다시 선택해 주세요.');
    } finally {
      setIsProcessing(false);
    }
    return sessionsByFile;
  };

  // 확장 연결은 한 번만 맺고, 호출할 때마다 최신 ingestFiles를 쓴다
  const ingestRef = useRef(ingestFiles);
  ingestRef.current = ingestFiles;

  /**
   * 크롬 확장(RAIM 예약현황 일괄 출력)이 공공예약 사이트에서 받은 엑셀을 넘겨주면
   * 직접 올린 파일과 똑같이 처리한다. 확장에는 회차 수만 돌려준다.
   */
  useEffect(() => {
    let cancelled = false;
    void detectExtension().then((status) => {
      if (!cancelled) setExtensionStatus(status);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () =>
      connectExtensionBridge(async (incoming) => {
        toast.info(`확장 프로그램에서 엑셀 ${incoming.length}개를 받았습니다.`);
        const files = incoming.map((item) => new File([item.buffer], item.name, { type: XLSX_MIME }));
        const sessionsByFile = await ingestRef.current(files);
        return incoming.map((item) => ({
          id: item.id,
          sessions: sessionsByFile.get(item.name) ?? 0,
          ok: sessionsByFile.has(item.name),
        }));
      }),
    [],
  );

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    const files: File[] = [];
    for (let index = 0; index < (fileList?.length ?? 0); index += 1) {
      const file = fileList?.item(index);
      if (file) files.push(file);
    }
    try {
      await ingestFiles(files);
    } finally {
      // 같은 파일을 다시 선택해도 change 이벤트가 오도록 항상 비운다
      event.target.value = '';
    }
  };

  // 드래그가 자식 요소를 지날 때마다 leave가 발생해, 깊이를 세어 깜빡임을 막는다
  const dragDepth = useRef(0);

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragging(false);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    if (isProcessing || !event.dataTransfer) return;
    const files = await collectDroppedFiles(event.dataTransfer);
    await ingestFiles(files);
  };

  const handleDownloadAttendance = async (group: ReservationGroup) => {
    if (group.entries.length === 0) {
      toast.warning('명단이 비어 있어 출석부를 만들 수 없습니다.');
      return;
    }
    try {
      setIsProcessing(true);
      toast.info('파일 생성 중...');
      await downloadAttendanceXlsx(group, labelFor(group), needsTime(group));
      toast.success(`출석부를 내려받았습니다. (${group.entries.length}건 / ${group.totalHeadcount}명)`);
    } catch {
      toast.error('출석부를 만드는 중 오류가 발생했습니다.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadSms = async (group: ReservationGroup) => {
    if (group.entries.length === 0) {
      toast.warning('명단이 비어 있어 문자발송 파일을 만들 수 없습니다.');
      return;
    }
    try {
      setIsProcessing(true);
      const { count, unsupportedCount } = await downloadSmsCsv(group, csvEncoding, needsTime(group));
      toast.success(`문자발송 명단을 내려받았습니다. (${count}건)`);
      if (unsupportedCount > 0) {
        toast.warning(`${unsupportedCount}건은 CP949로 표현할 수 없는 글자가 있어 ?로 바뀌었습니다.`);
      }
    } catch {
      toast.error('문자발송 파일을 만드는 중 오류가 발생했습니다.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadMessage = (group: ReservationGroup) => {
    try {
      if (!downloadSmsMessageTxt(group, needsTime(group))) {
        toast.warning('이 프로그램은 문자 내용 양식이 없어 만들 수 없습니다.');
        return;
      }
      toast.success('문자 내용을 내려받았습니다.');
    } catch {
      toast.error('문자 내용 파일을 만드는 중 오류가 발생했습니다.');
    }
  };

  const closeCardDialog = () => {
    setCardGroupId(null);
    setIsManualCardOpen(false);
  };

  /** 주니어 연구원증 PDF — 자율주행 회차(group) 또는 직접 만들기(null). 안내에는 장수만 보여 준다 */
  const handleDownloadCards = async (group: ReservationGroup | null, input: ResearcherCardInput) => {
    try {
      setIsProcessing(true);
      if (group) {
        await downloadResearcherCards(group, input, needsTime(group));
      } else {
        await downloadResearcherCards(manualCardSource(input.issueDate), input);
      }
      toast.success(
        input.withDesign
          ? `연구원증을 내려받았습니다. (${input.names.length}명 · 앞뒤 ${input.names.length * 2}쪽)`
          : `글자만 있는 연구원증을 내려받았습니다. (${input.names.length}장)`,
      );
      closeCardDialog();
    } catch {
      toast.error('연구원증을 만드는 중 오류가 발생했습니다.');
    } finally {
      setIsProcessing(false);
    }
  };

  /** 여러 회차를 파일마다 따로 받지 않고 ZIP 하나로 받는다 */
  const handleDownloadAll = async () => {
    const targets = groups.filter((group) => group.entries.length > 0);
    if (targets.length === 0) {
      toast.warning('내려받을 명단이 없습니다.');
      return;
    }

    try {
      setIsProcessing(true);
      toast.info(`${targets.length}개 회차를 ZIP으로 묶는 중...`);

      const result = await downloadAttendanceZip(targets, { label: labelFor, encoding: csvEncoding, withTime: needsTime });

      // 파일명에는 회차 정보만 들어가고 신청자 정보는 담기지 않는다 (안내에 그대로 써도 안전)
      if (result.fileCount === 0) {
        toast.error('파일을 하나도 만들지 못했습니다.', {
          description: '잠시 후 회차별 버튼으로 다시 시도해 주세요.',
        });
        return;
      }
      if (result.failedFiles.length === 0) {
        toast.success(`${targets.length}개 회차 · 파일 ${result.fileCount}개를 ZIP 하나로 내려받았습니다.`, {
          description: result.fileName,
        });
      } else {
        toast.warning(`파일 ${result.fileCount}개를 ZIP으로 내려받고 ${result.failedFiles.length}개는 실패했습니다.`, {
          description: `실패: ${result.failedFiles.join(', ')} — 회차별 버튼으로 다시 내려받아 주세요.`,
        });
      }
      if (result.missingMessages.length > 0) {
        toast.warning(`문자 내용 양식이 없어 문자내용 파일을 뺀 회차: ${result.missingMessages.join(', ')}`);
      }
      if (result.unsupportedCount > 0) {
        toast.warning(`${result.unsupportedCount}건은 CP949로 표현할 수 없는 글자가 있어 ?로 바뀌었습니다.`);
      }
    } catch {
      toast.error('ZIP 파일을 만드는 중 오류가 발생했습니다.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    setRawGroups([]);
    setShowPersonalData(false);
    toast.success('불러온 예약 정보를 지웠습니다.');
  };

  return (
    <div
      className="p-3 sm:p-4 space-y-4 sm:space-y-6 max-w-4xl mx-auto w-full"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <h2 className="text-xl font-extrabold mb-6 text-brand-dark tracking-tight ml-1">출석부 변환 (Attendance)</h2>

      {/* 업로드 (페이지 어디에 놓아도 받지만, 이 카드에서 상태를 보여 준다) */}
      <div
        className={cn(
          CARD,
          'transition-colors',
          isDragging && 'border-brand-blue/70 bg-brand-blue/5 outline-2 outline-dashed outline-brand-blue/50 outline-offset-4',
        )}
      >
        <h3 className={CARD_HEADING}>
          <Upload className="w-5 h-5 mr-2 text-emerald-600" />
          예약현황조회 업로드
        </h3>
        <p className={CARD_DESC}>
          예약 시스템에서 내려받은 <strong>예약현황조회(.xlsx)</strong> 파일을 올리면 회차별 출석부와 문자발송 명단, 날짜를 맞춘 문자 내용을
          만들어 드립니다. 여러 프로그램 파일을 한 번에 올릴 수 있고, <strong>파일·폴더·ZIP을 이 화면에 끌어다 놓아도</strong> 됩니다.
          크롬 확장 <strong>RAIM 예약현황 일괄 출력</strong>을 쓰면 공공예약 관리자 화면에서 고른 서비스가 이 화면으로 바로 들어옵니다.
        </p>

        {extensionStatus?.installed && (
          <p className="-mt-3 mb-4 text-2xs font-bold text-emerald-700">
            ✓ 크롬 확장 연결됨{extensionStatus.version ? ` (v${extensionStatus.version})` : ''} — 공공예약 예약현황관리에서 서비스를 골라
            보내면 이 화면으로 바로 들어옵니다.
          </p>
        )}
        {extensionStatus && !extensionStatus.installed && RAIM_EXTENSION_STORE_URL && (
          <p className="-mt-3 mb-4 text-2xs font-medium text-brand-muted">
            크롬 확장이 아직 없습니다.{' '}
            <a
              href={RAIM_EXTENSION_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-brand-blue underline underline-offset-2"
            >
              크롬 웹스토어에서 설치하기
            </a>
          </p>
        )}
        {/* 웹스토어에 올리기 전에는 설명서의 압축해제 설치 파일을 안내한다 */}
        {extensionStatus && !extensionStatus.installed && !RAIM_EXTENSION_STORE_URL && (
          <p className="-mt-3 mb-4 text-2xs font-medium text-brand-muted">
            크롬 확장이 아직 없습니다.{' '}
            <a href={RAIM_EXTENSION_ZIP_URL} download className="font-bold text-brand-blue underline underline-offset-2">
              설치 파일 받기
            </a>{' '}
            · 설치 방법은 화면 위쪽 <strong>설명서</strong> › 8. 크롬 확장에 있습니다.
          </p>
        )}

        {/* 파일 입력은 sr-only로 숨긴다 — hidden이면 키보드 포커스를 받지 못한다 */}
        <label
          className={cn(
            'w-full flex items-center justify-center space-x-2 min-h-11 py-3.5 rounded-2xl text-sm font-bold transition-all shadow-md cursor-pointer',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-blue has-[:focus-visible]:outline-offset-2',
            isProcessing
              ? 'bg-white/50 text-brand-muted cursor-not-allowed border border-white/60'
              : 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-brand-black active:scale-[0.98]',
          )}
        >
          <Upload className="w-4 h-4" />
          <span>{isProcessing ? '처리 중...' : isDragging ? '여기에 놓으세요' : '예약현황조회 파일 선택'}</span>
          <input
            type="file"
            accept=".xlsx,.xls,.zip"
            multiple
            onChange={handleUpload}
            disabled={isProcessing}
            className="sr-only"
          />
        </label>

        <div className="mt-4 flex items-start space-x-2 text-2xs font-medium text-brand-muted leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-px" />
          <span>
            업로드한 파일은 <strong>브라우저 안에서만</strong> 변환됩니다. 신청자 이름과 연락처는 서버나 데이터베이스에 저장되지 않고,
            페이지를 벗어나거나 초기화하면 사라집니다.
          </span>
        </div>
      </div>

      {/* 연구원증 직접 만들기 (예약 파일 없이도 늘 보인다) */}
      <div className={cn(CARD, 'flex flex-col sm:flex-row sm:items-center gap-4')}>
        <div className="flex-1 min-w-0">
          <h3 className={CARD_HEADING}>
            <IdCard className="w-5 h-5 mr-2 text-sky-700" />
            주니어 연구원증 직접 만들기
          </h3>
          <p className="text-xs font-medium text-brand-muted leading-relaxed">
            예약 파일 없이 학생 이름을 적어 자율주행 <strong>주니어 연구원증</strong> PDF(학생마다 앞·뒷면)를 만듭니다. 현장에서
            추가된 학생에게 쓰세요. 자율주행 회차 예약을 올리면 그 회차 카드에서 이름이 미리 채워진 채로 만들 수도 있습니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsManualCardOpen(true)}
          disabled={isProcessing}
          className={cn(ACTION_BUTTON, 'sm:w-48 shrink-0 px-4 bg-sky-700 hover:bg-sky-800 border border-sky-800/40 text-white shadow-md')}
        >
          <IdCard className="w-4 h-4" />
          <span>연구원증 만들기</span>
        </button>
      </div>

      {groups.length > 0 && (
        <>
          {/* 옵션 */}
          <div className={CARD}>
            <h3 className={CARD_HEADING}>
              <ClipboardList className="w-5 h-5 mr-2 text-brand-blue" />
              출력 설정
            </h3>

            <div className="space-y-3">
              <div className={SUB_PANEL}>
                <p className="text-xs font-bold text-brand-dark mb-2">제목 문구</p>
                <div className="space-y-3">
                  {services.map((serviceName) => {
                    const sample = groups.find((group) => group.serviceName === serviceName) ?? groups[0];
                    return (
                      <label key={serviceName || '__direct'} className="block">
                        {(serviceName || services.length > 1) && (
                          <span className="block text-2xs font-bold text-brand-muted mb-1">
                            {serviceName || '직접 올린 파일'}
                          </span>
                        )}
                        <input
                          type="text"
                          value={labelFor(sample)}
                          onChange={(event) =>
                            setLabelEdits((previous) => ({ ...previous, [serviceName]: event.target.value }))
                          }
                          placeholder={titleLabelFromService(serviceName)}
                          className="w-full bg-white/70 border border-white rounded-xl px-3 py-2 text-sm font-medium text-brand-dark placeholder:text-brand-muted/60"
                        />
                        <span className="block text-2xs font-medium text-brand-muted mt-1 leading-relaxed">
                          출석부 제목은 <span className="font-bold">{buildAttendanceTitle(sample, labelFor(sample))}</span> 형태로
                          들어갑니다.
                        </span>
                      </label>
                    );
                  })}
                </div>
                <p className="text-2xs font-medium text-brand-muted mt-2 leading-relaxed">
                  크롬 확장으로 받은 회차는 서비스 이름으로 문구가 정해집니다. 직접 올린 파일은 '{titleLabelFromService('')}'가
                  기본입니다.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className={cn(SUB_PANEL, 'flex-1')}>
                  <p id="attendance-sort-label" className="text-xs font-bold text-brand-dark mb-2">
                    정렬
                  </p>
                  <div role="group" aria-labelledby="attendance-sort-label" className="flex flex-wrap gap-1">
                    {SORT_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={sortOrder === option.value}
                        onClick={() => setSortOrder(option.value)}
                        className={cn(PILL, sortOrder === option.value ? PILL_ON : PILL_OFF)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={cn(SUB_PANEL, 'flex-1')}>
                  <p id="attendance-encoding-label" className="text-xs font-bold text-brand-dark mb-2">
                    문자발송 파일 인코딩
                  </p>
                  <div role="group" aria-labelledby="attendance-encoding-label" className="flex flex-wrap gap-1">
                    {ENCODING_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={csvEncoding === option.value}
                        onClick={() => setCsvEncoding(option.value)}
                        className={cn(PILL, csvEncoding === option.value ? PILL_ON : PILL_OFF)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  aria-pressed={includeCancelled}
                  onClick={() => setIncludeCancelled((prev) => !prev)}
                  className={cn(SUB_PANEL, 'flex-1 min-h-11 text-left active:scale-[0.99] transition-all')}
                >
                  <p className="text-xs font-bold text-brand-dark">취소·미결제 건 포함</p>
                  <p className="text-2xs font-medium text-brand-muted mt-1">
                    {includeCancelled ? '포함 — 전체 예약 건을 출석부에 넣습니다.' : '제외 — 예약완료 + 결제완료 건만 넣습니다.'}
                  </p>
                </button>

                <button
                  type="button"
                  aria-pressed={showPersonalData}
                  onClick={() => setShowPersonalData((prev) => !prev)}
                  className={cn(SUB_PANEL, 'flex-1 min-h-11 text-left active:scale-[0.99] transition-all')}
                >
                  <p className="text-xs font-bold text-brand-dark flex items-center">
                    {showPersonalData ? <Eye className="w-4 h-4 mr-1.5" /> : <EyeOff className="w-4 h-4 mr-1.5" />}
                    화면에 이름·연락처 표시
                  </p>
                  <p className="text-2xs font-medium text-brand-muted mt-1">
                    {showPersonalData ? '표시 중 — 확인이 끝나면 다시 가려 주세요.' : '가림 — 내려받는 파일에는 원본이 그대로 들어갑니다.'}
                  </p>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 mt-4">
              <button
                type="button"
                onClick={handleDownloadAll}
                disabled={isProcessing}
                className={cn(ACTION_BUTTON, 'flex-1 bg-brand-dark hover:bg-brand-black text-white shadow-md')}
              >
                <FileArchive className="w-4 h-4" />
                <span>
                  전체 ZIP으로 내려받기 (<span className="tnum">{groups.length}</span>개 회차)
                </span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                disabled={isProcessing}
                className={cn(ACTION_BUTTON, 'bg-white/80 border border-white hover:bg-white text-brand-dark px-4')}
              >
                <Trash2 className="w-4 h-4" />
                <span>불러온 정보 지우기</span>
              </button>
            </div>
          </div>

          {/* 회차별 결과 */}
          {cards.map(({ group, message }) => (
            <div key={group.id} className={CARD}>
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-extrabold text-brand-dark tracking-tight">{group.programName}</h3>
                  <p className="text-xs font-medium text-brand-muted mt-1">
                    {group.useDate} {group.timeRange && `· ${group.timeRange}`}
                  </p>
                </div>
                <div className="text-xs font-bold text-brand-blue bg-white/60 border border-white rounded-xl px-3 py-2 shrink-0">
                  <span className="tnum">{group.entries.length}</span>건 · <span className="tnum">{group.totalHeadcount}</span>명
                  {group.excludedEntries.length > 0 && (
                    <span className="text-brand-muted font-medium">
                      {' '}
                      (제외 <span className="tnum">{group.excludedEntries.length}</span>건)
                    </span>
                  )}
                </div>
              </div>

              {group.entries.length === 0 ? (
                <p className="py-6 text-center text-xs font-medium text-brand-muted">확정된 예약이 없습니다.</p>
              ) : (
                <>
                  {/* 태블릿·데스크톱: 표. 최소 폭을 줘야 좁은 화면에서 열이 뭉개지지 않고 가로 스크롤이 걸린다 */}
                  <div className="hidden sm:block overflow-x-auto -mx-2 px-2">
                    <table className={cn('w-full text-xs', TABLE_MIN_WIDTH)}>
                      <thead>
                        <tr className="text-brand-muted font-bold border-b border-white/80">
                          <th scope="col" className="text-left py-2 pr-2 font-bold">#</th>
                          <th scope="col" className="text-left py-2 pr-2 font-bold">신청자</th>
                          <th scope="col" className="text-left py-2 pr-2 font-bold">연락처</th>
                          <th scope="col" className="text-left py-2 pr-2 font-bold">인원</th>
                          <th scope="col" className="text-left py-2 pr-2 font-bold">학생</th>
                          <th scope="col" className="text-left py-2 pr-2 font-bold">학년</th>
                          <th scope="col" className="text-left py-2 font-bold">비고</th>
                        </tr>
                      </thead>
                      <tbody className="text-brand-dark font-medium">
                        {group.entries.map((entry, index) => (
                          <tr key={`${group.id}-${index}`} className="border-b border-white/50 last:border-0">
                            <td className="py-2 pr-2 text-brand-muted tnum">{index + 1}</td>
                            <td className="py-2 pr-2 whitespace-nowrap">
                              <span className="text-selectable">
                                {showPersonalData ? entry.applicantName : maskName(entry.applicantName)}
                              </span>
                              {!entry.confirmed && <span className="ml-1 text-3xs text-rose-700 font-bold">{entry.status}</span>}
                            </td>
                            <td className="py-2 pr-2 whitespace-nowrap tnum text-selectable">
                              {showPersonalData ? entry.phone : maskPhone(entry.phone)}
                            </td>
                            <td className="py-2 pr-2 tnum">{entry.headcount}</td>
                            <td className="py-2 pr-2 text-selectable">
                              {showPersonalData ? entry.studentNames : maskNameList(entry.studentNames)}
                            </td>
                            <td className="py-2 pr-2 text-selectable">{entry.studentGrades}</td>
                            <td className="py-2 text-brand-muted">{buildCompositionNote(entry)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 좁은 화면: 같은 내용을 카드로. 가리기 규칙은 표와 동일하다 */}
                  <ul className="sm:hidden space-y-2">
                    {group.entries.map((entry, index) => (
                      <li key={`${group.id}-card-${index}`} className={cn(SUB_PANEL, 'space-y-1')}>
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-sm font-bold text-brand-dark">
                            <span className="tnum text-brand-muted mr-1.5 font-medium">{index + 1}</span>
                            <span className="text-selectable">
                              {showPersonalData ? entry.applicantName : maskName(entry.applicantName)}
                            </span>
                            {!entry.confirmed && <span className="ml-1 text-3xs text-rose-700 font-bold">{entry.status}</span>}
                          </p>
                          <p className="text-xs font-bold text-brand-blue shrink-0">
                            <span className="tnum">{entry.headcount}</span>명
                          </p>
                        </div>
                        <p className="text-2xs font-medium text-brand-muted">
                          연락처{' '}
                          <span className="text-brand-dark font-bold tnum text-selectable">
                            {showPersonalData ? entry.phone : maskPhone(entry.phone)}
                          </span>
                        </p>
                        {(entry.studentNames || entry.studentGrades) && (
                          <p className="text-2xs font-medium text-brand-muted">
                            학생{' '}
                            <span className="text-brand-dark text-selectable">
                              {showPersonalData ? entry.studentNames : maskNameList(entry.studentNames)}
                            </span>
                            {entry.studentGrades && <span className="text-brand-dark text-selectable"> · {entry.studentGrades}</span>}
                          </p>
                        )}
                        {buildCompositionNote(entry) && (
                          <p className="text-2xs font-medium text-brand-muted">{buildCompositionNote(entry)}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {/* 문자 내용: 시간·장소·문구는 양식대로 고정이고 날짜만 이용일로 바뀐다 */}
              {message.status === 'ok' ? (
                <details className={cn(SUB_PANEL, 'group/message mt-4 p-0')}>
                  <summary className="flex items-center gap-1.5 min-h-11 px-4 py-2 cursor-pointer list-none rounded-2xl text-xs font-bold text-brand-dark [&::-webkit-details-marker]:hidden">
                    <FileText className="w-4 h-4 text-indigo-700 shrink-0" />
                    <span className="shrink-0">문자 내용 미리보기</span>
                    <span className="text-2xs font-medium text-brand-muted truncate">
                      {message.template.time} · {message.template.place}
                    </span>
                    <ChevronDown className="w-4 h-4 ml-auto text-brand-muted shrink-0 transition-transform group-open/message:rotate-180" />
                  </summary>
                  <p className="px-4 pb-4 whitespace-pre-wrap break-keep text-xs font-medium text-brand-dark leading-relaxed text-selectable">
                    {message.text}
                  </p>
                </details>
              ) : (
                <p className="mt-4 text-2xs font-medium text-brand-muted leading-relaxed">
                  {message.status === 'no-template'
                    ? '문자 내용 양식이 없는 프로그램이라 문자내용 파일은 만들지 않습니다.'
                    : '이용일을 읽지 못해 문자 내용을 만들 수 없습니다.'}
                </p>
              )}
              {message.status === 'ok' && message.timeMismatch && (
                <p className="mt-2 flex items-start gap-1.5 text-2xs font-bold text-amber-700 leading-relaxed">
                  <TriangleAlert className="w-4 h-4 shrink-0" />
                  <span>
                    예약 시간({group.timeRange})과 문자에 들어가는 시간({message.template.time})이 다릅니다. 보내기 전에 확인해
                    주세요.
                  </span>
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-3 mt-5">
                <button
                  type="button"
                  onClick={() => handleDownloadAttendance(group)}
                  disabled={isProcessing}
                  className={cn(ACTION_BUTTON, 'flex-1 bg-emerald-700 hover:bg-emerald-800 border border-emerald-800/40 text-white shadow-md')}
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>출석부 XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSms(group)}
                  disabled={isProcessing}
                  className={cn(ACTION_BUTTON, 'flex-1 bg-brand-blue hover:bg-brand-dark border border-brand-dark/30 text-white shadow-md')}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>
                    문자발송 CSV (<span className="tnum">{buildSmsList(group.entries).length}</span>건)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadMessage(group)}
                  disabled={isProcessing || message.status !== 'ok'}
                  className={cn(ACTION_BUTTON, 'flex-1 bg-indigo-700 hover:bg-indigo-800 border border-indigo-800/40 text-white shadow-md')}
                >
                  <FileText className="w-4 h-4" />
                  <span>문자내용 TXT</span>
                </button>
                {isResearcherCardProgram(group) && (
                  <button
                    type="button"
                    onClick={() => setCardGroupId(group.id)}
                    disabled={isProcessing}
                    className={cn(ACTION_BUTTON, 'flex-1 bg-sky-700 hover:bg-sky-800 border border-sky-800/40 text-white shadow-md')}
                  >
                    <IdCard className="w-4 h-4" />
                    <span>
                      연구원증 PDF (<span className="tnum">{collectStudentNames(group.entries).names.length}</span>명)
                    </span>
                  </button>
                )}
              </div>

              <p className="text-2xs font-medium text-brand-muted mt-3 leading-relaxed">
                파일명: {attendanceFileName(group, labelFor(group), needsTime(group))} · {smsFileName(group, needsTime(group))}
                {message.status === 'ok' && ` · ${smsMessageFileName(group, needsTime(group))}`}
              </p>
            </div>
          ))}
        </>
      )}

      {groups.length === 0 && (
        <div className="bg-white/40 backdrop-blur-2xl rounded-[2rem] border border-white/60 shadow-[0_8px_32px_rgba(0,0,0,0.04)] py-16 text-center">
          <ClipboardList className="w-8 h-8 mx-auto mb-3 text-brand-muted/70" />
          <p className="text-sm font-bold text-brand-dark">아직 불러온 예약이 없습니다</p>
          <p className="text-xs font-medium text-brand-muted mt-1">예약현황조회 파일을 올리면 이곳에 회차별 명단이 표시됩니다.</p>
        </div>
      )}

      {totalEntries > 0 && <div className="pb-10" />}

      {(cardGroup || isManualCardOpen) && (
        <ResearcherCardDialog
          group={cardGroup}
          busy={isProcessing}
          onClose={closeCardDialog}
          onSubmit={(input) => handleDownloadCards(cardGroup, input)}
        />
      )}
    </div>
  );
}
