import { jsPDF } from 'jspdf';
import { RESEARCHER_CARD_LAYOUT as LAYOUT, layoutDigitsBeforeDot, parseIssueDate } from './researcherCard';

/**
 * 주니어 연구원증 PDF 생성 (학생 이름·발급일 월·일을 넣는다).
 *
 * - 디자인 포함(기본): 원본 인쇄용 PDF(주니어_연구원증_인쇄용.pdf)와 같은 형식이다.
 *   작업 크기(92 × 52mm, 재단 여분 포함) 페이지에 학생마다 앞면(이름·월·일) → 뒷면 순으로 2쪽씩 넣는다.
 * - 글자만: 미리 인쇄해 재단한 카드(90 × 50mm)에 덧찍을 이름·월·일만 학생마다 1쪽씩 넣는다.
 *
 * 글꼴·그림은 인자로 받는다 (브라우저에서는 researcherCardAssets.ts가 번들에 넣은 값을 넘기고,
 * Node에서는 파일을 읽어 넘겨 같은 결과를 검증할 수 있게 하려고).
 *
 * [개인정보 보호] 네트워크 요청·로그 출력을 하지 않고, 학생 이름은 PDF 본문에만 들어간다
 * (문서 제목 등 메타데이터에는 넣지 않는다).
 */

export interface ResearcherCardAssets {
  /** RAIMCardSans-750.ttf (base64, data: 접두사 없이) */
  fontBase64: string;
  /** 카드 앞면 그림 (디자인 PDF 1쪽, JPEG data URL) */
  frontDataUrl: string;
  /** 카드 뒷면 그림 (디자인 PDF 2쪽, JPEG data URL) */
  backDataUrl: string;
}

export interface ResearcherCardInput {
  names: string[];
  /** 발급일 "2027-03-15" (카드에 연도가 인쇄돼 있어 월·일만 찍는다) */
  issueDate: string;
  /** 카드 디자인(앞·뒷면)까지 넣을지. 끄면 미리 인쇄한 카드에 찍을 글자만 */
  withDesign: boolean;
}

/** 만들어질 쪽수 (디자인 포함이면 학생마다 앞·뒤 2쪽) */
export const researcherCardPageCount = (input: Pick<ResearcherCardInput, 'names' | 'withDesign'>): number =>
  input.names.length * (input.withDesign ? 2 : 1);

const FONT_FILE = 'RAIMCardSans-750.ttf';
const FONT_ID = 'RAIMCardSans';
const FRONT_ALIAS = 'researcher-card-front';
const BACK_ALIAS = 'researcher-card-back';

export const buildResearcherCardPdf = (input: ResearcherCardInput, assets: ResearcherCardAssets): ArrayBuffer => {
  const date = parseIssueDate(input.issueDate);
  if (!date) throw new Error('발급일을 읽을 수 없습니다.');
  if (input.names.length === 0) throw new Error('카드에 넣을 이름이 없습니다.');

  const { withDesign } = input;
  const size = withDesign ? [LAYOUT.designWidth, LAYOUT.designHeight] : [LAYOUT.cardWidth, LAYOUT.cardHeight];
  // 좌표는 디자인 PDF에서 잰 값이라, 재단된 카드 페이지(글자만)에서는 재단 여분만큼 옮긴다
  const offsetX = withDesign ? 0 : LAYOUT.trimOffsetX;
  const offsetY = withDesign ? 0 : LAYOUT.trimOffsetY;
  const x = (designX: number) => designX - offsetX;
  const y = (designY: number) => designY - offsetY;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: size, compress: true });
  doc.setProperties({ title: '주니어 연구원증' });
  doc.addFileToVFS(FONT_FILE, assets.fontBase64);
  doc.addFont(FONT_FILE, FONT_ID, 'normal', 'normal', 'Identity-H');
  doc.setFont(FONT_ID, 'normal');
  doc.setTextColor(LAYOUT.textColor[0], LAYOUT.textColor[1], LAYOUT.textColor[2]);

  // 같은 별칭을 쓰면 그림은 PDF 안에 한 번씩만 들어간다
  const drawDesign = (dataUrl: string, alias: string) =>
    doc.addImage(dataUrl, 'JPEG', 0, 0, LAYOUT.designWidth, LAYOUT.designHeight, alias, 'FAST');

  input.names.forEach((rawName, index) => {
    if (index > 0) doc.addPage(size, 'landscape');

    // 앞면
    if (withDesign) drawDesign(assets.frontDataUrl, FRONT_ALIAS);

    // 맥에서 복사한 이름은 자모가 풀린(NFD) 채로 올 수 있어 합쳐 둔다
    const name = rawName.normalize('NFC');
    doc.setFontSize(LAYOUT.name.fontSize);
    const width = doc.getTextWidth(name);
    if (width > LAYOUT.name.maxWidth) {
      doc.setFontSize(Math.max(LAYOUT.name.minFontSize, (LAYOUT.name.fontSize * LAYOUT.name.maxWidth) / width));
    }
    doc.text(name, x(LAYOUT.name.x), y(LAYOUT.name.baseline), { baseline: 'alphabetic' });

    // 월·일은 인쇄된 '2027.'과 같은 자간·커닝으로 한 글자씩 놓는다 (jsPDF는 커닝을 하지 않는다)
    doc.setFontSize(LAYOUT.date.fontSize);
    const dateY = y(LAYOUT.date.baseline);
    const digitWidth = (char: string) => doc.getTextWidth(char);
    for (const [value, dotX] of [
      [date.month, LAYOUT.date.monthDotX],
      [date.day, LAYOUT.date.dayDotX],
    ] as const) {
      layoutDigitsBeforeDot(String(value), x(dotX), LAYOUT.date.fontSize, digitWidth).forEach(({ char, x: charX }) =>
        doc.text(char, charX, dateY, { baseline: 'alphabetic' }),
      );
    }

    // 뒷면 (원본 인쇄용 PDF처럼 앞면 바로 다음 쪽)
    if (withDesign) {
      doc.addPage(size, 'landscape');
      drawDesign(assets.backDataUrl, BACK_ALIAS);
    }
  });

  return doc.output('arraybuffer');
};
