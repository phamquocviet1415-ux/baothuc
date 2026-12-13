import { describe, expect, it } from 'vitest';
import { canChi, dayCan, dayChi, jdFromDate, lunarToSolar, solarToLunar } from '../lunar';
import {
  PROFILE,
  elementCounts,
  evaluateDay,
  evaluateMonth,
  favourableElements,
  monthsInRange,
  numerology,
  sunSign,
  yearStatus,
} from '../thongthu';

describe('lunar calendar', () => {
  it('converts Tết dates both ways', () => {
    expect(solarToLunar(17, 2, 2026)).toEqual({ day: 1, month: 1, year: 2026, leap: false });
    expect(solarToLunar(6, 2, 2027)).toEqual({ day: 1, month: 1, year: 2027, leap: false });
    expect(solarToLunar(28, 1, 1998)).toEqual({ day: 1, month: 1, year: 1998, leap: false });
    expect(lunarToSolar(1, 1, 2027)).toEqual({ day: 6, month: 2, year: 2027 });
  });

  it('handles the leap 5th month of 1998', () => {
    const leapStart = lunarToSolar(1, 5, 1998, true)!;
    expect(solarToLunar(leapStart.day, leapStart.month, leapStart.year)).toMatchObject({ month: 5, leap: true });
  });

  it('gives the known can chi and lunar date for 1/1/2025', () => {
    const jd = jdFromDate(1, 1, 2025);
    expect(canChi(dayCan(jd), dayChi(jd))).toBe('Canh Ngọ');
    expect(solarToLunar(1, 1, 2025)).toMatchObject({ day: 2, month: 12, year: 2024 });
    expect(evaluateDay(1, 1, 2025).tu28.name).toBe('Sâm');
  });
});

describe('personal profile', () => {
  it('computes the bát tự for lunar 27/9/1998 at 19h30 in Nghệ An', () => {
    expect(PROFILE.solarBirth).toEqual({ day: 15, month: 11, year: 1998 });
    expect(PROFILE.birthplace.name).toBe('Nghệ An');
    // 19h30 + ~2.7 phút (kinh độ) + ~15 phút (phương trình thời gian) ≈ 19h48, vẫn giờ Tuất
    expect(PROFILE.trueSolarTime).toMatch(/^19h4\d$/);
    const p = PROFILE.pillars;
    expect(canChi(p.year.can, p.year.chi)).toBe('Mậu Dần');
    expect(canChi(p.month.can, p.month.chi)).toBe('Quý Hợi');
    expect(canChi(p.day.can, p.day.chi)).toBe('Bính Dần');
    expect(canChi(p.hour.can, p.hour.chi)).toBe('Mậu Tuất');
    expect(elementCounts(PROFILE)).toEqual({ Kim: 0, Thủy: 2, Mộc: 2, Hỏa: 1, Thổ: 3 });
    expect(favourableElements(PROFILE)).toMatchObject({ dayMaster: 'Hỏa', strong: false, favour: ['Mộc', 'Hỏa'] });
    expect(sunSign(15, 11)).toBe('Bọ Cạp');
  });

  it('computes numerology and yearly status', () => {
    const n = numerology(PROFILE, [2026, 2027]);
    expect(n.lifePath).toBe(8);
    expect(n.expression).toBe(6);
    expect(n.personalYears).toEqual([
      { year: 2026, value: 9 },
      { year: 2027, value: 1 },
    ]);
    const y27 = yearStatus(PROFILE, 2027);
    expect(y27.canChi).toBe('Đinh Mùi');
    expect(y27.age).toBe(30);
    expect(y27.kimLau).toBe('Kim lâu Thê');
    expect(y27.tamTai).toBe(false);
    expect(yearStatus(PROFILE, 2026).thaiTue).toContain('Tam hợp Thái tuế');
  });
});

describe('Thông Thư day rules', () => {
  it('marks Thân days as clashing with tuổi Dần', () => {
    const days = evaluateMonth(2027, 3).filter((d) => d.dayCanChi.endsWith('Thân'));
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) expect(d.verdict).toBe('bad');
  });

  it('flags Dương công kỵ and Tam nương by lunar day', () => {
    const tet = evaluateDay(18, 2, 2027); // 13 tháng Giêng Đinh Mùi
    expect(tet.lunar).toMatchObject({ day: 13, month: 1 });
    expect(tet.badStars.map((s) => s.name)).toEqual(expect.arrayContaining(['Dương công kỵ', 'Tam nương']));
    expect(tet.verdict).toBe('bad');
  });

  it('covers 12/2026 → 12/2027 with a sensible mix of verdicts', () => {
    const months = monthsInRange();
    expect(months).toHaveLength(13);
    expect(months[0]).toEqual({ year: 2026, month: 12 });
    expect(months[12]).toEqual({ year: 2027, month: 12 });
    const all = months.flatMap((m) => evaluateMonth(m.year, m.month));
    expect(all).toHaveLength(31 + 365);
    const count = (v: string) => all.filter((d) => d.verdict === v).length;
    expect(count('good')).toBeGreaterThan(40);
    expect(count('bad')).toBeGreaterThan(60);
    for (const d of all) expect(d.hours.filter((h) => h.hoangDao)).toHaveLength(6);
  });
});
