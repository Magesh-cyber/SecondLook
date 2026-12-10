export function formatPoolAge(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || Number.isNaN(hours)) {
    return '—'
  }
  if (hours < 24) {
    return `${hours.toFixed(1)}h`
  }
  const days = hours / 24
  if (hours < 168) {
    return `${days.toFixed(1)}d`
  }
  return `${Math.round(days)}d`
}
