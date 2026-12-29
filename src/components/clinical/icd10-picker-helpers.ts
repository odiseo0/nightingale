export interface Icd10SearchEntry {
  code: string;
  display: string;
}

export interface Icd10Selection {
  icd10Code: string | null;
  icd10Display: string | null;
  label: string;
}

export function formatIcd10Option(entry: Icd10SearchEntry): string {
  return `${entry.code} — ${entry.display}`;
}

export function selectIcd10Entry(entry: Icd10SearchEntry): Icd10Selection {
  return {
    icd10Code: entry.code,
    icd10Display: entry.display,
    label: entry.display,
  };
}

export function freeTextIcd10Selection(raw: string): Icd10Selection {
  return {
    icd10Code: null,
    icd10Display: null,
    label: raw.trim(),
  };
}

export function clearIcd10Selection(): Icd10Selection {
  return {
    icd10Code: null,
    icd10Display: null,
    label: "",
  };
}

export function moveActiveOptionIndex(
  current: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
  count: number,
): number {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") {
    return current < 0 ? 0 : (current + 1) % count;
  }
  return current <= 0 ? count - 1 : current - 1;
}

export function canPickIcd10Query(query: string): boolean {
  return query.trim().length >= 2;
}
