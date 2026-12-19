import { useState, useMemo, useEffect } from 'react';
import { format, subDays, subMonths, subYears } from 'date-fns';
import { useStore } from '@/store/useStore';
import { cn } from '@/lib/utils';
import { motion } from 'motion/react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { Users, Calendar, TrendingUp, AlertCircle, Download, CheckSquare, Square, BarChart2, FileText, Sparkles, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { saveAs } from 'file-saver';
import { exportToXLSX } from '@/lib/exportUtils';
import { useVisitorInsights } from '@/lib/useVisitorInsights';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#f43f5e'];
const PIE_COLORS = ['#3b82f6', '#f43f5e'];

/* --color-brand-muted(#3D7099)와 같은 값. Recharts는 SVG 속성으로 색을 받기 때문에
   PNG/PDF 내보내기에서도 안전하도록 CSS 변수 대신 리터럴로 둔다. */
const AXIS_COLOR = '#3D7099';

/**
 * 차트 툴팁 공통 설정.
 * 배경이 반투명(0.9)이라 뒤에 있는 범례 글자가 비쳐 겹쳐 보이는 문제가 있어 불투명으로 바꿨다.
 * 상세(연령+성별) 모드는 항목이 8개라 툴팁이 차트 박스를 넘어가므로,
 * 범례 위로 올라오도록 z를 올리고 위쪽으로 넘칠 수 있게 허용한다.
 */
const TOOLTIP_PROPS = {
  allowEscapeViewBox: { x: false, y: true },
  wrapperStyle: { zIndex: 50, outline: 'none' },
  contentStyle: {
    backgroundColor: '#FFFFFF',
    border: '1px solid rgba(61,112,153,0.25)',
    borderRadius: '12px',
    color: '#000000',
    boxShadow: '0 12px 32px 0 rgba(0, 68, 139, 0.18)',
    padding: '8px 10px',
    fontSize: '12px',
    lineHeight: 1.45,
  },
  itemStyle: { color: '#00448B', fontWeight: 'bold', padding: '1px 0' },
  labelStyle: { fontWeight: 900, marginBottom: '4px', color: '#00448B' },
} as const;

/* 활성 세그먼트 공통 표현. HistoryPage의 프로그램 필터와 동일하게 맞춘다. */
const SEGMENT_ACTIVE = "bg-white/80 text-brand-blue border-white shadow-sm";
const SEGMENT_INACTIVE = "bg-transparent text-brand-muted border-transparent hover:text-brand-dark hover:bg-white/50";

export default function DashboardPage() {
  const activeProgram = useStore(state => state.activeProgram);
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [programFilter, setProgramFilter] = useState<'all' | '무인자동차' | '스낵헌터' | '메디봇'>(activeProgram);
  const [chartFilterType, setChartFilterType] = useState<'all' | 'autonomous' | 'reserved'>('all');
  const [chartDisplayMode, setChartDisplayMode] = useState<'total' | 'age' | 'gender' | 'detailed'>('detailed');
  const [breakdownFilterType, setBreakdownFilterType] = useState<'all' | 'autonomous' | 'reserved'>('all');
  const [summaryFilterType, setSummaryFilterType] = useState<'all' | 'autonomous' | 'reserved'>('all');

  // (Skipping download methods intact)
  const handleDownloadChart = async (chartId: string, filename: string) => {
    const chartElement = document.getElementById(chartId);
    if (chartElement) {
      try {
        // 첫 화면 로딩에 포함되지 않도록 클릭 시점에 불러온다
        const { toPng } = await import('html-to-image');

        // Temporarily set fixed dimensions to prevent ResponsiveContainer from collapsing
        const originalWidth = chartElement.style.width;
        const originalHeight = chartElement.style.height;
        chartElement.style.width = `${chartElement.offsetWidth}px`;
        chartElement.style.height = `${chartElement.offsetHeight}px`;

        const dataUrl = await toPng(chartElement, { 
          backgroundColor: '#ffffff', 
          pixelRatio: 2
        });
        
        // Restore original dimensions
        chartElement.style.width = originalWidth;
        chartElement.style.height = originalHeight;

        const res = await fetch(dataUrl);
        const blob = await res.blob();
        saveAs(blob, `${filename}.png`);
      } catch (error: any) {
        console.error("Error generating chart image:", error);
        toast.error(`차트 이미지 저장 중 오류가 발생했습니다: ${error.message || error}`);
      }
    }
  };

  const handleDownloadPDF = async () => {
    const dashboardElement = document.getElementById('dashboard-content');
    if (dashboardElement) {
      try {
        // 첫 화면 로딩에 포함되지 않도록 클릭 시점에 불러온다
        const [{ toPng }, { jsPDF }] = await Promise.all([
          import('html-to-image'),
          import('jspdf'),
        ]);

        // Fix dimensions for all charts to prevent collapsing
        const pieChartContainer = document.getElementById('pie-chart-container');
        const mainChartContainer = document.getElementById('comprehensive-chart');
        
        const originalPieWidth = pieChartContainer?.style.width;
        const originalPieHeight = pieChartContainer?.style.height;
        const originalMainWidth = mainChartContainer?.style.width;
        const originalMainHeight = mainChartContainer?.style.height;

        if (pieChartContainer) {
          pieChartContainer.style.width = `${pieChartContainer.offsetWidth}px`;
          pieChartContainer.style.height = `${pieChartContainer.offsetHeight}px`;
        }
        if (mainChartContainer) {
          mainChartContainer.style.width = `${mainChartContainer.offsetWidth}px`;
          mainChartContainer.style.height = `${mainChartContainer.offsetHeight}px`;
        }

        const dataUrl = await toPng(dashboardElement, {
          pixelRatio: 2,
          backgroundColor: '#f8fafc'
        });
        
        // Restore dimensions
        if (pieChartContainer) {
          pieChartContainer.style.width = originalPieWidth || '';
          pieChartContainer.style.height = originalPieHeight || '';
        }
        if (mainChartContainer) {
          mainChartContainer.style.width = originalMainWidth || '';
          mainChartContainer.style.height = originalMainHeight || '';
        }

        const imgData = dataUrl;
        const img = new Image();
        img.src = imgData;
        await new Promise((resolve) => { img.onload = resolve; });

        // Calculate size in mm (210mm width is A4 standard)
        const pdfWidth = 210;
        const pdfHeight = (img.height * pdfWidth) / img.width;
        
        // Dynamically create a PDF page that matches the entire height
        const pdf = new jsPDF('p', 'mm', [pdfWidth, Math.max(pdfHeight, 297)]);
        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save(`${date.replace(/-/g, '')}_방문객통계보고서.pdf`);
        toast.success('PDF 보고서가 성공적으로 저장되었습니다.');
      } catch (error: any) {
        console.error('Failed to generate PDF', error);
        toast.error(`PDF 생성 중 오류가 발생했습니다: ${error.message || error}`);
      }
    }
  };

  const allRecords = useStore(state => state.records);

  const getRecordProgram = (record: any) => record.program || '무인자동차';

  const filteredRecords = useMemo(() => {
    let records = allRecords;
    if (programFilter !== 'all') {
      records = records.filter(r => getRecordProgram(r) === programFilter);
    }
    
    if (viewMode === 'daily') {
      return records.filter(r => r.date === date);
    } else if (viewMode === 'weekly') {
      const start = subDays(new Date(date), 6);
      return records.filter(r => {
        const d = new Date(r.date);
        return d >= start && d <= new Date(date);
      });
    } else if (viewMode === 'monthly') {
      const month = date.substring(0, 7); // YYYY-MM
      return records.filter(r => r.date.startsWith(month));
    } else {
      const year = date.substring(0, 4); // YYYY
      return records.filter(r => r.date.startsWith(year));
    }
  }, [date, allRecords, viewMode, programFilter]);

  const prevFilteredRecords = useMemo(() => {
    let records = allRecords;
    if (programFilter !== 'all') {
      records = records.filter(r => getRecordProgram(r) === programFilter);
    }

    const now = new Date();
    const todayStr = format(now, 'yyyy-MM-dd');
    const thisMonthStr = format(now, 'yyyy-MM');
    const thisYearStr = format(now, 'yyyy');
    
    // Helper to filter by current time of day if we are looking at current period
    const filterByTimeOfDay = (r: any) => {
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      
      if (r.session.includes('시')) {
        const hour = parseInt(r.session, 10);
        if (!isNaN(hour)) return (hour * 60) <= currentMinutes;
      } else if (r.session.includes(':')) {
        const match = r.session.match(/\((\d{1,2}):(\d{2})\)/);
        if (match) {
          return (parseInt(match[1], 10) * 60 + parseInt(match[2], 10)) <= currentMinutes;
        }
      }
      
      const updatedTime = new Date(r.updatedAt);
      const updatedMinutes = updatedTime.getHours() * 60 + updatedTime.getMinutes();
      return updatedMinutes <= currentMinutes;
    };

    if (viewMode === 'daily') {
      const prevDate = format(subDays(new Date(date), 1), 'yyyy-MM-dd');
      return records.filter(r => r.date === prevDate && (date === todayStr ? filterByTimeOfDay(r) : true));
    } else if (viewMode === 'weekly') {
      const end = subDays(new Date(date), 7);
      const start = subDays(new Date(date), 13);
      const endStr = format(end, 'yyyy-MM-dd');
      return records.filter(r => {
        const d = new Date(r.date);
        const isWithinRange = d >= start && d <= end;
        if (!isWithinRange) return false;
        if (date === todayStr && r.date === endStr) {
           return filterByTimeOfDay(r);
        }
        return true;
      });
    } else if (viewMode === 'monthly') {
      const prevMonth = format(subMonths(new Date(date), 1), 'yyyy-MM');
      const isCurrentMonth = date.startsWith(thisMonthStr);
      const currentDay = now.getDate();
      
      return records.filter(r => {
        if (!r.date.startsWith(prevMonth)) return false;
        if (isCurrentMonth) {
          const rDay = parseInt(r.date.split('-')[2], 10);
          if (rDay > currentDay) return false;
          if (rDay === currentDay) return filterByTimeOfDay(r);
        }
        return true;
      });
    } else {
      const prevYear = format(subYears(new Date(date), 1), 'yyyy');
      const isCurrentYear = date.startsWith(thisYearStr);
      const currentMonth = now.getMonth() + 1;
      const currentDay = now.getDate();
      
      return records.filter(r => {
        if (!r.date.startsWith(prevYear)) return false;
        if (isCurrentYear) {
          const [y, m, d] = r.date.split('-');
          const rMonth = parseInt(m, 10);
          const rDay = parseInt(d, 10);
          
          if (rMonth > currentMonth) return false;
          if (rMonth === currentMonth) {
            if (rDay > currentDay) return false;
            if (rDay === currentDay) return filterByTimeOfDay(r);
          }
        }
        return true;
      });
    }
  }, [date, allRecords, viewMode, programFilter]);

  const calculateStats = (records: any[]) => {
    let total = 0;
    let autonomous = 0;
    let reserved = 0;
    const breakdown = {
      '성인(남)': 0, '성인(여)': 0,
      '청소년(남)': 0, '청소년(여)': 0,
      '어린이(남)': 0, '어린이(여)': 0,
      '유아(남)': 0, '유아(여)': 0,
    };

    records.forEach(r => {
      const safeCounts = {
        adult_m: r.counts.adult_m || 0, adult_f: r.counts.adult_f || 0,
        youth_m: r.counts.youth_m || 0, youth_f: r.counts.youth_f || 0,
        child_m: r.counts.child_m || 0, child_f: r.counts.child_f || 0,
        infant_m: r.counts.infant_m || 0, infant_f: r.counts.infant_f || 0,
      };
      const sum = (Object.values(safeCounts) as number[]).reduce((a, b) => a + b, 0);
      total += sum;
      if (r.type === 'autonomous') autonomous += sum;
      else reserved += sum;

      breakdown['성인(남)'] += safeCounts.adult_m;
      breakdown['성인(여)'] += safeCounts.adult_f;
      breakdown['청소년(남)'] += safeCounts.youth_m;
      breakdown['청소년(여)'] += safeCounts.youth_f;
      breakdown['어린이(남)'] += safeCounts.child_m;
      breakdown['어린이(여)'] += safeCounts.child_f;
      breakdown['유아(남)'] += safeCounts.infant_m;
      breakdown['유아(여)'] += safeCounts.infant_f;
    });

    return { total, autonomous, reserved, breakdown };
  };

  const stats = useMemo(() => calculateStats(filteredRecords.filter(r => summaryFilterType === 'all' || r.type === summaryFilterType)), [filteredRecords, summaryFilterType]);
  const prevStats = useMemo(() => calculateStats(prevFilteredRecords.filter(r => summaryFilterType === 'all' || r.type === summaryFilterType)), [prevFilteredRecords, summaryFilterType]);

  const breakdownStats = useMemo(() => {
    const records = filteredRecords.filter(r => {
      if (breakdownFilterType === 'all') return true;
      return r.type === breakdownFilterType;
    });
    return calculateStats(records).breakdown;
  }, [filteredRecords, breakdownFilterType]);

  const getPercentageChange = (current: number, previous: number) => {
    if (previous === 0) return current > 0 ? '+100%' : '0%';
    const change = ((current - previous) / previous) * 100;
    return `${change > 0 ? '+' : ''}${change.toFixed(1)}%`;
  };

  const chartData = useMemo(() => {
    const chartFilteredRecords = filteredRecords.filter(r => {
      if (chartFilterType === 'all') return true;
      return r.type === chartFilterType;
    });

    if (viewMode === 'daily') {
      const hourlyMap: Record<string, any> = {};
      // Initialize common hours
      for (let i = 10; i <= 17; i++) {
        hourlyMap[`${i}시`] = { 
          name: `${i}시`, 
          '총합계': 0,
          '성인': 0, '청소년': 0, '어린이': 0, '유아': 0,
          '남성': 0, '여성': 0,
          '성인(남)': 0, '성인(여)': 0,
          '청소년(남)': 0, '청소년(여)': 0,
          '어린이(남)': 0, '어린이(여)': 0,
          '유아(남)': 0, '유아(여)': 0,
        };
      }
      
      chartFilteredRecords.forEach(r => {
        let hourStr = '';
        if (r.session.includes('시')) {
          hourStr = r.session;
        } else if (r.session.includes('(')) {
          const match = r.session.match(/\((\d{2}):/);
          if (match) hourStr = `${parseInt(match[1])}시`;
        } else if (r.session === '단체') {
          hourStr = '단체';
        }
        
        if (!hourStr) return;
        
        if (!hourlyMap[hourStr]) {
          hourlyMap[hourStr] = { 
            name: hourStr, 
            '총합계': 0,
            '성인': 0, '청소년': 0, '어린이': 0, '유아': 0,
            '남성': 0, '여성': 0,
            '성인(남)': 0, '성인(여)': 0,
            '청소년(남)': 0, '청소년(여)': 0,
            '어린이(남)': 0, '어린이(여)': 0,
            '유아(남)': 0, '유아(여)': 0,
          };
        }
        
        const safeCounts = {
          adult_m: r.counts.adult_m || 0, adult_f: r.counts.adult_f || 0,
          youth_m: r.counts.youth_m || 0, youth_f: r.counts.youth_f || 0,
          child_m: r.counts.child_m || 0, child_f: r.counts.child_f || 0,
          infant_m: r.counts.infant_m || 0, infant_f: r.counts.infant_f || 0,
        };
        const total = (Object.values(safeCounts) as number[]).reduce((a, b) => a + b, 0);
        
        hourlyMap[hourStr]['총합계'] += total;
        hourlyMap[hourStr]['성인'] += safeCounts.adult_m + safeCounts.adult_f;
        hourlyMap[hourStr]['청소년'] += safeCounts.youth_m + safeCounts.youth_f;
        hourlyMap[hourStr]['어린이'] += safeCounts.child_m + safeCounts.child_f;
        hourlyMap[hourStr]['유아'] += safeCounts.infant_m + safeCounts.infant_f;

        hourlyMap[hourStr]['남성'] += safeCounts.adult_m + safeCounts.youth_m + safeCounts.child_m + safeCounts.infant_m;
        hourlyMap[hourStr]['여성'] += safeCounts.adult_f + safeCounts.youth_f + safeCounts.child_f + safeCounts.infant_f;
        
        hourlyMap[hourStr]['성인(남)'] += safeCounts.adult_m;
        hourlyMap[hourStr]['성인(여)'] += safeCounts.adult_f;
        hourlyMap[hourStr]['청소년(남)'] += safeCounts.youth_m;
        hourlyMap[hourStr]['청소년(여)'] += safeCounts.youth_f;
        hourlyMap[hourStr]['어린이(남)'] += safeCounts.child_m;
        hourlyMap[hourStr]['어린이(여)'] += safeCounts.child_f;
        hourlyMap[hourStr]['유아(남)'] += safeCounts.infant_m;
        hourlyMap[hourStr]['유아(여)'] += safeCounts.infant_f;
      });
      return Object.values(hourlyMap).map(item => {
        const cleanedItem: any = { name: item.name };
        Object.keys(item).forEach(key => {
          if (key !== 'name' && item[key] > 0) {
            cleanedItem[key] = item[key];
          }
        });
        return cleanedItem;
      }).sort((a, b) => {
        if (a.name === '단체') return 1;
        if (b.name === '단체') return -1;
        return parseInt(a.name) - parseInt(b.name);
      });
    }

    // Weekly/Monthly: 날짜별, Yearly: 월별 합계로 Line Chart를 그린다.
    // 키는 'yyyy-MM-dd' 또는 'yyyy-MM'이라 문자열 정렬이 곧 시간 순서다.
    const dailyMap: Record<string, any> = {};
    chartFilteredRecords.forEach(r => {
      const day = viewMode === 'yearly' ? r.date.substring(0, 7) : r.date;
      if (!dailyMap[day]) {
        dailyMap[day] = {
          name: viewMode === 'yearly' ? `${Number(day.substring(5, 7))}월` : format(new Date(day), 'MM/dd'),
          '총합계': 0,
          '성인': 0, '청소년': 0, '어린이': 0, '유아': 0,
          '남성': 0, '여성': 0,
          '성인(남)': 0, '성인(여)': 0,
          '청소년(남)': 0, '청소년(여)': 0,
          '어린이(남)': 0, '어린이(여)': 0,
          '유아(남)': 0, '유아(여)': 0,
        };
      }
      const safeCounts = {
        adult_m: r.counts.adult_m || 0, adult_f: r.counts.adult_f || 0,
        youth_m: r.counts.youth_m || 0, youth_f: r.counts.youth_f || 0,
        child_m: r.counts.child_m || 0, child_f: r.counts.child_f || 0,
        infant_m: r.counts.infant_m || 0, infant_f: r.counts.infant_f || 0,
      };
      const total = (Object.values(safeCounts) as number[]).reduce((a, b) => a + b, 0);
      
      dailyMap[day]['총합계'] += total;
      dailyMap[day]['성인'] += safeCounts.adult_m + safeCounts.adult_f;
      dailyMap[day]['청소년'] += safeCounts.youth_m + safeCounts.youth_f;
      dailyMap[day]['어린이'] += safeCounts.child_m + safeCounts.child_f;
      dailyMap[day]['유아'] += safeCounts.infant_m + safeCounts.infant_f;

      dailyMap[day]['남성'] += safeCounts.adult_m + safeCounts.youth_m + safeCounts.child_m + safeCounts.infant_m;
      dailyMap[day]['여성'] += safeCounts.adult_f + safeCounts.youth_f + safeCounts.child_f + safeCounts.infant_f;
      
      dailyMap[day]['성인(남)'] += safeCounts.adult_m;
      dailyMap[day]['성인(여)'] += safeCounts.adult_f;
      dailyMap[day]['청소년(남)'] += safeCounts.youth_m;
      dailyMap[day]['청소년(여)'] += safeCounts.youth_f;
      dailyMap[day]['어린이(남)'] += safeCounts.child_m;
      dailyMap[day]['어린이(여)'] += safeCounts.child_f;
      dailyMap[day]['유아(남)'] += safeCounts.infant_m;
      dailyMap[day]['유아(여)'] += safeCounts.infant_f;
    });
    return Object.keys(dailyMap).sort().map(day => {
      const item = dailyMap[day];
      const cleanedItem: any = { name: item.name };
      Object.keys(item).forEach(key => {
        if (key !== 'name' && item[key] > 0) {
          cleanedItem[key] = item[key];
        }
      });
      return cleanedItem;
    });
  }, [filteredRecords, viewMode, chartFilterType]);
  const pieData = [
    { name: '남성', value: stats.breakdown['성인(남)'] + stats.breakdown['청소년(남)'] + stats.breakdown['어린이(남)'] + stats.breakdown['유아(남)'] },
    { name: '여성', value: stats.breakdown['성인(여)'] + stats.breakdown['청소년(여)'] + stats.breakdown['어린이(여)'] + stats.breakdown['유아(여)'] },
  ];

  // 데이터 분석 인사이트: 기록에서 계산한 문장(1단계)을 보여 주고, Gemini를 쓸 수 있으면 검사를 통과한 문장으로 바꾼다(2단계)
  const isRecordsInitialized = useStore(state => state.isInitialized);
  const { insights, aiStatus, aiModel, aiEnabled } = useVisitorInsights(allRecords, isRecordsInitialized, programFilter, viewMode, date);
  const [insightIndex, setInsightIndex] = useState(0);
  useEffect(() => {
    setInsightIndex(0);
  }, [programFilter]);
  const currentInsight = insights.length ? insights[insightIndex % insights.length] : null;

  return (
    <div id="dashboard-content" className="p-3 sm:p-4 space-y-4 sm:space-y-6 max-w-7xl mx-auto w-full">
      {/* 데이터 분석 인사이트 */}
      {isRecordsInitialized && (
        <section
          aria-labelledby="insight-title"
          className="bg-gradient-to-br from-white/70 to-brand-light/10 backdrop-blur-[24px] border border-white/60 rounded-[1.5rem] p-4 shadow-[0_8px_24px_-4px_rgba(0,0,0,0.08),0_4px_12px_-2px_rgba(0,0,0,0.04),inset_0_1px_1px_rgba(255,255,255,0.9)] relative overflow-hidden"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
            <Sparkles className="w-24 h-24 text-brand-blue" />
          </div>
          <div className="flex items-start space-x-3 relative z-10">
            <div className="bg-brand-cyan/20 p-2 rounded-xl text-brand-dark shrink-0 shadow-inner">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-1 gap-2 flex-wrap sm:flex-nowrap">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <h3 id="insight-title" className="text-xs sm:text-sm font-extrabold text-brand-dark">데이터 분석 인사이트</h3>
                  {currentInsight && (
                    <span className="px-1.5 py-0.5 rounded bg-brand-blue/10 text-brand-blue text-3xs font-black">{currentInsight.title}</span>
                  )}
                </div>
                <button
                  id="rotate-ai-insight-btn"
                  type="button"
                  onClick={() => setInsightIndex(prev => prev + 1)}
                  disabled={insights.length < 2}
                  className="flex items-center justify-center space-x-1 px-2 py-0.5 text-2xs font-bold text-brand-blue bg-brand-blue/10 hover:bg-brand-blue/20 transition-all border border-brand-blue/20 active:scale-95 disabled:opacity-50 cursor-pointer rounded-md shrink-0"
                  title="다른 주제 분석 보기"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  <span>
                    다른 분석 보기{insights.length > 1 ? ` (${(insightIndex % insights.length) + 1}/${insights.length})` : ''}
                  </span>
                </button>
              </div>

              {currentInsight ? (
                <>
                  <p aria-live="polite" className="text-xs sm:text-sm text-brand-dark/90 leading-relaxed font-semibold">
                    {currentInsight.text.split('**').map((part, i) =>
                      i % 2 === 1 ? <strong key={i} className="text-brand-blue font-bold">{part}</strong> : part
                    )}
                  </p>
                  <p className="mt-1 text-3xs font-medium text-brand-muted">기준: {currentInsight.basis}</p>
                </>
              ) : (
                <p className="text-xs text-brand-muted font-semibold py-1">어제까지 쌓인 기록이 아직 적어 분석할 내용이 없습니다.</p>
              )}

              <div className="mt-2 flex flex-wrap items-center justify-end w-full text-3xs font-bold text-brand-muted gap-x-2 gap-y-0.5 pr-1">
                {aiStatus === 'loading' && (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    Gemini 분석 중…
                  </span>
                )}
                <span className="inline-flex items-center gap-0.5">
                  <Sparkles className="w-2.5 h-2.5" />
                  {currentInsight?.source === 'gemini' ? `Gemini 분석${aiModel ? ` · ${aiModel}` : ''}` : '자동 분석 (기록에서 직접 계산)'}
                </span>
              </div>
              {aiEnabled && (
                <p className="mt-1 text-right text-3xs font-medium text-brand-muted/80">
                  이 기능은 reCAPTCHA로 보호되며 Google{' '}
                  <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">개인정보처리방침</a>과{' '}
                  <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer" className="underline">서비스 약관</a>이 적용됩니다.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-col space-y-4">
        <div className="flex flex-wrap gap-2 relative">
          {['all', '무인자동차', '스낵헌터', '메디봇'].map((prog) => (
            <button
              key={prog}
              className={cn(
                "px-4 min-h-11 text-sm font-bold rounded-xl transition-all active:scale-95 border backdrop-blur-sm relative z-10",
                programFilter === prog
                  ? SEGMENT_ACTIVE
                  : "bg-white/40 text-brand-muted border-white/50 hover:text-brand-dark hover:bg-white/60"
              )}
              onClick={() => setProgramFilter(prog as any)}
            >
              {prog === 'all' ? '전체 통합 데이터' : prog}
            </button>
          ))}
        </div>

        <div className="flex bg-white/40 backdrop-blur-md rounded-xl p-1.5 border border-white/50 shadow-sm relative">
          {(['daily', 'monthly', 'yearly'] as const).map((mode) => (
            <button
              key={mode}
              className={cn(
                "flex-1 min-h-11 text-sm font-bold rounded-lg transition-all active:scale-95 border relative z-10",
                viewMode === mode
                  ? SEGMENT_ACTIVE
                  : SEGMENT_INACTIVE
              )}
              onClick={() => setViewMode(mode)}
            >
              {mode === 'daily' ? '일별' : mode === 'monthly' ? '월별' : '연간'}
            </button>
          ))}
        </div>

        <div className="flex items-center space-x-2 bg-white/60 backdrop-blur-md p-2 rounded-2xl border border-white/60 shadow-sm flex-1 min-w-[240px]">
          <Calendar className="w-5 h-5 text-brand-blue ml-2 flex-shrink-0" />
          <input
            type={viewMode === 'daily' ? 'date' : viewMode === 'monthly' ? 'month' : 'number'}
            value={viewMode === 'yearly' ? date.substring(0, 4) : viewMode === 'monthly' ? date.substring(0, 7) : date}
            onChange={(e) => {
              if (viewMode === 'yearly') setDate(`${e.target.value}-01-01`);
              else if (viewMode === 'monthly') setDate(`${e.target.value}-01`);
              else setDate(e.target.value);
            }}
            min={viewMode === 'yearly' ? "2024" : undefined}
            max={viewMode === 'yearly' ? "2030" : undefined}
            className="bg-transparent border-none px-1 min-h-11 text-brand-dark flex-1 text-sm font-bold min-w-[80px] tnum"
          />
          <button
            onClick={handleDownloadPDF}
            className="flex items-center justify-center space-x-1 px-3 min-h-11 bg-brand-dark text-white hover:bg-brand-blue rounded-xl text-sm font-bold transition-all active:scale-95 shadow-sm flex-shrink-0 whitespace-nowrap"
            title="PDF 보고서 다운로드"
          >
            <FileText className="w-4 h-4" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* lg에서 카드가 오히려 좁아지던 문제: 상세 분포 표를 xl 전까지 아래에 전폭으로 두고,
          xl부터 8/4로 나눠 뷰포트가 넓어질수록 카드도 같이 넓어지게 한다. */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left Column: Summary & Pie */}
        <div className="flex flex-col md:flex-row gap-4 xl:col-span-8">
          <div className="bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_24px_-4px_rgba(0,0,0,0.08),0_4px_12px_-2px_rgba(0,0,0,0.04),inset_0_1px_1px_rgba(255,255,255,0.9)] rounded-[2rem] p-4 sm:p-5 flex flex-col justify-between min-h-[190px] sm:min-h-[200px] w-full md:flex-[3] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5 text-brand-muted shrink-0">
                <Users className="w-4 h-4 text-brand-blue shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-brand-dark whitespace-nowrap">총 방문객</span>
              </div>
              <div className="flex p-0.5 bg-white/40 backdrop-blur-sm rounded-xl border border-white/50 gap-0.5 shadow-sm shrink-0 self-start">
                {[
                  { value: 'all', label: '전체' },
                  { value: 'autonomous', label: '자율' },
                  { value: 'reserved', label: '예약' }
                ].map(opt => (
                  <button
                    key={`summary-filter-${opt.value}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setSummaryFilterType(opt.value as 'all' | 'autonomous' | 'reserved');
                    }}
                    className={cn(
                      "px-2.5 sm:px-3 py-1.5 rounded-lg text-2xs sm:text-xs font-bold transition-all whitespace-nowrap active:scale-95 cursor-pointer relative z-30 border",
                      summaryFilterType === opt.value
                        ? SEGMENT_ACTIVE
                        : SEGMENT_INACTIVE
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            
            <div className="flex flex-col gap-1.5 mt-auto">
              <div className="flex items-baseline">
                <motion.span 
                  key={stats.total}
                  initial={{ opacity: 0.5, y: -2 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="text-4xl sm:text-5xl font-black text-brand-black tracking-tighter leading-none tnum text-selectable"
                >
                  {stats.total}
                </motion.span>
                <span className="text-base sm:text-lg text-brand-muted font-bold tracking-normal ml-1">명</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className={cn(
                  "inline-block text-2xs sm:text-xs font-bold px-2 py-1 rounded-lg border shadow-sm shrink-0 tnum",
                  stats.total >= prevStats.total ? "bg-brand-cyan/20 text-brand-dark border-brand-cyan/30" : "bg-rose-100/80 text-rose-700 border-rose-200/50"
                )}>
                  {viewMode === 'daily' ? '어제 대비' : viewMode === 'weekly' ? '지난주 대비' : viewMode === 'monthly' ? '지난달 대비' : '작년 대비'} {getPercentageChange(stats.total, prevStats.total)}
                </span>
                
                <div className="flex space-x-1.5 text-2xs sm:text-xs font-bold shrink-0">
                  <div className="flex items-center space-x-1 bg-brand-blue/10 px-2 py-1 rounded-lg border border-brand-blue/20">
                    <span className="text-brand-blue font-bold">남</span>
                    <span className="text-brand-dark font-black tnum text-selectable">{pieData[0].value}</span>
                  </div>
                  <div className="flex items-center space-x-1 bg-rose-100/50 px-2 py-1 rounded-lg border border-rose-200/50">
                    <span className="text-rose-700 font-bold">여</span>
                    <span className="text-brand-dark font-black tnum text-selectable">{pieData[1].value}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          
          <div className="bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_24px_-4px_rgba(0,0,0,0.08),0_4px_12px_-2px_rgba(0,0,0,0.04),inset_0_1px_1px_rgba(255,255,255,0.9)] rounded-[2rem] p-4 sm:p-5 flex flex-col items-center justify-between min-h-[190px] sm:min-h-[200px] w-full md:flex-[2] overflow-hidden">
            <div id="pie-chart-container" className="h-[110px] w-full flex items-center justify-center min-w-[80px] sm:min-w-[120px] -mt-2 tnum">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                  <Pie
                    data={pieData[0].value === 0 && pieData[1].value === 0 ? [{ name: '데이터 없음', value: 1 }] : pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={25}
                    outerRadius={45}
                    paddingAngle={5}
                    dataKey="value"
                    stroke="none"
                  >
                    {(pieData[0].value === 0 && pieData[1].value === 0 ? [{ name: '데이터 없음', value: 1 }] : pieData).map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={pieData[0].value === 0 && pieData[1].value === 0 ? '#e2e8f0' : PIE_COLORS[index % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip {...TOOLTIP_PROPS} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex space-x-4 text-xs font-bold">
              <div className="flex items-center space-x-1.5 bg-white/50 px-2.5 py-1 rounded-lg border border-white/60 shadow-sm shrink-0">
                <div className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-sm" />
                <span className="text-brand-dark tnum text-selectable">남 {pieData[0].value}명</span>
              </div>
              <div className="flex items-center space-x-1.5 bg-white/50 px-2.5 py-1 rounded-lg border border-white/60 shadow-sm shrink-0">
                <div className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-sm" />
                <span className="text-brand-dark tnum text-selectable">여 {pieData[1].value}명</span>
              </div>
            </div>
          </div>
        </div>
 
        {/* Right Column: Detailed Breakdown Table */}
        <div className="bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_24px_-4px_rgba(0,0,0,0.08),0_4px_12px_-2px_rgba(0,0,0,0.04),inset_0_1px_1px_rgba(255,255,255,0.9)] rounded-[2rem] p-6 h-full xl:col-span-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-3">
            <h3 className="text-sm font-extrabold text-brand-dark tracking-tight flex items-center">
              <BarChart2 className="w-4 h-4 mr-2 text-brand-blue" />
              상세 방문객 분포 (연령/성별)
            </h3>
            <div className="flex items-center gap-2">
              <div className="flex p-1 bg-white/40 backdrop-blur-sm rounded-xl border border-white/50 gap-1 shadow-sm">
                {[
                  { value: 'all', label: '전체' },
                  { value: 'autonomous', label: '자율' },
                  { value: 'reserved', label: '예약' }
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setBreakdownFilterType(opt.value as any)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap active:scale-95 border relative z-10",
                      breakdownFilterType === opt.value
                        ? SEGMENT_ACTIVE
                        : SEGMENT_INACTIVE
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => exportToXLSX(date, allRecords, viewMode === 'yearly' ? 'yearly' : viewMode === 'monthly' ? 'monthly' : 'daily')}
                className="flex items-center justify-center min-h-11 min-w-11 bg-white/60 hover:bg-white/90 text-brand-blue rounded-xl transition-all shadow-sm border border-white/80 active:scale-95"
                title="엑셀 내보내기"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {Object.entries(breakdownStats).map(([key, value]) => (
              <div key={key} className="flex justify-between items-center p-3 bg-white/40 rounded-xl border border-white/50 shadow-sm backdrop-blur-sm hover:bg-white/60 transition-colors">
                <span className="text-xs font-bold text-brand-muted">{key}</span>
                <span className="text-sm font-black text-brand-black tnum text-selectable">{value as number}명</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-[2rem] p-6 relative z-10">
        <div className="flex justify-between items-center mb-5 pl-2 gap-2">
          <h3 className="text-sm font-extrabold text-brand-dark tracking-tight break-keep">
            {viewMode === 'daily' ? '시간대별' : viewMode === 'monthly' ? '일별' : '월별'} 종합 방문객 추이
          </h3>
          <button 
            onClick={() => handleDownloadChart('comprehensive-chart', `${date.replace(/-/g, '')}_방문객추이`)}
            className="flex items-center justify-center text-brand-muted hover:text-brand-blue bg-white/50 hover:bg-white/80 min-h-11 min-w-11 rounded-xl transition-all border border-white/60 shadow-sm active:scale-95 flex-shrink-0"
            title="그래프 다운로드 (PNG)"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col mb-6">
          {/* Main Visualizer Filters */}
          <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-3 sm:gap-4 bg-white/30 backdrop-blur-md p-3 rounded-2xl border border-white/50 shadow-sm">
            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <span className="text-xs font-bold text-brand-muted w-14 shrink-0">관람 유형</span>
              <div className="flex flex-wrap flex-1 sm:flex-none p-1 bg-white/40 rounded-xl border border-white/50 gap-1 shadow-inner">
                {[
                  { value: 'all', label: '전체 관람' },
                  { value: 'autonomous', label: '자율 관람' },
                  { value: 'reserved', label: '예약 관람' }
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setChartFilterType(opt.value as any)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap active:scale-95 border",
                      chartFilterType === opt.value
                        ? SEGMENT_ACTIVE
                        : SEGMENT_INACTIVE
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            
            <div className="hidden sm:block w-px h-8 bg-white/40"></div>
            
            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <span className="text-xs font-bold text-brand-muted w-14 shrink-0 sm:w-auto">표시 기준</span>
              <div className="flex flex-wrap flex-1 sm:flex-none p-1 bg-white/40 rounded-xl border border-white/50 gap-1 shadow-inner">
                {[
                  { value: 'total', label: '총합계' },
                  { value: 'age', label: '연령별' },
                  { value: 'gender', label: '성별' },
                  { value: 'detailed', label: '상세(연령+성별)' }
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setChartDisplayMode(opt.value as any)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap active:scale-95 border",
                      chartDisplayMode === opt.value
                        ? SEGMENT_ACTIVE
                        : SEGMENT_INACTIVE
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          id="comprehensive-chart"
          className={cn('w-full tnum', chartDisplayMode === 'detailed' ? 'h-[320px] sm:h-[360px]' : 'h-[260px]')}
        >
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              {viewMode === 'daily' ? (
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: chartDisplayMode === 'detailed' ? 30 : 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.4)" vertical={false} />
                  <XAxis dataKey="name" stroke={AXIS_COLOR} fontSize={11} tickLine={false} axisLine={false} fontWeight="bold" />
                  <YAxis stroke={AXIS_COLOR} fontSize={11} tickLine={false} axisLine={false} fontWeight="bold" />
                  <Tooltip {...TOOLTIP_PROPS} cursor={{ fill: 'rgba(255,255,255,0.3)' }} />
                  <Legend 
                    verticalAlign="bottom"
                    content={(props) => {
                      const { payload } = props;
                      return (
                        <div className="flex flex-wrap justify-center items-center gap-x-3 gap-y-1.5 mt-4 text-3xs sm:text-2xs font-bold text-brand-dark px-4">
                          {payload?.map((entry: any, index: number) => (
                            <div key={`legend-bar-${index}`} className="flex items-center space-x-1">
                              <span className="w-2 h-2 rounded-full inline-block shrink-0" style={{ backgroundColor: entry.color }} />
                              <span className="text-brand-muted hover:text-brand-dark transition-colors whitespace-nowrap">{entry.value}</span>
                            </div>
                          ))}
                        </div>
                      );
                    }}
                  />
                  {chartDisplayMode === 'total' && (
                    <Bar dataKey="총합계" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  )}
                  {chartDisplayMode === 'age' && (
                    <>
                      <Bar dataKey="성인" stackId="age" fill="#3b82f6" />
                      <Bar dataKey="어린이" stackId="age" fill="#f59e0b" />
                      <Bar dataKey="유아" stackId="age" fill="#f43f5e" />
                      <Bar dataKey="청소년" stackId="age" fill="#10b981" />
                    </>
                  )}
                  {chartDisplayMode === 'gender' && (
                    <>
                      <Bar dataKey="남성" stackId="gender" fill="#3b82f6" />
                      <Bar dataKey="여성" stackId="gender" fill="#f43f5e" />
                    </>
                  )}
                  {chartDisplayMode === 'detailed' && (
                    <>
                      <Bar dataKey="성인(남)" stackId="age_gender" fill="#3b82f6" />
                      <Bar dataKey="성인(여)" stackId="age_gender" fill="#93c5fd" />
                      <Bar dataKey="어린이(남)" stackId="age_gender" fill="#f59e0b" />
                      <Bar dataKey="어린이(여)" stackId="age_gender" fill="#fcd34d" />
                      <Bar dataKey="유아(남)" stackId="age_gender" fill="#f43f5e" />
                      <Bar dataKey="유아(여)" stackId="age_gender" fill="#fda4af" />
                      <Bar dataKey="청소년(남)" stackId="age_gender" fill="#10b981" />
                      <Bar dataKey="청소년(여)" stackId="age_gender" fill="#6ee7b7" />
                    </>
                  )}
                </BarChart>
              ) : (
                <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: chartDisplayMode === 'detailed' ? 30 : 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.4)" vertical={false} />
                  <XAxis dataKey="name" stroke={AXIS_COLOR} fontSize={11} tickLine={false} axisLine={false} fontWeight="bold" />
                  <YAxis stroke={AXIS_COLOR} fontSize={11} tickLine={false} axisLine={false} fontWeight="bold" />
                  <Tooltip {...TOOLTIP_PROPS} />
                  <Legend 
                    verticalAlign="bottom"
                    content={(props) => {
                      const { payload } = props;
                      return (
                        <div className="flex flex-wrap justify-center items-center gap-x-3 gap-y-1.5 mt-4 text-3xs sm:text-2xs font-bold text-brand-dark px-4">
                          {payload?.map((entry: any, index: number) => (
                            <div key={`legend-line-${index}`} className="flex items-center space-x-1">
                              <span className="w-2 h-2 rounded-full inline-block shrink-0" style={{ backgroundColor: entry.color }} />
                              <span className="text-brand-muted hover:text-brand-dark transition-colors whitespace-nowrap">{entry.value}</span>
                            </div>
                          ))}
                        </div>
                      );
                    }}
                  />
                  {chartDisplayMode === 'total' && (
                    <Line type="monotone" dataKey="총합계" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                  )}
                  {chartDisplayMode === 'age' && (
                    <>
                      <Line type="monotone" dataKey="성인" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                      <Line type="monotone" dataKey="어린이" stroke="#f59e0b" strokeWidth={3} dot={{ r: 4 }} />
                      <Line type="monotone" dataKey="유아" stroke="#f43f5e" strokeWidth={3} dot={{ r: 4 }} />
                      <Line type="monotone" dataKey="청소년" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} />
                    </>
                  )}
                  {chartDisplayMode === 'gender' && (
                    <>
                      <Line type="monotone" dataKey="남성" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                      <Line type="monotone" dataKey="여성" stroke="#f43f5e" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                    </>
                  )}
                  {chartDisplayMode === 'detailed' && (
                    <>
                      <Line type="monotone" dataKey="성인(남)" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="성인(여)" stroke="#93c5fd" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="어린이(남)" stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="어린이(여)" stroke="#fcd34d" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="유아(남)" stroke="#f43f5e" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="유아(여)" stroke="#fda4af" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="청소년(남)" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="청소년(여)" stroke="#6ee7b7" strokeWidth={2} dot={{ r: 3 }} />
                    </>
                  )}
                </LineChart>
              )}
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-brand-muted text-sm bg-white/40 rounded-xl border border-white/60 border-dashed backdrop-blur-sm">
              <BarChart2 className="w-8 h-8 mb-2 text-brand-muted/70" />
              <span className="font-bold">데이터가 없습니다.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
