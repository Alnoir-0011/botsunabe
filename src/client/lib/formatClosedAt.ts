const weekdays = ["日", "月", "火", "水", "木", "金", "土"] as const;

// ローカル時間にするのは、閉じた時刻を絶対値（ミリ秒）で持ち、見る人の日付で表示するため。
// 今年のものは年を省くのは、デザインが「12月10日（木）」の形のため。ただし、年をまたぐと同じ月日の鍋を見分けられないので、去年以前には年を付ける
function parts(closedAt: number, now: Date) {
  const date = new Date(closedAt);
  const year = date.getFullYear() === now.getFullYear() ? "" : `${date.getFullYear()}年`;
  return { year, monthDay: `${date.getMonth() + 1}月${date.getDate()}日`, weekday: date.getDay() };
}

export function formatClosedAt(closedAt: number, now: Date = new Date()): string {
  const { year, monthDay, weekday } = parts(closedAt, now);
  return `${year}${monthDay}（${weekdays[weekday]}）`;
}

export function formatClosedDate(closedAt: number, now: Date = new Date()): string {
  const { year, monthDay } = parts(closedAt, now);
  return `${year}${monthDay}`;
}
