/** Shared domain types (frontend). Mirrors src-tauri types where relevant. */

/** Extension label used for files without an extension. */
export const NO_EXTENSION = "その他";

export interface DroppedFile {
  /** Absolute path (as provided by the OS dialog / drag-drop). */
  path: string;
  name: string;
  /** Lowercase extension without dot, or "その他" when absent. ".JPG" == ".jpg". */
  extension: string;
  size: number;
  /** Epoch milliseconds. */
  modifiedAt: number;
}

export interface FolderGroup {
  id: string;
  name: string;
  /** Extensions assigned to this folder. An extension belongs to at most one folder. */
  extensions: string[];
}

export type SortField = "name" | "size" | "modifiedAt";
export type SortDir = "asc" | "desc";

export interface PreviewItem {
  file: DroppedFile;
  folderId: string;
  folderName: string;
}

export interface WizardOptions {
  /** Prepend a zero-padded counter ("001_" style, at least 3 digits) to moved files. */
  numberingPrefix: boolean;
  /** Resolve same-name collisions with "name (n).ext" instead of failing. */
  resolveDuplicates: boolean;
  /** Optional absolute output root folder; defaults to keeping the original parent. */
  outputDir: string | null;
}

/** Frontend-side plan entry (before it is sent to Rust). */
export interface MoveRequest {
  sourcePath: string;
  destinationPath: string;
}

/** Payload of the Rust `MoveReq` struct. */
export interface IpcMoveReq {
  source: string;
  destination: string;
  rename: boolean;
}

/**
 * Result of one applied move.
 * Execute: sourcePath = original location, destinationPath = new location.
 */
export interface ExecuteItemResult {
  sourcePath: string;
  destinationPath: string;
  ok: boolean;
  error: string | null;
}

export interface OperationRecord {
  /** Ordered applied moves; undo replays this in reverse. */
  moves: ExecuteItemResult[];
  executedAt: number;
}

export type DryRunEntry =
  | { kind: "ok"; sourcePath: string; destinationPath: string }
  | { kind: "conflict"; sourcePath: string; destinationPath: string; note: string };

export interface DryRunResult {
  entries: DryRunEntry[];
  /** true when every entry is "ok" (safe to execute). */
  ready: boolean;
}

export interface ExecuteResult {
  succeeded: number;
  failed: number;
  items: ExecuteItemResult[];
  history: OperationRecord;
  /** Set when the moves succeeded but the undo history could not be saved. */
  warning: string | null;
}

/** Undo item: sourcePath = current location, destinationPath = restore target. */
export type UndoItemResult = ExecuteItemResult;

export interface UndoResult {
  succeeded: number;
  failed: number;
  items: UndoItemResult[];
  /** true when undo stopped safely (a restore target was occupied or missing). */
  aborted: boolean;
}

export interface AppState {
  step: 1 | 2 | 3 | 4 | 5;
  files: DroppedFile[];
  groups: FolderGroup[];
  options: WizardOptions;
  history: OperationRecord | null;
  error: string | null;
}
