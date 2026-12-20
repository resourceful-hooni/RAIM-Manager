# 프로젝트 핵심 규칙 (Project Rules)

1. **엑셀 출력 양식 유지**:
   - `exportToXLSX` 함수 구현 시, 절대로 새로운 워크북을 바닥부터 생성해서는 안 됩니다.
   - 반드시 `public/sheets/양식.xlsx` 템플릿 파일을 `fetch`로 불러와서 `exceljs`의 `workbook.xlsx.load(arrayBuffer)`로 읽어들여 사용해야 합니다.
   - 주중/주말에 따라 적절한 시트를 선택하고 데이터를 채워넣는 방식을 엄격하게 유지하십시오. 출력 양식을 임의로 변경하지 마세요.

2. **데이터 매핑**:
   - '예약 수', '취소', '노쇼' 등의 데이터는 사용자가 첨부한 이미지 UI와 동일하게 UI 상에서 입력받고 엑셀에도 정확히 매핑해야 합니다.
   - 데이터 분석 인사이트는 숫자를 반드시 `src/lib/visitorInsights.ts`에서 계산합니다. 평균은 '문을 연 날' 하루 기준이고, 월요일(정기 휴관)은 요일 비교에서 빼며, 공휴일과 월요일에 문을 연 날은 따로 묶습니다. 공휴일 목록(`src/lib/koreanHolidays.ts`)은 해마다 다음 해를 추가합니다(설날·부처님오신날·추석은 한국 음력, `Intl` dangi 달력으로 확인).
   - Gemini(`src/lib/aiInsights.ts`)는 계산한 사실(JSON)을 문장으로 다듬기만 합니다. 서버 프록시나 API 키를 다시 만들지 말고 Firebase AI Logic + App Check(reCAPTCHA Enterprise)를 씁니다. Gemini 문장은 `validateAiText` 검사(사실에 없는 숫자, 월요일 정점, 마크다운)를 통과해야만 보여 주고, 아니면 자동 분석 문장을 씁니다. 화면에 Gemini라고 표시하는 것은 실제로 Gemini 문장을 보여 줄 때뿐입니다.
   - reCAPTCHA는 외부 스크립트이므로 출석부(예약자 정보) 화면에 같이 두지 않습니다(`Layout.tsx`가 새로 불러 내림). Gemini에는 방문 인원 집계만 보내고 예약자 정보는 보내지 않습니다.

3. **예약자 개인정보 취급 (출석부 변환 기능)**:
   - 예약현황조회 업로드로 들어온 **신청자 이름·휴대폰번호는 어떤 경우에도 서버에 남기지 않습니다.** Firestore 저장, `/api/*` 전송, 콘솔 출력, localStorage·IndexedDB 저장 모두 금지입니다.
   - 관련 코드(`src/lib/reservationUtils.ts`, `attendanceExport.ts`, `attendanceDownload.ts`, `smsMessage.ts`, `researcherCard.ts`, `researcherCardPdf.ts`, `src/pages/AttendancePage.tsx`, `src/components/ResearcherCardDialog.tsx`)에는 `fetch`·`@/lib/firebase`·`useStore`·`console.*`를 넣지 마십시오. 데이터는 페이지의 로컬 상태에만 두고, 오류 메시지·토스트에는 건수만 노출합니다.
   - `exportUtils.ts`의 `showDiagnosticsModal`은 파일 원본 바이트를 화면과 클립보드에 노출하므로 이 기능에서 절대 재사용하지 마십시오.
   - 출석부 양식도 1번 규칙과 같은 이유로 `src/lib/attendanceTemplateBase64.ts`에 인라인되어 있습니다. 양식을 고쳤다면 `public/sheets/출석부양식.xlsx`를 수정한 뒤 `node scripts/generate-attendance-template.mjs`로 다시 생성하십시오. (서비스 워커가 이진 xlsx를 손상시키는 문제 때문에 `fetch` 방식으로 되돌리면 안 됩니다.)
   - 문자발송 CSV는 문자발송 프로그램 규격에 맞춰 **CP949 인코딩·CRLF·헤더 없음**을 유지해야 합니다. UTF-8 BOM을 넣으면 안 됩니다.
   - 문자 내용(.txt)은 `src/lib/smsMessage.ts`의 프로그램별 양식에서 **날짜만** 이용일로 바꿔 만듭니다(예: `10월 18일(일)`). 시간·장소·안내 문구는 양식 그대로 고정이고, 받은 양식 파일과 같은 **UTF-8(BOM 없음)·LF**로 저장합니다. 프로그램이 바뀌면 `SMS_MESSAGE_TEMPLATES`를 고치십시오.
   - '전체 ZIP으로 내려받기'는 모든 회차의 출석부·문자발송 명단·문자 내용을 ZIP 하나로 묶습니다. ZIP 안의 출석부와 CSV는 회차별 버튼과 같은 함수(`buildAttendanceFile`·`buildSmsCsvFile`)로 만들어 내용이 달라지지 않게 하십시오.
   - **주니어 연구원증 PDF**(자율주행 회차 카드의 '연구원증 PDF' 버튼, 예약 파일 없이 쓰는 '주니어 연구원증 직접 만들기' 카드)에 학생 이름과 발급일 **월·일만** 넣습니다. 연도(2027)는 디자인에 인쇄돼 있습니다. 카드는 **카드 프린터용 CR80(85.6 × 54mm, 재단 여분 없음)**이고, 기본은 디자인 PDF(`src/assets/researcher-card/주니어_연구원증_CR80.pdf`)와 같은 형식으로 학생마다 앞면 → 뒷면 2쪽씩 이어 붙입니다(양면 인쇄). '카드 디자인 겹쳐 넣기'를 끄면 디자인이 미리 인쇄된 카드에 덧찍을 글자만 학생마다 1쪽씩 같은 크기·같은 좌표로 나옵니다. CR80 PDF는 원래 명함용 디자인(92 × 52mm)의 각 부분을 벡터 그대로 옮기고 크기만 바꿔 만든 것이라 색·그림·로고·글꼴은 원본과 같습니다. 이름은 12.5pt입니다. 좌표·크기·색은 `src/lib/researcherCard.ts`의 `RESEARCHER_CARD_LAYOUT`에 있고 CR80 PDF에서의 값입니다. 카드 디자인이 바뀌면 PDF를 바꾸고 좌표를 다시 재며, `front.jpg`·`back.jpg`(디자인 1·2쪽, 600dpi = 2022 × 1276px JPEG)도 새로 뽑으십시오. PDF 문서 정보(제목 등)와 파일 이름에 학생 이름을 넣지 마십시오.
   - 연구원증 글꼴 `src/fonts/RAIMCardSans-750.ttf`는 Pretendard Variable을 **굵기 750**으로 고정하고 겹친 윤곽선을 합친 서브셋(한글 음절 11,172자 + 기본 라틴)입니다. 원본 '2027.'이 굵기 750·자간 0.02em·커닝으로 그려져 있어 월·일도 `layoutDigitsBeforeDot`으로 같은 자간·커닝(`DIGIT_KERNING`)을 적용해 한 글자씩 놓습니다. 굵기를 Bold(700)로 바꾸면 '2027.'과 달라 보입니다. OFL 예약 글꼴 이름 때문에 이름을 바꿨으니 'Pretendard'로 되돌리지 마십시오. 글꼴과 배경 그림은 출석부 양식과 같은 이유로 `?inline`으로 번들에 넣고 `fetch`하지 않습니다.
   - 크롬 확장에서 파일을 받는 `src/lib/extensionBridge.ts`도 같은 규칙을 따릅니다. 확장과는 `chrome.runtime.sendMessage(확장 ID, …)` 1:1 채널로만 주고받고, **`window.postMessage`로 예약자 파일을 넘기지 마십시오**(같은 페이지에 붙은 다른 확장이 엿볼 수 있습니다). 확장으로 돌려보내는 결과에는 **파일 식별자와 회차 수만** 담습니다. 이름·연락처·파일 내용을 결과 메시지에 넣지 마십시오.
   - `public/sheets/출석부양식.xlsx`는 **엑셀이나 ExcelJS로만 편집**하십시오. openpyxl(파이썬)로 저장한 양식을 쓰면 그 양식으로 만든 출석부를 엑셀이 복구하려 듭니다. 양식을 고친 뒤에는 반드시 실제 엑셀에서 결과물을 열어 확인하십시오.

4. **크롬 확장 (`extension/`) 규칙**:
   - 확장이 공공예약 사이트에 보내는 요청은 `extension/yeyak/api.js`의 `ENDPOINTS` 두 개(회차 목록 조회, 예약현황 엑셀 출력)뿐입니다. 추첨·문자발송·예약 수정·취소 등 상태를 바꾸는 요청은 추가하지 마십시오.
   - 엑셀 출력 사유(`excel_cn`)는 사이트 선택지 문구를 그대로 보냅니다. 기본값은 `출석부 작성`입니다.
   - 사이트 명단 JSON(`selectResevUserListAjax.do`)으로 개인정보를 받지 마십시오. 다운로드 사유가 기록되는 공식 엑셀 출력 경로만 씁니다.
   - 받은 엑셀은 `chrome.storage.session`(메모리)에만 잠깐 두고, 출석부 탭에 넘기는 즉시 지웁니다. `chrome.storage.local`·`console.*`에 예약자 정보를 남기지 마십시오.
   - 파일을 넘겨받을 수 있는 곳은 `manifest.json`의 `externally_connectable`에 적힌 `https://raim.kimjihoon.me` 하나뿐입니다. 다른 주소를 추가하지 마십시오. 확장 ID는 manifest의 `key`로 고정돼 있으며 `src/lib/extensionBridge.ts`의 `RAIM_EXTENSION_IDS`에 들어 있어야 합니다.
   - 파일 저장은 blob으로 만든 ZIP 하나로만 합니다. `data:` URL 다운로드는 크롬 다운로드 기록에 내용이 남을 수 있어 쓰지 않습니다. `downloads` 권한도 넣지 마십시오.
   - 확장은 빌드 없이 순수 JS로 유지합니다. `tsconfig.json`의 `exclude`에 들어 있어 `npm run lint` 대상이 아닙니다.
   - 웹스토어용 zip은 `npm run ext:pack`으로만 만듭니다. 개발용 주소(localhost)·console·data: URL·downloads 권한이 있으면 스크립트가 멈춥니다. 웹스토어에 올리는 개인정보처리방침은 `public/extension-privacy.html`입니다.
   - 설명서에서 내려받는 압축해제 설치용 `public/downloads/raim-extension.zip`은 `npm run build`가 `ext:pack:site`로 매번 새로 만듭니다(같은 안전 점검, key 유지). 저장소에 커밋하지 말고(.gitignore), 파일 이름도 설명서 링크 때문에 바꾸지 마십시오.

5. **GitHub Push 및 배포 규칙**:
   - Agent가 코드를 Github에 직접 Push할 때 `fatal: could not read Username for 'https://github.com': No such device or address`와 같은 인증 에러가 빈번하게 발생할 수 있습니다.
   - 사용자가 Github Push를 요청하면, 반드시 환경변수에 등록된 `GITHUB_TOKEN`을 이용하여 인증을 포함한 URL로 Push를 수행해야 합니다.
   - 명령어 예시: `sh -c 'git push "https://oauth2:${GITHUB_TOKEN}@github.com/resourceful-hooni/RAIM-Manager.git" master:main --force'`

6. **개인정보·비밀값을 코드에 넣지 않기** (저장소와 배포 사이트가 모두 공개되어 있습니다):
   - 직원·관리자의 이름·이메일·연락처와 보안 비밀번호(PIN)를 코드·양식·문서·규칙 파일에 평문으로 넣지 마십시오. 설정 화면의 '개발: 김지훈' 표시와 도메인은 일부러 남겨 둔 것입니다.
   - 최고 관리자 확인은 `src/lib/pinSecurity.ts`의 `ADMIN_EMAIL_SHA256`(공백 제거·소문자 이메일의 SHA-256)만 씁니다. 화면을 나누는 용도이며 서버 권한 검사가 아닙니다.
   - PIN은 `settings/app`에 PBKDF2-SHA256 해시(`pinHash`·`pinSalt`·`pinIterations`)로만 저장합니다. 기본 PIN을 코드에 다시 넣지 마십시오. PIN이 없으면 최고 관리자가 처음 로그인할 때 정합니다.
   - 예전 평문 `pin` 칸은 지우지 말고, 새 PIN을 정할 때 숫자로 입력할 수 없는 값으로 덮어씁니다(`createLegacyPinBlocker`). 지우면 아직 새로고침하지 않은 2.3.0 이하 화면이 예전 기본 번호로 열립니다.
   - 보고서 양식(`src/lib/excelTemplateBase64.ts`)의 `B2` '작성자:' 칸은 비워 두고, 내보낼 때 설정 화면에서 입력한 이름(이 기기 localStorage)으로 채웁니다. 파일 작성자 정보는 `서울로봇인공지능과학관`으로 고정합니다. 양식을 바꿀 때 엑셀이 남기는 작성자·저장 경로(`x15ac:absPath`)가 다시 들어가지 않았는지 확인하십시오.
