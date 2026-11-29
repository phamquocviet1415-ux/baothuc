import { describe, it, expect } from 'vitest';
import { parseVietnameseQuickAdd } from '../vnParser';

const NOW = new Date('2026-11-30T10:00:00+07:00'); // Monday

describe('parseVietnameseQuickAdd', () => {
  it('parses "Họp nhóm 15h hôm nay !q1" into cleanTitle, 15:00 today, Q1', () => {
    const res = parseVietnameseQuickAdd('Họp nhóm 15h hôm nay !q1', NOW);
    expect(res.cleanTitle).toBe('Họp nhóm');
    expect(res.hasTime).toBe(true);
    expect(res.quadrant).toBe('Q1');
    expect(res.isImportant).toBe(true);
    expect(res.isUrgent).toBe(true);
    expect(new Date(res.dueDate!).toISOString()).toBe(
      new Date('2026-11-30T15:00:00+07:00').toISOString()
    );
  });

  it('does NOT strip ambiguous short words inside normal titles ("Mua hoa mai", "Gọi chị Mai")', () => {
    const res1 = parseVietnameseQuickAdd('Mua hoa mai trang trí', NOW);
    expect(res1.cleanTitle).toBe('Mua hoa mai trang trí');
    expect(res1.dueDate).toBeUndefined();

    const res2 = parseVietnameseQuickAdd('Họp 15h mai', NOW);
    expect(res2.cleanTitle).toBe('Họp');
    expect(new Date(res2.dueDate!).toISOString()).toBe(
      new Date('2026-12-01T15:00:00+07:00').toISOString()
    );
  });

  it('restores token into cleanTitle when its chip id is in ignoredChipIds', () => {
    const first = parseVietnameseQuickAdd('Báo cáo ngày mai !q2', NOW);
    const dateChip = first.chips.find((c) => c.kind === 'date')!;
    const second = parseVietnameseQuickAdd('Báo cáo ngày mai !q2', NOW, new Set([dateChip.id]));
    expect(second.dueDate).toBeUndefined();
    expect(second.cleanTitle).toContain('ngày mai');
    expect(second.quadrant).toBe('Q2');
    expect(second.chips.find((c) => c.id === dateChip.id)).toBeUndefined();
  });

  it('handles weekday ("thứ 2" on Monday -> today if time in future, next week if past) and dd/mm rollover', () => {
    const sameDayFuture = parseVietnameseQuickAdd('Nộp bài 16h thứ 2', NOW);
    expect(new Date(sameDayFuture.dueDate!).toISOString()).toBe(
      new Date('2026-11-30T16:00:00+07:00').toISOString()
    );

    const sameDayPast = parseVietnameseQuickAdd('Nộp bài 8h sáng thứ 2', NOW);
    expect(new Date(sameDayPast.dueDate!).toISOString()).toBe(
      new Date('2026-12-07T08:00:00+07:00').toISOString()
    );

    const passedDate = parseVietnameseQuickAdd('Sinh nhật 15/01', NOW);
    expect(new Date(passedDate.dueDate!).getUTCFullYear()).toBe(2027);
    expect(passedDate.hasTime).toBe(false);
    expect(new Date(passedDate.dueDate!).toISOString()).toBe(
      new Date('2027-01-15T00:00:00+07:00').toISOString()
    );
  });

  it('parses !qt and !kc importance/urgency flags and !q3/!q4 quadrants', () => {
    const qt = parseVietnameseQuickAdd('Đọc sách !qt', NOW);
    expect(qt.cleanTitle).toBe('Đọc sách');
    expect(qt.isImportant).toBe(true);
    expect(qt.isUrgent).toBeUndefined();
    expect(qt.chips.some((c) => c.kind === 'important')).toBe(true);

    const kc = parseVietnameseQuickAdd('Gửi email !kc', NOW);
    expect(kc.cleanTitle).toBe('Gửi email');
    expect(kc.isUrgent).toBe(true);
    expect(kc.isImportant).toBeUndefined();
    expect(kc.chips.some((c) => c.kind === 'urgent')).toBe(true);

    const q3 = parseVietnameseQuickAdd('Trả lời tin nhắn !q3', NOW);
    expect(q3.quadrant).toBe('Q3');
    expect(q3.isImportant).toBe(false);
    expect(q3.isUrgent).toBe(true);

    const q4 = parseVietnameseQuickAdd('Xem phim !q4', NOW);
    expect(q4.quadrant).toBe('Q4');
    expect(q4.isImportant).toBe(false);
    expect(q4.isUrgent).toBe(false);
  });

  it('parses Vietnamese repeat phrases (hằng ngày, mỗi tuần, hằng tháng)', () => {
    const daily = parseVietnameseQuickAdd('Uống thuốc 8h hằng ngày', NOW);
    expect(daily.cleanTitle).toBe('Uống thuốc');
    expect(daily.rrule).toBe('FREQ=DAILY');
    expect(daily.chips.some((c) => c.kind === 'rrule')).toBe(true);

    const weekly = parseVietnameseQuickAdd('Họp giao ban mỗi tuần', NOW);
    expect(weekly.cleanTitle).toBe('Họp giao ban');
    expect(weekly.rrule).toBe('FREQ=WEEKLY');

    const monthly = parseVietnameseQuickAdd('Đóng tiền nhà hằng tháng', NOW);
    expect(monthly.cleanTitle).toBe('Đóng tiền nhà');
    expect(monthly.rrule).toBe('FREQ=MONTHLY');
  });

  it('parses non-diacritic variants (hom nay, ngay mai, thu 6, chu nhat, moi ngay)', () => {
    const today = parseVietnameseQuickAdd('Tap the duc hom nay', NOW);
    expect(today.cleanTitle).toBe('Tap the duc');
    expect(today.hasTime).toBe(false);
    expect(new Date(today.dueDate!).toISOString()).toBe(
      new Date('2026-11-30T00:00:00+07:00').toISOString()
    );

    const tomorrow = parseVietnameseQuickAdd('Di kham ngay mai 9:30 sang moi ngay', NOW);
    expect(tomorrow.cleanTitle).toBe('Di kham');
    expect(tomorrow.hasTime).toBe(true);
    expect(tomorrow.rrule).toBe('FREQ=DAILY');
    expect(new Date(tomorrow.dueDate!).toISOString()).toBe(
      new Date('2026-12-01T09:30:00+07:00').toISOString()
    );

    const fri = parseVietnameseQuickAdd('Nop bao cao thu 6', NOW);
    expect(fri.cleanTitle).toBe('Nop bao cao');
    expect(new Date(fri.dueDate!).toISOString()).toBe(
      new Date('2026-12-04T00:00:00+07:00').toISOString()
    );

    const sun = parseVietnameseQuickAdd('Ve que chu nhat', NOW);
    expect(sun.cleanTitle).toBe('Ve que');
    expect(new Date(sun.dueDate!).toISOString()).toBe(
      new Date('2026-12-06T00:00:00+07:00').toISOString()
    );
  });

  it('handles time-only rollover, period words (trưa, chiều, tối, đêm), 15g30, and short word contexts', () => {
    // 10:00 now -> 09:00 rolls over to tomorrow
    const pastTime = parseVietnameseQuickAdd('Gọi điện 9h', NOW);
    expect(pastTime.hasTime).toBe(true);
    expect(new Date(pastTime.dueDate!).toISOString()).toBe(
      new Date('2026-12-01T09:00:00+07:00').toISOString()
    );

    // 15g30 today (> 10:00)
    const gTime = parseVietnameseQuickAdd('Họp 15g30', NOW);
    expect(new Date(gTime.dueDate!).toISOString()).toBe(
      new Date('2026-11-30T15:30:00+07:00').toISOString()
    );

    // 3h chiều -> 15:00; 8h tối -> 20:00; 1h trưa -> 13:00; 11h đêm -> 23:00
    expect(new Date(parseVietnameseQuickAdd('Hẹn 3h chiều', NOW).dueDate!).toISOString()).toBe(
      new Date('2026-11-30T15:00:00+07:00').toISOString()
    );
    expect(new Date(parseVietnameseQuickAdd('Học 8h tối', NOW).dueDate!).toISOString()).toBe(
      new Date('2026-11-30T20:00:00+07:00').toISOString()
    );
    expect(new Date(parseVietnameseQuickAdd('Nghỉ 1h trưa', NOW).dueDate!).toISOString()).toBe(
      new Date('2026-11-30T13:00:00+07:00').toISOString()
    );
    expect(new Date(parseVietnameseQuickAdd('Ngủ 11h đêm', NOW).dueDate!).toISOString()).toBe(
      new Date('2026-11-30T23:00:00+07:00').toISOString()
    );

    // Short word after "vào" and at end before trailing tags
    const vaoMai = parseVietnameseQuickAdd('Họp vào mai ở phòng A', NOW);
    expect(vaoMai.cleanTitle).toBe('Họp vào ở phòng A');
    expect(new Date(vaoMai.dueDate!).toISOString()).toBe(
      new Date('2026-12-01T00:00:00+07:00').toISOString()
    );

    const endBeforeTag = parseVietnameseQuickAdd('Chạy bộ cn !q2 hằng tuần', NOW);
    expect(endBeforeTag.cleanTitle).toBe('Chạy bộ');
    expect(endBeforeTag.quadrant).toBe('Q2');
    expect(endBeforeTag.rrule).toBe('FREQ=WEEKLY');
    expect(new Date(endBeforeTag.dueDate!).toISOString()).toBe(
      new Date('2026-12-06T00:00:00+07:00').toISOString()
    );
  });
});
