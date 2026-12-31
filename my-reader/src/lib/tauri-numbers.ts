// Specta projects 64-bit Rust integers to JS numbers. JSON may already have
// rounded a value outside this range. Never use it as a key or send it back.
export function checkIpcNumbers(value: unknown, field = "IPC"): void {
  if (typeof value === "number") {
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new RangeError(`${field} exceeds the JavaScript safe integer range`)
    }
    return
  }
  if (!value || typeof value !== "object") return
  if (Array.isArray(value)) {
    for (const item of value) checkIpcNumbers(item, field)
    return
  }
  // Channels, abort signals and binary payloads are not JSON records.
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      checkIpcNumbers((value as Record<string, unknown>)[key], key)
    }
  }
}
