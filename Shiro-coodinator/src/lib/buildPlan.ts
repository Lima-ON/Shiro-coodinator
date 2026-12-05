/**
 * Pure planning logic shared by STEP 3 (preview) and STEP 5 (move requests).
 * Kept frontend-side because it is pure data transformation; the actual
 * filesystem work happens in Rust. The preview is always derived from
 * files + groups, never stored.
 */
import { NO_EXTENSION } from "../state/types";
import type { AppState, FolderGroup, MoveRequest, PreviewItem, SortDir, SortField } from "../state/types";

/**
 * Preview rules (spec section 4):
 * - Only folders with >=1 assigned extension appear.
 * - Unassigned extensions (no owner folder) never appear.
 */
export function buildPreview(state: Pick<AppState, "files" | "groups">): PreviewItem[] {
  const owner = new Map<string, FolderGroup>();
  for (const g of state.groups) {
    for (const ext of g.extensions) owner.set(ext, g);
  }
  const items: PreviewItem[] = [];
  for (const f of state.files) {
    const g = owner.get(f.extension);
    if (!g) continue; // unassigned or empty folder -> hidden
    items.push({ file: f, folderId: g.id, folderName: g.name });
  }
  return items;
}

/** Files whose extension is owned by no folder (they will not be moved). */
export function countUnassigned(state: Pick<AppState, "files" | "groups">): number {
  const owned = new Set(state.groups.flatMap((g) => g.extensions));
  return state.files.filter((f) => !owned.has(f.extension)).length;
}

export function sortItems(items: PreviewItem[], field: SortField, dir: SortDir): PreviewItem[] {
  return [...items].sort((a, b) => {
    let cmp = 0;
    if (field === "name") cmp = a.file.name.localeCompare(b.file.name, "ja");
    else if (field === "size") cmp = a.file.size - b.file.size;
    else cmp = a.file.modifiedAt - b.file.modifiedAt;
    return dir === "asc" ? cmp : -cmp;
  });
}

/** Build "001_name.ext" style name (index is 0-based, zero-padded to `width`). */
export function numberedName(original: string, index: number, width: number): string {
  const dot = original.lastIndexOf(".");
  const stem = dot > 0 ? original.slice(0, dot) : original;
  const ext = dot > 0 ? original.slice(dot) : "";
  return `${String(index + 1).padStart(width, "0")}_${stem}${ext}`;
}

/** Absolute path check for Windows drive / UNC paths and Unix paths. */
export function isAbsolutePath(p: string): boolean {
  return /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(p);
}

/**
 * Convert preview into move requests.
 * - numberingPrefix: prepend counters (>= 3 digits) inside each folder group,
 *   numbered in file-name order.
 * - outputDir: redirect destination root; null keeps the source parent.
 * - Same-name destinations are detected by Rust (dry run reserves them).
 */
export function buildMoveRequests(state: AppState): MoveRequest[] {
  const byFolder = new Map<string, PreviewItem[]>();
  for (const item of buildPreview(state)) {
    const list = byFolder.get(item.folderId) ?? [];
    list.push(item);
    byFolder.set(item.folderId, list);
  }
  const dir = (state.options.outputDir ?? "").trim().replace(/[\\/]+$/, "");
  const requests: MoveRequest[] = [];
  for (const items of byFolder.values()) {
    const folderName = items[0].folderName;
    const ordered = state.options.numberingPrefix ? sortItems(items, "name", "asc") : items;
    const width = Math.max(3, String(ordered.length).length);
    ordered.forEach((item, i) => {
      const name = state.options.numberingPrefix ? numberedName(item.file.name, i, width) : item.file.name;
      const parts = [dir, folderName, name].filter((p) => p.length > 0);
      requests.push({ sourcePath: item.file.path, destinationPath: parts.join("/") });
    });
  }
  return requests;
}

export { NO_EXTENSION };
