import { jsPDF } from 'jspdf';
import { RESEARCHER_CARD_LAYOUT as LAYOUT, parseIssueDate } from './researcherCard';

/**
 * 주니어 연구원증 PDF 생성 (이름·월·일만 찍는 인쇄용, 학생 한 명에 한 장).
 *
 * 미리 인쇄해 재단한 카드(90 × 50mm)에 덧찍는 용도라 기본은 글자만 있는 카드 크기 빈 페이지다.
 * withDesign을 켜면 카드 디자인 그림을 깔아, 일반 종이에 시험 인쇄해 위치를 확인할 수 있다.
 *
 * 글꼴·그림은 인자로 받는다 (브라우저에서는 researcherCardAssets.ts가 번들에 넣은 값을 넘기고,
 * Node에서는 파일을 읽어 넘겨 같은 결과를 검증할 수 있게 하려고).
 *
 * [개인정보 보호] 네트워크 요청·로그 출력을 하지 않고, 학생 이름은 PDF 본문에만 들어간다
 * (문서 제목 등 메타데이터에는 넣지 않는다).
 */

export interface ResearcherCardAssets {
  /** RAIMCardSans-Bold.ttf (base64, data: 접두사 없이) */
  fontBase64: string;
  /** 카드 앞면 그림 (JPEG data URL) */
  backgroundDataUrl: string;
}

export interface ResearcherCardInput {
  names: string[];
  /** 발급일 "2027-03-15" (카드에 연도가 인쇄돼 있어 월·일만 찍는다) */
  issueDate: string;
  /** 카드 디자인을 깔지 (일반 종이 시험 인쇄용) */
  withDesign: boolean;
}

const FONT_FILE = 'RAIMCardSans-Bold.ttf';
const FONT_ID = 'RAIMCardSans';
const BACKGROUND_ALIAS = 'researcher-card-front';

export const buildResearcherCardPdf = (input: ResearcherCardInput, assets: ResearcherCardAssets): ArrayBuffer => {
  const date = parseIssueDate(input.issueDate);
  if (!date) throw new Error('발급일을 읽을 수 없습니다.');
  if (input.names.length === 0) throw new Error('카드에 넣을 이름이 없습니다.');

  const size = [LAYOUT.pageWidth, LAYOUT.pageHeight];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: size, compress: true });
  doc.setProperties({ title: '주니어 연구원증' });
  doc.addFileToVFS(FONT_FILE, assets.fontBase64);
  doc.addFont(FONT_FILE, FONT_ID, 'normal', 'normal', 'Identity-H');
  doc.setFont(FONT_ID, 'normal');
  doc.setTextColor(LAYOUT.textColor[0], LAYOUT.textColor[1], LAYOUT.textColor[2]);

  // 디자인 PDF(재단 여분 포함)에서 잰 좌표를 재단된 카드 기준으로 옮긴다
  const x = (designX: number) => designX - LAYOUT.trimOffsetX;
  const y = (designY: number) => designY - LAYOUT.trimOffsetY;

  input.names.forEach((rawName, index) => {
    if (index > 0) doc.addPage(size, 'landscape');
    if (input.withDesign) {
      // 여분까지 든 디자인 그림을 재단선에 맞춰 깔고, 페이지 밖으로 나간 여분은 잘린다.
      // 같은 별칭을 쓰면 그림은 PDF 안에 한 번만 들어간다
      doc.addImage(
        assets.backgroundDataUrl,
        'JPEG',
        x(0),
        y(0),
        LAYOUT.designWidth,
        LAYOUT.designHeight,
        BACKGROUND_ALIAS,
        'FAST',
      );
    }

    // 맥에서 복사한 이름은 자모가 풀린(NFD) 채로 올 수 있어 합쳐 둔다
    const name = rawName.normalize('NFC');
    doc.setFontSize(LAYOUT.name.fontSize);
    const width = doc.getTextWidth(name);
    if (width > LAYOUT.name.maxWidth) {
      doc.setFontSize(Math.max(LAYOUT.name.minFontSize, (LAYOUT.name.fontSize * LAYOUT.name.maxWidth) / width));
    }
    doc.text(name, x(LAYOUT.name.x), y(LAYOUT.name.baseline), { baseline: 'alphabetic' });

    doc.setFontSize(LAYOUT.date.fontSize);
    const dateY = y(LAYOUT.date.baseline);
    doc.text(String(date.month), x(LAYOUT.date.monthRight), dateY, { align: 'right', baseline: 'alphabetic' });
    doc.text(String(date.day), x(LAYOUT.date.dayRight), dateY, { align: 'right', baseline: 'alphabetic' });
  });

  return doc.output('arraybuffer');
};
