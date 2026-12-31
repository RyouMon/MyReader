import i18n from "@/i18n"

export function formatDate(dateStr: string | null): string {
  if (!dateStr) return "--"
  try {
    const d = new Date(dateStr)
    if (d.getFullYear() <= 100) return "--"
    return d.toLocaleDateString(i18n.resolvedLanguage ?? i18n.language, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
  } catch {
    return dateStr
  }
}

export function getFormatTone(_format: string): string {
  return "bg-muted text-foreground border border-border"
}

export function stripHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html")
  return doc.body.textContent ?? ""
}
