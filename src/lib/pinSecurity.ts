/**
 * 보안 비밀번호(PIN) 저장·확인과 최고 관리자 확인.
 *
 * [PIN 저장 방식]
 * - PIN 번호 자체는 어디에도 저장하지 않는다. Firestore `settings/app`에는 PBKDF2-SHA256 해시·솔트·반복 횟수만 둔다.
 *   확인할 때는 입력한 번호를 같은 솔트·반복 횟수로 다시 계산해 비교한다. 해시는 되돌릴 수 없어 관리자도 현재 번호를 볼 수 없다.
 * - 한계: 6~8자리 숫자는 경우의 수가 적어, 해시를 읽을 수 있는 사람이 모든 번호를 대입하면 풀 수 있다.
 *   해시를 아무나 읽지 못하게 막는 것은 Firestore 보안 규칙의 몫이다.
 * - 코드에 기본 PIN을 두지 않는다. PIN이 없으면 최고 관리자가 처음 로그인할 때 정한다.
 *
 * [최고 관리자]
 * - 관리자 이메일은 코드에 쓰지 않고, 소문자로 바꾼 이메일의 SHA-256 값만 둔다.
 * - 이 확인은 화면(비밀번호 정하기·초기화 버튼)을 나누는 용도이며, 서버 쪽 권한 검사를 대신하지 않는다.
 */

export interface PinRecord {
  /** PBKDF2-SHA256 결과 (base64) */
  hash: string;
  /** PIN을 정할 때마다 새로 만드는 무작위 값 (base64). 이 창에서 확인을 마친 PIN을 구분하는 표시로도 쓴다 */
  salt: string;
  /** PBKDF2 반복 횟수 */
  iterations: number;
}

/** 새 PIN을 저장할 때 쓰는 반복 횟수. 오래된 태블릿에서도 1초 안쪽으로 끝나는 값 */
export const PIN_HASH_ITERATIONS = 310_000;
const PIN_HASH_BITS = 256;
const SALT_BYTES = 16;
/** Firestore에서 읽은 값이 터무니없으면(화면이 멈출 만큼 큰 값 등) 쓰지 않는다 */
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 5_000_000;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * 최고 관리자 계정 이메일의 SHA-256 (공백 제거·소문자 변환 후 계산).
 * 관리자를 바꾸려면 `node -e "console.log(require('crypto').createHash('sha256').update('메일주소'.trim().toLowerCase()).digest('hex'))"`
 * 결과로 바꾼다. 이메일 원문은 여기 적지 않는다.
 */
const ADMIN_EMAIL_SHA256: readonly string[] = ['3bb8ed1ba311c6bd207a811cbfff95a67becf8543893c05b2fa06aaf01a315ad'];

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
};

const fromBase64 = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

const sha256Hex = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

/** 로그인한 계정이 최고 관리자인지 (화면 구분용) */
export const isAdminEmail = async (email: string | null | undefined): Promise<boolean> => {
  if (!email) return false;
  return ADMIN_EMAIL_SHA256.includes(await sha256Hex(email.trim().toLowerCase()));
};

const derivePinHash = async (pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, PIN_HASH_BITS);
  return new Uint8Array(bits);
};

/** 새 PIN의 저장용 기록을 만든다 (솔트는 매번 새로 만든다) */
export const hashPin = async (pin: string): Promise<PinRecord> => {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derivePinHash(pin, salt, PIN_HASH_ITERATIONS);
  return { hash: toBase64(hash), salt: toBase64(salt), iterations: PIN_HASH_ITERATIONS };
};

/** 입력한 PIN이 저장된 기록과 맞는지 */
export const verifyPin = async (pin: string, record: PinRecord): Promise<boolean> => {
  const actual = await derivePinHash(pin, fromBase64(record.salt), record.iterations);
  const expected = fromBase64(record.hash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < actual.length; index += 1) diff |= actual[index] ^ expected[index];
  return diff === 0;
};

/** Firestore `settings/app` 문서에서 PIN 기록을 꺼낸다. 없거나 형식이 어긋나면 null */
export const readPinRecord = (data: Record<string, unknown> | undefined): PinRecord | null => {
  if (!data) return null;
  const { pinHash, pinSalt, pinIterations } = data;
  if (typeof pinHash !== 'string' || !BASE64.test(pinHash)) return null;
  if (typeof pinSalt !== 'string' || !BASE64.test(pinSalt)) return null;
  if (typeof pinIterations !== 'number' || !Number.isInteger(pinIterations)) return null;
  if (pinIterations < MIN_ITERATIONS || pinIterations > MAX_ITERATIONS) return null;
  return { hash: pinHash, salt: pinSalt, iterations: pinIterations };
};

/**
 * 예전 버전(2.3.0 이하) 화면은 `settings/app`의 `pin`(평문)을 읽고, 그 칸이 없으면 코드에 있던 기본 번호를 썼다.
 * 그래서 새 PIN을 정할 때 이 칸을 지우지 않고, 숫자로는 입력할 수 없는 무작위 값으로 덮어쓴다.
 * 아직 새로고침하지 않은 예전 화면은 예전 번호로도, 기본 번호로도 열리지 않고 새 버전으로 업데이트해야 들어올 수 있다.
 */
export const createLegacyPinBlocker = (): string => `retired-${toBase64(crypto.getRandomValues(new Uint8Array(12)))}`;
