// Input checks shared by public forms and admin APIs. All lengths are capped
// so a single request cannot store unbounded text.

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export function isValidName(value: string): boolean {
  // Letters in any script, spaces, apostrophes, periods and hyphens.
  return value.length >= 2 && value.length <= 120 && /^[\p{L}\p{M} .'-]+$/u.test(value);
}

export function isValidPhone(value: string): boolean {
  return value === '' || /^\+?[0-9 ()-]{7,20}$/.test(value);
}

export function isValidDesignation(value: string): boolean {
  return /^[a-z][a-z-]{0,39}$/.test(value);
}

export function clampText(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export function isValidSlugLike(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80;
}
