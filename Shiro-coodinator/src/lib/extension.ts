/** Extension extraction rules (STEP 1). */
import { NO_EXTENSION } from "../state/types";

/**
 * Extract a normalized extension from a file name.
 * - Lowercased: ".JPG" and ".jpg" are identical.
 * - Dot removed: "photo.JPG" -> "jpg".
 * - No extension, trailing dot only, or dotfile (".gitignore") -> NO_EXTENSION ("その他").
 * - "archive.tar.gz" -> "gz" (last segment only).
 */
export function normalizeExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const idx = base.lastIndexOf(".");
  if (idx <= 0) return NO_EXTENSION;
  const ext = base.slice(idx + 1).toLowerCase();
  return ext.length === 0 ? NO_EXTENSION : ext;
}

/** Display label for an extension: ".jpg" / "その他". */
export function extensionLabel(ext: string): string {
  return ext === NO_EXTENSION ? NO_EXTENSION : `.${ext}`;
}
