/**
 * Thông Thư day selection rules (from the book "Thông Thư", lists by lunar
 * month / day / can chi) plus a personal layer for one bát tự.
 */
import {
  CAN,
  CHI,
  TIET_KHI,
  canChi,
  dayCan,
  dayChi,
  hourCan,
  isTermStartDay,
  jdFromDate,
  jdToDate,
  lunarToSolar,
  monthCan,
  sexagenary,
  solarTermMonthChi,
  solarToLunar,
  tietKhiIndex,
  weekdayMon0,
  yearCan,
  yearChi,
  type LunarDate,
} from './lunar';

export type Element = 'Kim' | 'Thủy' | 'Mộc' | 'Hỏa' | 'Thổ';

const CAN_ELEMENT: Element[] = ['Mộc', 'Mộc', 'Hỏa', 'Hỏa', 'Thổ', 'Thổ', 'Kim', 'Kim', 'Thủy', 'Thủy'];
const CHI_ELEMENT: Element[] = ['Thủy', 'Thổ', 'Mộc', 'Mộc', 'Thổ', 'Hỏa', 'Hỏa', 'Thổ', 'Kim', 'Kim', 'Thổ', 'Thủy'];
export const CHI_ANIMAL = ['Chuột', 'Trâu', 'Hổ', 'Mèo', 'Rồng', 'Rắn', 'Ngựa', 'Dê', 'Khỉ', 'Gà', 'Chó', 'Lợn'];
export const CHI_HOURS = [
  '23h-1h', '1h-3h', '3h-5h', '5h-7h', '7h-9h', '9h-11h',
  '11h-13h', '13h-15h', '15h-17h', '17h-19h', '19h-21h', '21h-23h',
];

const NAP_AM = [
  'Hải Trung Kim', 'Lư Trung Hỏa', 'Đại Lâm Mộc', 'Lộ Bàng Thổ', 'Kiếm Phong Kim', 'Sơn Đầu Hỏa',
  'Giản Hạ Thủy', 'Thành Đầu Thổ', 'Bạch Lạp Kim', 'Dương Liễu Mộc', 'Tuyền Trung Thủy', 'Ốc Thượng Thổ',
  'Tích Lịch Hỏa', 'Tùng Bách Mộc', 'Trường Lưu Thủy', 'Sa Trung Kim', 'Sơn Hạ Hỏa', 'Bình Địa Mộc',
  'Bích Thượng Thổ', 'Kim Bạch Kim', 'Phú Đăng Hỏa', 'Thiên Hà Thủy', 'Đại Trạch Thổ', 'Thoa Xuyến Kim',
  'Tang Đố Mộc', 'Đại Khê Thủy', 'Sa Trung Thổ', 'Thiên Thượng Hỏa', 'Thạch Lựu Mộc', 'Đại Hải Thủy',
];

export function napAm(can: number, chi: number): { name: string; element: Element } {
  const name = NAP_AM[Math.floor(sexagenary(can, chi) / 2)];
  return { name, element: name.split(' ').pop() as Element };
}

const SINH: Record<Element, Element> = { Kim: 'Thủy', Thủy: 'Mộc', Mộc: 'Hỏa', Hỏa: 'Thổ', Thổ: 'Kim' };
const KHAC: Record<Element, Element> = { Kim: 'Mộc', Mộc: 'Thổ', Thổ: 'Thủy', Thủy: 'Hỏa', Hỏa: 'Kim' };

// ---------------------------------------------------------------- 12 trực

export const TRUC = [
  { name: 'Kiến', good: 1, nen: 'xuất hành, khai trương, nhậm chức, cầu tài', ky: 'động thổ, đào đất, an táng' },
  { name: 'Trừ', good: 0, nen: 'trừ bệnh, tẩy uế, dọn dẹp, bốc thuốc', ky: 'cưới hỏi, khai trương, đi xa' },
  { name: 'Mãn', good: 1, nen: 'cầu tài, cúng tế, khai trương, nhập kho', ky: 'kiện tụng, nhậm chức, chữa bệnh' },
  { name: 'Bình', good: 1, nen: 'sửa sang nhà cửa, đường sá, giao dịch thường ngày', ky: 'đào móng, khơi mương' },
  { name: 'Định', good: 1, nen: 'cưới hỏi, ký kết, nhập học, mua bán', ky: 'kiện tụng, xuất hành xa' },
  { name: 'Chấp', good: 1, nen: 'khởi công, xây dựng, tuyển người, trồng cây', ky: 'xuất hành, chuyển nhà, xuất tiền' },
  { name: 'Phá', good: -1, nen: 'phá dỡ nhà cũ, chữa bệnh', ky: 'mọi việc lớn: cưới hỏi, khai trương, ký kết' },
  { name: 'Nguy', good: -1, nen: 'cúng lễ, tu sửa nhỏ', ky: 'leo cao, đi thuyền, việc mạo hiểm' },
  { name: 'Thành', good: 1, nen: 'khai trương, cưới hỏi, nhập trạch, ký kết — hầu hết mọi việc', ky: 'kiện tụng, tranh chấp' },
  { name: 'Thu', good: 0, nen: 'thu nợ, thu hoạch, nhập kho, mua sắm', ky: 'an táng, khai trương, đi xa' },
  { name: 'Khai', good: 0, nen: 'khai trương, nhập học, cưới hỏi, động thổ', ky: 'an táng, chôn cất' },
  { name: 'Bế', good: -1, nen: 'đắp đê, lấp hố, xây tường, an táng', ky: 'khai trương, chữa mắt, xuất hành' },
] as const;

// ---------------------------------------------------------- 12 thần (hoàng/hắc đạo)

export const THAN12 = [
  { name: 'Thanh Long', good: true },
  { name: 'Minh Đường', good: true },
  { name: 'Thiên Hình', good: false },
  { name: 'Chu Tước', good: false },
  { name: 'Kim Quỹ', good: true },
  { name: 'Kim Đường', good: true },
  { name: 'Bạch Hổ', good: false },
  { name: 'Ngọc Đường', good: true },
  { name: 'Thiên Lao', good: false },
  { name: 'Huyền Vũ', good: false },
  { name: 'Tư Mệnh', good: true },
  { name: 'Câu Trận', good: false },
] as const;

// ------------------------------------------------------------ 28 tú (per the book)

export const TU28 = [
  ['Giác', 'Mộc Giao', true], ['Cang', 'Kim Long', false], ['Đê', 'Thổ Lạc', false], ['Phòng', 'Nhật Thố', true],
  ['Tâm', 'Nguyệt Hồ', false], ['Vĩ', 'Hỏa Hổ', true], ['Cơ', 'Thủy Báo', true], ['Đẩu', 'Mộc Giải', true],
  ['Ngưu', 'Kim Ngưu', false], ['Nữ', 'Thổ Bức', false], ['Hư', 'Nhật Thử', false], ['Nguy', 'Nguyệt Yến', false],
  ['Thất', 'Hỏa Trư', true], ['Bích', 'Thủy Du', true], ['Khuê', 'Mộc Lang', false], ['Lâu', 'Kim Cẩu', true],
  ['Vị', 'Thổ Trĩ', true], ['Mão', 'Nhật Kê', false], ['Tất', 'Nguyệt Ô', true], ['Chủy', 'Hỏa Hầu', false],
  ['Sâm', 'Thủy Viên', true], ['Tỉnh', 'Mộc Hãn', true], ['Quỷ', 'Kim Dương', false], ['Liễu', 'Thổ Chương', false],
  ['Tinh', 'Nhật Mã', false], ['Trương', 'Nguyệt Lộc', true], ['Dực', 'Hỏa Xà', false], ['Chẩn', 'Thủy Dẫn', true],
] as const;

/** Anchored on 1/1/2025 = sao Sâm (index 20). */
export const tu28Index = (jd: number) => (jd + 11) % 28;

// ------------------------------------------------------ Sao theo tháng âm (Thông Thư)

type Star = { name: string; weight: number; note: string };

/** Lists indexed by lunar month 1..12 (array index month-1), value = day chi. */
const BY_MONTH_CHI: Array<Star & { chi: number[] }> = [
  { name: 'Thụ tử', weight: -4, note: 'trăm sự đều kỵ (trừ săn bắt)', chi: [10, 4, 11, 5, 0, 6, 1, 7, 2, 8, 3, 9] },
  { name: 'Sát chủ', weight: -4, note: 'kỵ mọi việc lớn, nhất là làm nhà, cưới hỏi', chi: [5, 0, 7, 3, 8, 10, 1, 11, 6, 9, 2, 4] },
  { name: 'Thiên hỏa', weight: -1, note: 'kỵ lợp nhà, làm bếp', chi: [0, 3, 6, 9, 0, 3, 6, 9, 0, 3, 6, 9] },
  { name: 'Địa hỏa', weight: -1, note: 'kỵ trồng trọt, động thổ', chi: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 11] },
  { name: 'Thiên cương', weight: -2, note: 'kỵ mọi việc lớn', chi: [5, 0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10] },
  { name: 'Đại hao', weight: -1, note: 'kỵ xuất tiền, giao dịch, khai trương', chi: [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5] },
  { name: 'Tiểu hao', weight: -1, note: 'kỵ giao dịch, cho vay, mua bán', chi: [5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4] },
  { name: 'Vãng vong', weight: -2, note: 'kỵ xuất hành, cưới hỏi, cầu tài', chi: [2, 5, 8, 11, 3, 6, 9, 0, 4, 7, 10, 1] },
  { name: 'Thổ cấm', weight: -1, note: 'kỵ động thổ, xây dựng, đào giếng', chi: [11, 11, 11, 2, 2, 2, 5, 5, 5, 8, 8, 8] },
  { name: 'Cô thần', weight: -1, note: 'kỵ cưới hỏi', chi: [10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
  { name: 'Thiên hỷ', weight: 1, note: 'tốt cưới hỏi, cầu tài, gặp gỡ', chi: [10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
  { name: 'Nguyệt đức', weight: 1, note: 'tốt mọi việc', chi: [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0] },
  { name: 'Sinh khí', weight: 1, note: 'tốt làm nhà, trồng cây, động thổ', chi: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { name: 'Tam hợp', weight: 1, note: 'tốt mọi việc', chi: [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5] },
  { name: 'Thiên giải', weight: 1, note: 'giải trừ tai ương, tốt mọi việc', chi: [6, 8, 10, 0, 2, 4, 6, 8, 10, 0, 2, 4] },
  { name: 'Giải thần', weight: 1, note: 'tốt cúng tế, giải oan, tố tụng', chi: [8, 8, 10, 10, 0, 0, 2, 2, 4, 4, 6, 6] },
  { name: 'Thiên thành', weight: 1, note: 'tốt cưới hỏi, giao dịch', chi: [7, 9, 11, 1, 3, 5, 7, 9, 11, 1, 3, 5] },
  { name: 'Thiên quan', weight: 1, note: 'tốt nhậm chức, xuất hành, gặp cấp trên', chi: [10, 0, 2, 4, 6, 8, 10, 0, 2, 4, 6, 8] },
  { name: 'Phúc sinh', weight: 1, note: 'tốt mọi việc, cầu phúc', chi: [9, 3, 10, 4, 11, 5, 0, 6, 1, 7, 2, 8] },
  { name: 'Thiên ân', weight: 1, note: 'tốt mọi việc, nhất là cầu phúc, cầu tự', chi: [10, 1, 2, 5, 9, 3, 0, 6, 8, 4, 8, 7] },
];

const TRUNG_TANG_CAN = [0, 1, 4, 2, 3, 5, 6, 7, 5, 8, 9, 4];
const TAM_NUONG = [3, 7, 13, 18, 22, 27];
const NGUYET_KY = [5, 14, 23];
const DUONG_CONG: Record<number, number[]> = {
  1: [13], 2: [12], 3: [9], 4: [7], 5: [5], 6: [3], 7: [8, 29], 8: [27], 9: [25], 10: [23], 11: [21], 12: [19],
};
const LY_SAO = new Set([
  'Tân Mão', 'Mậu Thìn', 'Kỷ Tỵ', 'Tân Tỵ', 'Mậu Dần', 'Mậu Ngọ', 'Mậu Tý', 'Kỷ Sửu',
  'Tân Sửu', 'Mậu Tuất', 'Nhâm Tuất', 'Quý Tỵ', 'Tân Mùi', 'Tân Dậu', 'Kỷ Hợi',
]);
/** Không phòng by season of lunar month: xuân, hạ, thu, đông. */
const KHONG_PHONG = [[4, 5, 0], [10, 7, 11], [3, 6, 2], [9, 8, 1]];

const KHONG_MINH = [
  { name: 'Đại An', good: true, note: 'mọi việc yên ổn, đi đâu cũng thuận' },
  { name: 'Lưu Liên', good: false, note: 'việc dây dưa, chậm trễ' },
  { name: 'Tốc Hỷ', good: true, note: 'tin vui đến nhanh, đi sớm tốt' },
  { name: 'Xích Khẩu', good: false, note: 'dễ cãi vã, thị phi' },
  { name: 'Tiểu Cát', good: true, note: 'may mắn, có quý nhân giúp' },
  { name: 'Không Vong', good: false, note: 'mưu sự khó thành, dễ mất mát' },
];

const HY_THAN = ['Đông Bắc', 'Tây Bắc', 'Tây Nam', 'Chính Nam', 'Đông Nam'];
const TAI_THAN = ['Đông Nam', 'Chính Tây', 'Chính Bắc', 'Chính Đông', 'Chính Nam'];
const GIO_SAT_CHU = [6, 0, 1, 11, 5];

// ---------------------------------------------------------------- Profile

export interface Pillar {
  can: number;
  chi: number;
}

export interface Profile {
  name: string;
  lunarBirth: { day: number; month: number; year: number };
  solarBirth: { day: number; month: number; year: number };
  hourLabel: string;
  birthplace: Birthplace;
  /** Giờ mặt trời thực tại nơi sinh, ví dụ "19h48". */
  trueSolarTime: string;
  pillars: { year: Pillar; month: Pillar; day: Pillar; hour: Pillar };
}

export interface Birthplace {
  name: string;
  /** Kinh độ (°Đ) dùng để quy giờ đồng hồ (UTC+7, kinh tuyến 105°Đ) về giờ mặt trời thực. */
  longitude: number;
}

/** Phương trình thời gian (phút): giờ mặt trời thực − giờ mặt trời trung bình. */
export function equationOfTime(dayOfYear: number): number {
  const B = ((2 * Math.PI) / 365) * (dayOfYear - 81);
  return 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
}

function buildProfile(
  name: string,
  ld: number,
  lm: number,
  ly: number,
  hour: number,
  minute: number,
  hourLabel: string,
  birthplace: Birthplace
): Profile {
  const solar = lunarToSolar(ld, lm, ly)!;
  let jd = jdFromDate(solar.day, solar.month, solar.year);
  // Giờ mặt trời thực tại nơi sinh = giờ đồng hồ + 4 phút/độ lệch kinh tuyến + phương trình thời gian.
  const dayOfYear = jd - jdFromDate(1, 1, solar.year) + 1;
  const trueSolarMinutes = Math.round(
    hour * 60 + minute + (birthplace.longitude - 105) * 4 + equationOfTime(dayOfYear)
  );
  // giờ Tý muộn (từ 23h) thuộc ngày hôm sau
  if (trueSolarMinutes >= 23 * 60) jd += 1;
  if (trueSolarMinutes < 0) jd -= 1;
  const tsm = ((trueSolarMinutes % 1440) + 1440) % 1440;
  const hChi = Math.floor(((tsm + 60) % 1440) / 120);
  const yC = yearCan(ly);
  const yZ = yearChi(ly);
  const mZ = solarTermMonthChi(jd);
  const dC = dayCan(jd);
  return {
    name,
    lunarBirth: { day: ld, month: lm, year: ly },
    solarBirth: solar,
    hourLabel,
    birthplace,
    trueSolarTime: `${Math.floor(tsm / 60)}h${String(tsm % 60).padStart(2, '0')}`,
    pillars: {
      year: { can: yC, chi: yZ },
      month: { can: monthCan(yC, mZ), chi: mZ },
      day: { can: dC, chi: dayChi(jd) },
      hour: { can: hourCan(dC, hChi), chi: hChi },
    },
  };
}

/** Phạm Quốc Việt — sinh 27/9/1998 âm lịch, 19h30 tại Nghệ An. */
export const PROFILE: Profile = buildProfile('Phạm Quốc Việt', 27, 9, 1998, 19, 30, '19h30', {
  name: 'Nghệ An',
  longitude: 105.68,
});

/** Range shown in the app: 12/2026 → 12/2027. */
export const CAL_START = { year: 2026, month: 12 };
export const CAL_END = { year: 2027, month: 12 };

// ------------------------------------------------------ Personal analysis (bát tự)

const QUY_NHAN: number[][] = [
  [1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [6, 2], [5, 3], [5, 3],
];
const LOC = [2, 3, 5, 6, 5, 6, 8, 9, 11, 0];

export function elementCounts(p: Profile): Record<Element, number> {
  const out: Record<Element, number> = { Kim: 0, Thủy: 0, Mộc: 0, Hỏa: 0, Thổ: 0 };
  for (const pl of Object.values(p.pillars)) {
    out[CAN_ELEMENT[pl.can]] += 1;
    out[CHI_ELEMENT[pl.chi]] += 1;
  }
  return out;
}

/**
 * Favourable elements (dụng thần) — simple strength estimate of the day
 * master: support (same + mother element) vs. the rest, month branch doubled.
 */
export function favourableElements(p: Profile): { dayMaster: Element; strong: boolean; favour: Element[]; avoid: Element[] } {
  const dm = CAN_ELEMENT[p.pillars.day.can];
  const mother = (Object.keys(SINH) as Element[]).find((e) => SINH[e] === dm)!;
  const child = SINH[dm];
  const wealth = KHAC[dm];
  const officer = (Object.keys(KHAC) as Element[]).find((e) => KHAC[e] === dm)!;
  const parts: Array<[Element, number]> = [];
  for (const [key, pl] of Object.entries(p.pillars)) {
    if (key !== 'day') parts.push([CAN_ELEMENT[pl.can], 1]);
    parts.push([CHI_ELEMENT[pl.chi], key === 'month' ? 2 : 1]);
  }
  let support = 0;
  let drain = 0;
  for (const [e, w] of parts) {
    if (e === dm || e === mother) support += w;
    else drain += w;
  }
  const strong = support > drain;
  return strong
    ? { dayMaster: dm, strong, favour: [child, wealth, officer], avoid: [mother, dm] }
    : { dayMaster: dm, strong, favour: [mother, dm], avoid: [officer, wealth] };
}

const reduceNum = (n: number): number => {
  while (n > 9 && n !== 11 && n !== 22 && n !== 33) {
    n = String(n).split('').reduce((s, c) => s + Number(c), 0);
  }
  return n;
};
const digitSum = (s: string) => s.replace(/\D/g, '').split('').reduce((a, c) => a + Number(c), 0);
const LETTER_VAL = (ch: string) => ((ch.charCodeAt(0) - 65) % 9) + 1;
const stripVN = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase();

export function numerology(p: Profile, years: number[]) {
  const { day, month, year } = p.solarBirth;
  const letters = stripVN(p.name).replace(/[^A-Z]/g, '').split('');
  const vowels = letters.filter((c) => 'AEIOUY'.includes(c));
  const consonants = letters.filter((c) => !'AEIOUY'.includes(c));
  const sum = (arr: string[]) => arr.reduce((s, c) => s + LETTER_VAL(c), 0);
  return {
    lifePath: reduceNum(reduceNum(day) + reduceNum(month) + reduceNum(digitSum(String(year)))),
    birthDay: reduceNum(day),
    expression: reduceNum(sum(letters)),
    soulUrge: reduceNum(sum(vowels)),
    personality: reduceNum(sum(consonants)),
    personalYears: years.map((y) => ({ year: y, value: reduceNum(digitSum(`${day}${month}${y}`)) })),
  };
}

export const NUMEROLOGY_MEANING: Record<number, string> = {
  1: 'khởi đầu, độc lập, tự chủ',
  2: 'hợp tác, kiên nhẫn, kết nối',
  3: 'sáng tạo, giao tiếp, lan tỏa',
  4: 'nền móng, kỷ luật, xây dựng',
  5: 'thay đổi, tự do, trải nghiệm',
  6: 'trách nhiệm, gia đình, yêu thương',
  7: 'chiêm nghiệm, học hỏi, nội tâm',
  8: 'tài chính, quyền lực, thành tựu',
  9: 'hoàn tất, buông bỏ, cống hiến',
  11: 'trực giác, truyền cảm hứng',
  22: 'kiến tạo lớn',
  33: 'chữa lành, phụng sự',
};

/** Sign that begins in each month (month index 0..11) and its start day. */
const ZODIAC: Array<[number, string]> = [
  [20, 'Bảo Bình'], [19, 'Song Ngư'], [21, 'Bạch Dương'], [20, 'Kim Ngưu'], [21, 'Song Tử'], [21, 'Cự Giải'],
  [23, 'Sư Tử'], [23, 'Xử Nữ'], [23, 'Thiên Bình'], [23, 'Bọ Cạp'], [22, 'Nhân Mã'], [22, 'Ma Kết'],
];
export function sunSign(day: number, month: number): string {
  const [startDay, sign] = ZODIAC[month - 1];
  return day >= startDay ? sign : ZODIAC[(month + 10) % 12][1];
}

const BAT_CUU_TRACH = ['Lộc', 'Phúc', 'Đức', 'Bại', 'Hư', 'Khốc', 'Quỷ', 'Tử', 'Bản'];
const BAT_CUU_GOOD = new Set(['Lộc', 'Phúc', 'Đức', 'Bản']);
const HOANG_OC = ['Nhất Cát', 'Nhì Nghi', 'Tam Địa Sát', 'Tứ Tấn Tài', 'Ngũ Thọ Tử', 'Lục Hoang Ốc'];
const TAM_TAI: Record<number, number[]> = {
  // nhóm tuổi (theo chi năm sinh) → 3 chi năm Tam tai
  2: [8, 9, 10], 6: [8, 9, 10], 10: [8, 9, 10],
  8: [2, 3, 4], 0: [2, 3, 4], 4: [2, 3, 4],
  5: [11, 0, 1], 9: [11, 0, 1], 1: [11, 0, 1],
  11: [5, 6, 7], 3: [5, 6, 7], 7: [5, 6, 7],
};

export function yearStatus(p: Profile, y: number) {
  const age = y - p.lunarBirth.year + 1; // tuổi mụ
  const r = age % 9;
  const kimLau = [1, 3, 6, 8].includes(r);
  const kimLauName = { 1: 'Kim lâu Thân', 3: 'Kim lâu Thê', 6: 'Kim lâu Tử', 8: 'Kim lâu Lục súc' }[r as 1 | 3 | 6 | 8];
  const hoangOc = HOANG_OC[(Math.floor(age / 10) - 1 + (age % 10)) % 6];
  const bct = BAT_CUU_TRACH[r];
  const yZ = yearChi(y);
  const pZ = p.pillars.year.chi;
  const relations: string[] = [];
  if (yZ === pZ) relations.push('Trực Thái tuế (năm tuổi)');
  if (yZ === (pZ + 6) % 12) relations.push('Xung Thái tuế');
  if (yZ === (19 - pZ) % 12) relations.push('Hại Thái tuế');
  if (yZ === (13 - pZ) % 12) relations.push('Lục hợp Thái tuế');
  if (yZ === (pZ + 4) % 12 || yZ === (pZ + 8) % 12) relations.push('Tam hợp Thái tuế');
  return {
    year: y,
    canChi: canChi(yearCan(y), yZ),
    yearNapAm: napAm(yearCan(y), yZ),
    age,
    kimLau: kimLau ? kimLauName! : null,
    hoangOc,
    hoangOcGood: ['Nhất Cát', 'Nhì Nghi', 'Tứ Tấn Tài'].includes(hoangOc),
    batCuuTrach: bct,
    batCuuTrachGood: BAT_CUU_GOOD.has(bct),
    tamTai: TAM_TAI[pZ].includes(yZ),
    thaiTue: relations,
  };
}

// ------------------------------------------------------------- Day evaluation

export type DayVerdict = 'good' | 'bad' | 'neutral';

export interface HourInfo {
  chi: number;
  name: string;
  range: string;
  canChi: string;
  hoangDao: boolean;
  god: string;
  warnings: string[];
}

export interface DayInfo {
  jd: number;
  solar: { day: number; month: number; year: number };
  weekday: number;
  lunar: LunarDate;
  lunarYearCanChi: string;
  lunarMonthCanChi: string;
  dayCanChi: string;
  napAm: { name: string; element: Element };
  tietKhi: string;
  termStarts: boolean;
  truc: (typeof TRUC)[number];
  than12: (typeof THAN12)[number];
  tu28: { name: string; full: string; good: boolean };
  goodStars: Star[];
  badStars: Star[];
  personal: Array<{ label: string; weight: number }>;
  hours: HourInfo[];
  khongMinh: (typeof KHONG_MINH)[number];
  hyThan: string;
  taiThan: string;
  score: number;
  verdict: DayVerdict;
  severe: string[];
  summaryNen: string;
  summaryKy: string;
}

/** Ngày xung tuổi Mậu Dần theo bảng trong sách (thiên khắc địa xung). */
const DAI_XUNG_DAYS = new Set(['Giáp Thân', 'Canh Thân']);

const SEVERE = new Set(['Thụ tử', 'Sát chủ', 'Dương công kỵ']);

export function evaluateDay(day: number, month: number, year: number, profile: Profile = PROFILE): DayInfo {
  const jd = jdFromDate(day, month, year);
  const lunar = solarToLunar(day, month, year);
  const dC = dayCan(jd);
  const dZ = dayChi(jd);
  const lm = lunar.month;
  const dayName = canChi(dC, dZ);

  // Trực theo tiết khí (tháng tiết), thần hoàng/hắc đạo theo tháng âm.
  const mZ = solarTermMonthChi(jd);
  const truc = TRUC[(dZ - mZ + 12) % 12];
  const tlStart = ((lm - 1) % 6) * 2;
  const than12 = THAN12[(dZ - tlStart + 12) % 12];
  const tuIdx = tu28Index(jd);
  const tu = TU28[tuIdx];

  const goodStars: Star[] = [];
  const badStars: Star[] = [];
  const push = (s: Star) => (s.weight > 0 ? goodStars : badStars).push(s);

  for (const s of BY_MONTH_CHI) if (s.chi[lm - 1] === dZ) push(s);
  if (TRUNG_TANG_CAN[lm - 1] === dC) push({ name: 'Trùng tang', weight: -2, note: 'kỵ an táng, cưới hỏi, làm nhà' });
  if (TAM_NUONG.includes(lunar.day)) push({ name: 'Tam nương', weight: -3, note: 'kỵ cưới hỏi, khai trương, xuất hành, làm nhà' });
  if (NGUYET_KY.includes(lunar.day)) push({ name: 'Nguyệt kỵ', weight: -2, note: 'kỵ xuất hành, việc lớn — "mùng năm, mười bốn, hai ba, đi chơi còn lỗ nữa là đi buôn"' });
  if (DUONG_CONG[lm]?.includes(lunar.day)) push({ name: 'Dương công kỵ', weight: -4, note: 'một trong 13 ngày Dương công kỵ — việc gì cũng phải tránh' });
  if (LY_SAO.has(dayName)) push({ name: 'Ly sào', weight: -1, note: 'kỵ cưới hỏi, nhập trạch, dời nhà' });
  if (KHONG_PHONG[Math.floor((lm - 1) / 3)].includes(dZ)) push({ name: 'Không phòng', weight: -1, note: 'kỵ cưới hỏi' });
  if (isTermStartDay(jd + 1)) {
    const nextTerm = tietKhiIndex(jd + 1);
    if (nextTerm % 6 === 0) push({ name: 'Tứ ly', weight: -2, note: `trước ${TIET_KHI[nextTerm]} — kỵ xuất hành, việc lớn` });
    if (nextTerm % 6 === 3) push({ name: 'Tứ tuyệt', weight: -2, note: `trước ${TIET_KHI[nextTerm]} — kỵ xuất hành, việc lớn` });
  }

  // ---- personal layer
  const personal: Array<{ label: string; weight: number }> = [];
  const yp = profile.pillars.year;
  const dp = profile.pillars.day;
  const xungChi = (yp.chi + 6) % 12;
  if (dZ === xungChi) {
    const canKhac = KHAC[CAN_ELEMENT[dC]] === CAN_ELEMENT[yp.can] || KHAC[CAN_ELEMENT[yp.can]] === CAN_ELEMENT[dC];
    const daiXung = canKhac || DAI_XUNG_DAYS.has(dayName);
    personal.push({
      label: daiXung ? `Thiên khắc địa xung tuổi ${canChi(yp.can, yp.chi)} — rất kỵ` : `Ngày ${CHI[dZ]} xung tuổi ${CHI[yp.chi]}`,
      weight: daiXung ? -4 : -2,
    });
  }
  if (dZ === (dp.chi + 6) % 12) personal.push({ label: `Xung nhật trụ ${canChi(dp.can, dp.chi)}`, weight: -1 });
  if (dZ === (19 - yp.chi) % 12) personal.push({ label: `Ngày ${CHI[dZ]} hại tuổi ${CHI[yp.chi]}`, weight: -1 });
  if (dZ === (yp.chi + 4) % 12 || dZ === (yp.chi + 8) % 12)
    personal.push({ label: `Tam hợp tuổi ${CHI[yp.chi]}`, weight: 2 });
  if (dZ === (13 - yp.chi) % 12) personal.push({ label: `Lục hợp tuổi ${CHI[yp.chi]}`, weight: 2 });
  const qn = new Set([...QUY_NHAN[dp.can], ...QUY_NHAN[yp.can]]);
  if (qn.has(dZ)) personal.push({ label: 'Thiên Ất quý nhân của bản mệnh', weight: 1 });
  if (LOC[dp.can] === dZ) personal.push({ label: `Lộc của nhật chủ ${CAN[dp.can]}`, weight: 1 });
  const fav = favourableElements(profile);
  if (fav.favour.includes(CAN_ELEMENT[dC])) personal.push({ label: `Can ngày hành ${CAN_ELEMENT[dC]} — hợp dụng thần`, weight: 1 });
  const dayNA = napAm(dC, dZ);
  const myNA = napAm(yp.can, yp.chi);
  if (SINH[dayNA.element] === myNA.element) personal.push({ label: `Nạp âm ngày (${dayNA.element}) sinh mệnh ${myNA.element}`, weight: 1 });
  if (KHAC[dayNA.element] === myNA.element) personal.push({ label: `Nạp âm ngày (${dayNA.element}) khắc mệnh ${myNA.element}`, weight: -1 });

  // ---- hours
  const hdStart = ((dZ % 6) * 2 + 8) % 12;
  const kvHours = [8 - 2 * (dC % 5), 9 - 2 * (dC % 5)];
  const hours: HourInfo[] = CHI.map((name, h) => {
    const god = THAN12[(h - hdStart + 12) % 12];
    const warnings: string[] = [];
    if (kvHours.includes(h)) warnings.push('Không vong');
    if (GIO_SAT_CHU[dC % 5] === h) warnings.push('Sát chủ');
    if (h === xungChi) warnings.push(`Xung tuổi ${CHI[yp.chi]}`);
    return {
      chi: h,
      name,
      range: CHI_HOURS[h],
      canChi: canChi(hourCan(dC, h), h),
      hoangDao: god.good,
      god: god.name,
      warnings,
    };
  });

  const score =
    (than12.good ? 2 : -2) +
    truc.good +
    (tu[2] ? 1 : -1) +
    goodStars.reduce((s, x) => s + x.weight, 0) +
    badStars.reduce((s, x) => s + x.weight, 0) +
    personal.reduce((s, x) => s + x.weight, 0);

  const severe = [
    ...badStars.filter((s) => SEVERE.has(s.name)).map((s) => s.name),
    ...personal.filter((p) => p.weight <= -2).map((p) => p.label),
  ];
  // A "good" day must also be hoàng đạo, not trực Phá, and free of the heavier bad stars
  // (Tam nương, Nguyệt kỵ, Tứ ly/Tứ tuyệt, Thiên cương, Vãng vong…).
  const blocksGood = !than12.good || truc.name === 'Phá' || badStars.some((s) => s.weight <= -2);
  const verdict: DayVerdict =
    severe.length > 0 || score <= -3 ? 'bad' : score >= 2 && !blocksGood ? 'good' : 'neutral';

  const summaryNen =
    verdict === 'bad'
      ? 'Chỉ nên làm việc thường ngày, việc nhỏ; dời các việc lớn sang ngày tốt khác.'
      : `${capitalize(truc.nen)}.`;
  const kyParts = [truc.ky, ...badStars.map((s) => s.note.replace(/^kỵ\s*/, '').split(' — ')[0])]
    .flatMap((t) => t.split(/[,;:]\s*/))
    .map((t) => t.trim())
    .filter(Boolean);
  const summaryKy = `${capitalize(Array.from(new Set(kyParts)).join(', '))}.`;

  const yC = yearCan(lunar.year);
  return {
    jd,
    solar: { day, month, year },
    weekday: weekdayMon0(jd),
    lunar,
    lunarYearCanChi: canChi(yC, yearChi(lunar.year)),
    lunarMonthCanChi: canChi(monthCan(yC, (lm + 1) % 12), (lm + 1) % 12),
    dayCanChi: dayName,
    napAm: dayNA,
    tietKhi: TIET_KHI[tietKhiIndex(jd)],
    termStarts: isTermStartDay(jd),
    truc,
    than12,
    tu28: { name: tu[0], full: `${tu[0]} ${tu[1]}`, good: tu[2] },
    goodStars,
    badStars,
    personal,
    hours,
    khongMinh: KHONG_MINH[(lm - 1 + lunar.day - 1) % 6],
    hyThan: HY_THAN[dC % 5],
    taiThan: TAI_THAN[Math.floor(dC / 2)],
    score,
    verdict,
    severe,
    summaryNen,
    summaryKy,
  };
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function daysInMonth(year: number, month: number): number {
  const next = month === 12 ? jdFromDate(1, 1, year + 1) : jdFromDate(1, month + 1, year);
  return next - jdFromDate(1, month, year);
}

export function evaluateMonth(year: number, month: number, profile: Profile = PROFILE): DayInfo[] {
  const n = daysInMonth(year, month);
  return Array.from({ length: n }, (_, i) => evaluateDay(i + 1, month, year, profile));
}

export function monthsInRange(): Array<{ year: number; month: number }> {
  const out: Array<{ year: number; month: number }> = [];
  let { year, month } = CAL_START;
  while (year < CAL_END.year || (year === CAL_END.year && month <= CAL_END.month)) {
    out.push({ year, month });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return out;
}

export { CAN, CHI, CAN_ELEMENT, CHI_ELEMENT, jdToDate };
