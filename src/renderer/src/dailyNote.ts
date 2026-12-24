// 界面层 · 今日日记日期纯函数（零运行时依赖，可纯 Node 单测）
// 注意：必须使用本地时区年月日，禁止用 toISOString()（UTC 比北京时间慢 8 小时，早上 0~8 点会算成昨天）

export function formatLocalYmd(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function dailyNoteFileName(date: Date): string {
  return `${formatLocalYmd(date)}.md`
}
