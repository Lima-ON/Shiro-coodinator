/** Folder name validation (STEP 2, spec section 3). */

const FORBIDDEN_CHARS = '<>:"/\\|?*';

const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);

export interface ValidationResult {
  ok: boolean;
  reason: string | null;
}

/** Validates the trimmed name. Callers must store `name.trim()`. */
export function validateFolderName(name: string): ValidationResult {
  const trimmed = name.trim();
  if (trimmed.length === 0) return { ok: false, reason: "フォルダ名は空にできません" };
  if (/[\u0000-\u001f]/.test(trimmed)) {
    return { ok: false, reason: "制御文字は使用できません" };
  }
  for (const ch of trimmed) {
    if (FORBIDDEN_CHARS.includes(ch)) {
      return { ok: false, reason: `禁止文字 ${JSON.stringify(ch)} は使用できません` };
    }
  }
  if (trimmed === "." || trimmed === "..") {
    return { ok: false, reason: "無効なフォルダ名です" };
  }
  const stem = trimmed.split(".")[0].toUpperCase();
  if (WINDOWS_RESERVED_NAMES.has(stem)) {
    return { ok: false, reason: "Windowsの予約名は使用できません" };
  }
  if (/[. ]$/.test(trimmed)) {
    return { ok: false, reason: "末尾のピリオド・スペースは使用できません" };
  }
  return { ok: true, reason: null };
}
