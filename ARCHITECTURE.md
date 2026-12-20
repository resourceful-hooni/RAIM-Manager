# RAIM 방문자 관리 시스템 - 기술 아키텍처 및 파이프라인 명세서

## 1. 시스템 개요 (System Overview)
RAIM 방문자 관리 시스템은 모바일 및 데스크톱 환경을 완벽하게 지원하는 오프라인 퍼스트(Offline-First) 프로그레시브 웹 앱(PWA)입니다. 실시간 방문객 카운팅, 데이터 시각화, Gemini AI 기반 지능형 인사이트 분석, 엑셀/PDF 정형화된 리포트 출력 기능을 모두 통합한 풀스택(Full-Stack) 애플리케이션입니다.

---

## 2. 전체 시스템 아키텍처 (System Architecture Layer)

### 2.1 프론트엔드 (Client-Side Layer)
* **Core Framework**: React 18 + Vite + TypeScript (SPA 기반)
* **Styling & UI**: Tailwind CSS (반응형 유틸리티 클래스 적용), Framer Motion (부드러운 인터랙션 애니메이션), Lucide React (확장형 아이콘 라이브러리)
* **Data Visualization**: Recharts (대시보드의 도넛 파이 차트, 바 차트, 라인 차트 동적 렌더링)
* **PWA & Offline Capability**: Vite PWA Plugin, Workbox 기술을 활용해 네트워크 연결이 끊긴 상태에서도 캐시된 에셋으로 작동을 보장

### 2.2 백엔드 (Server-Side Layer)
* **Runtime & Framework**: Node.js + Express
* **Role**: 
  * 로컬 개발 서버(`npm run dev`)와 엑셀 양식 다운로드(`/api/download-template`)만 담당합니다. 운영 사이트는 GitHub Pages 정적 배포라 이 서버가 올라가지 않습니다.
  * 예전의 Gemini 프록시(`/api/analyze`)는 없앴습니다. Gemini는 브라우저에서 Firebase AI Logic으로 부르고, API 키 대신 App Check로 보호합니다(3.2 참고).

### 2.3 데이터베이스 및 인증 (Data & Auth Layer)
* **Database (Firebase Firestore)**: 
  * `initializeFirestore`와 `persistentLocalCache` 전략을 사용하여, 기기가 오프라인 상태일 때는 IndexedDB에 로컬로 데이터를 쌓고, 온라인 상태로 전환 시 Firestore 백엔드와 백그라운드에서 데이터를 병합(Sync)합니다.
  * 실시간 리스너 설정을 통해 카운터에서 입력한 데이터가 대시보드를 띄워둔 모든 모니터에 즉각 반영됩니다.
* **Authentication (Firebase Auth)**: 구글 계정 로그인 뒤 직원 공용 보안 PIN을 한 번 더 확인합니다. PIN은 `settings/app`에 PBKDF2-SHA256 해시로만 저장되며, 지정된 최고 관리자 계정(코드에는 이메일의 SHA-256 값만 있음)이 PIN을 처음 정하거나 초기화합니다.

---

## 3. 핵심 데이터 파이프라인 (Core Data Pipelines)

### 3.1 실시간 카운팅 파이프라인 (Real-time Counting Flow)
1. **Input**: 관리자가 카운터 화면에서 방문객 유형(자율/예약), 성별, 연령별 증감 버튼을 클릭합니다.
2. **Local State & UI**: 로컬 상태가 즉시 업데이트되어 UI에 반영됩니다(Optimistic Update 로직 적용 및 햅틱 진동 피드백).
3. **Persistence**: Firestore 서버에 데이터를 기록합니다. 네트워크 단절 시 브라우저 내부 캐시(IndexedDB)에 임시 보관됩니다.
4. **Broadcast**: 데이터 변경 사항이 실시간 리스너를 통해 연결된 모든 클라이언트 기기로 전파됩니다.

### 3.2 데이터 분석 인사이트 파이프라인 (Insight Flow)
1. **사실 계산** (`src/lib/visitorInsights.ts`): 고른 체험관의 기록을 기준일(보고 있는 기간의 마지막 날, 최대 어제)까지 모아 날짜별 합계를 낸 뒤 요일별 흐름·공휴일 개관·자율 관람 시간대·예약 회차(노쇼·취소율)·최근 28일 추이·체험관 비교·관람객 구성을 계산합니다. 월요일은 정기 휴관이라 요일 비교에서 빼고, 공휴일(`src/lib/koreanHolidays.ts`)과 월요일에 문을 연 날은 따로 묶습니다. 운영일 4일 미만은 순위를 매기지 않습니다.
2. **자동 분석 문장**: 계산한 숫자만으로 주제별 문장을 만들어 바로 보여 줍니다(Gemini 연결이 없어도 동작).
3. **Gemini 다듬기** (`src/lib/aiInsights.ts`): 연결 설정을 마친 운영 사이트에서만 Firebase AI Logic(Gemini Developer API)으로 계산한 사실(JSON)을 보내 구조화된 JSON으로 주제별 문장을 받습니다. API 키는 쓰지 않고 App Check(reCAPTCHA Enterprise) 제한 사용 토큰으로 보호합니다. 모델 이름은 Remote Config `ai_insight_model`로 바꿀 수 있습니다.
   * 숫자의 단위·뜻은 지시문의 데이터 설명(`DATA_GUIDE`)으로 함께 보냅니다. `InsightFacts`를 바꾸면 이 설명도 고칩니다(지시문이 바뀌면 기기에 저장해 둔 Gemini 문장도 새로 받습니다).
   * 생각(thinking) 수준은 LOW로 둡니다. 모델 기본값(medium)으로는 응답에 50초 넘게 걸렸습니다. 바꾼 모델이 LOW를 받지 않으면(400) 생각 설정 없이 한 번 더 부릅니다.
   * temperature는 Gemini 3.5 Flash 이후·Gemini 4 모델에서 지원이 끝나 넣지 않습니다. 생각 토큰도 `maxOutputTokens`(4096)에 들어갑니다.
4. **검사**: Gemini 문장의 숫자가 사실에 없거나, 월요일을 붐비는 요일로 말하거나, 제목·목록 같은 마크다운을 쓰면 그 주제는 버리고 자동 분석 문장을 씁니다.
5. **저장**: 같은 사실이면 이 기기(localStorage, 집계 숫자뿐)에 저장한 결과를 다시 쓰고, 실패하면 30분 동안 다시 부르지 않습니다. 기준일이 어제까지라 실시간 집계로는 다시 부르지 않습니다.
6. **외부 스크립트 격리**: reCAPTCHA 스크립트가 들어온 창에서 출석부(예약자 정보) 화면으로 가면 페이지를 새로 불러 그 스크립트를 내립니다(`Layout.tsx`).

#### Gemini 연결 설정 (최초 1회, Firebase 콘솔)
1. Google Cloud 콘솔 > 보안 > reCAPTCHA(Fraud Defense)에서 **웹·점수 기반** 키를 만들고 도메인에 `raim.kimjihoon.me`만 넣습니다(체크박스 문제 사용 안 함, localhost 넣지 않음).
2. Firebase 콘솔 > 보안 > App Check > 앱 탭에서 웹 앱을 위 키(reCAPTCHA Enterprise)로 등록합니다.
3. Firebase 콘솔 > AI 서비스 > AI Logic > 시작하기에서 **Gemini Developer API**를 고릅니다(Spark 요금제 가능).
4. App Check > API 탭에서 Firebase AI Logic이 **적용됨(Enforced)**인지 확인하고, 재사용 방지(Replay protection)도 켭니다.
5. 웹 API 키에 API 제한을 걸었다면 허용 목록에 Firebase AI Logic API와 Remote Config API를 넣습니다(Gemini Developer API는 넣지 않습니다).
6. 1번 키의 **사이트 키**를 `src/lib/aiInsights.ts`의 `appCheckSiteKey`에 넣고 배포합니다. (공개되는 값이라 코드에 넣어도 됩니다)
7. (선택) Remote Config에 `ai_insight_model` 매개변수를 만들어 모델을 바꿀 수 있습니다. 기본값은 코드의 `defaultModel`입니다.

### 3.3 엑셀(XLSX) 리포트 파이프라인 (Report Generation Flow)
1. **Trigger**: 관리자가 대시보드에서 '엑셀 내보내기'를 클릭합니다.
2. **Template Fetching**: **[핵심 규칙 준수]** 새로운 엑셀을 밑바닥부터 생성하지 않고, 서버에 위치한 `public/sheets/양식.xlsx` 정적 파일을 `fetch`하여 ArrayBuffer 형태로 가져옵니다.
3. **Buffer Parsing**: `exceljs` 모듈의 `workbook.xlsx.load()` 기능을 활용해 원본 템플릿의 서식, 병합된 셀, 스타일을 100% 유지하며 메모리 상에 적재합니다.
4. **Data Mapping**: 평일/주말 등 분석 조건에 따라 적절한 템플릿 시트를 선택하고, 카운터에서 입력받은 방문자 데이터(예약, 자율, 취소, 노쇼 등)를 UI 상의 위치와 동일하게 지정된 셀(Cell) 좌표에 맵핑합니다.
5. **Download Trigger**: 완성된 워크북 객체를 브라우저 Blob 데이터로 변환 후 사용자 PC에 다운로드를 실행합니다.

---

## 4. 인프라 배포 파이프라인 (Build & Deploy Pipeline)
1. **Frontend Build**: `vite build`를 실행하여 React 코드와 에셋을 최적화된 정적 파일 묶음(`dist/` 폴더)으로 컴파일합니다.
2. **Backend Bundle**: `esbuild`를 사용하여 `server.ts`와 Express 로직을 단일 의존성 파일인 `dist/server.cjs`로 압축 번들링합니다.
3. **Containerization**: 완성된 `dist/` 빌드 폴더를 기반으로 Google Cloud Run 컨테이너에 탑재(Deploy)되어 트래픽 변동에 따라 자동으로 스케일링(Scale-to-Zero 지원) 되며 전 세계로 서빙됩니다.
