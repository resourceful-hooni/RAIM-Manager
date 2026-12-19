import fontDataUrl from '@/fonts/RAIMCardSans-Bold.ttf?inline';
import backgroundDataUrl from '@/assets/researcher-card/front.jpg?inline';
import type { ResearcherCardAssets } from './researcherCardPdf';

/**
 * 연구원증 PDF에 쓰는 글꼴과 카드 그림을 번들에 base64로 넣어 둔다.
 *
 * 출석부 양식과 같은 이유로 fetch하지 않는다 (서비스 워커가 이진 파일을 망가뜨린 적이 있고,
 * 네트워크가 끊긴 현장에서도 뽑을 수 있어야 한다). 글꼴이 2MB라 버튼을 누를 때만 불러온다.
 *
 * - 글꼴: src/fonts/RAIMCardSans-Bold.ttf (Pretendard Bold 서브셋, 라이선스는 RAIMCardSans-LICENSE.txt)
 * - 그림: src/assets/researcher-card/front.jpg (같은 폴더의 디자인 PDF 앞면을 300dpi로 뽑은 것)
 */
export const RESEARCHER_CARD_ASSETS: ResearcherCardAssets = {
  fontBase64: fontDataUrl.slice(fontDataUrl.indexOf(',') + 1),
  backgroundDataUrl,
};
