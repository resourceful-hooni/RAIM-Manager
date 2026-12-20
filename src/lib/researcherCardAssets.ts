import fontDataUrl from '@/fonts/RAIMCardSans-750.ttf?inline';
import frontDataUrl from '@/assets/researcher-card/front.jpg?inline';
import backDataUrl from '@/assets/researcher-card/back.jpg?inline';
import type { ResearcherCardAssets } from './researcherCardPdf';

/**
 * 연구원증 PDF에 쓰는 글꼴과 카드 앞·뒷면 그림을 번들에 base64로 넣어 둔다.
 *
 * 출석부 양식과 같은 이유로 fetch하지 않는다 (서비스 워커가 이진 파일을 망가뜨린 적이 있고,
 * 네트워크가 끊긴 현장에서도 뽑을 수 있어야 한다). 합쳐 약 2.8MB라 버튼을 누를 때만 불러온다.
 *
 * - 글꼴: src/fonts/RAIMCardSans-750.ttf (Pretendard 굵기 750 서브셋, 라이선스는 RAIMCardSans-LICENSE.txt)
 * - 그림: src/assets/researcher-card/front.jpg · back.jpg
 *   (같은 폴더의 CR80 디자인 PDF 1·2쪽을 600dpi(2022 × 1276px), JPEG 품질 92로 뽑은 것. 디자인이 바뀌면 다시 뽑는다:
 *    pdftoppm -jpeg -jpegopt quality=92,progressive=y -scale-to-x 2022 -scale-to-y 1276 주니어_연구원증_CR80.pdf out)
 */
export const RESEARCHER_CARD_ASSETS: ResearcherCardAssets = {
  fontBase64: fontDataUrl.slice(fontDataUrl.indexOf(',') + 1),
  frontDataUrl,
  backDataUrl,
};
