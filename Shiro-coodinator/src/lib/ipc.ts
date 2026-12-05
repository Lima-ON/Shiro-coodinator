/**
 * Thin typed wrapper around Tauri IPC. All filesystem work goes through Rust
 * (spec section 6); the frontend never touches node fs.
 */
import { invoke } from "@tauri-apps/api/core";
import type { DryRunResult, ExecuteResult, IpcMoveReq, UndoResult } from "../state/types";

export interface FsFileInfo {
  path: string;
  name: string;
  size: number;
  /** Epoch milliseconds. */
  modifiedAt: number;
}

/** Resolve dropped/selected files to metadata via Rust. Non-files are skipped. */
export function getFileInfo(paths: string[]): Promise<FsFileInfo[]> {
  return invoke<FsFileInfo[]>("get_file_info", { paths });
}

/** Compute the move plan without touching the filesystem. */
export function dryRun(requests: IpcMoveReq[]): Promise<DryRunResult> {
  return invoke<DryRunResult>("dry_run", { requests });
}

/** Execute moves, persist operation history, return per-file results. */
export function executeMoves(requests: IpcMoveReq[]): Promise<ExecuteResult> {
  return invoke<ExecuteResult>("execute_moves", { requests });
}

/** Undo the most recent operation from persisted history. */
export function undoLastOperation(): Promise<UndoResult> {
  return invoke<UndoResult>("undo_last_operation");
}

/** Open the native file picker (multiple selection). */
export async function pickFiles(): Promise<string[]> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const result = await open({ multiple: true, directory: false });
  return Array.isArray(result) ? result : result ? [result] : [];
}

/** Open the native folder picker. Returns null when cancelled. */
export async function pickFolder(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const result = await open({ multiple: false, directory: true });
  return typeof result === "string" ? result : null;
}

export interface DropHandlers {
  /** true while files are dragged over the window, false on leave/drop. */
  onHover?: (hovering: boolean) => void;
  onDrop: (paths: string[]) => void;
}

/** Subscribe to the OS-level drag&drop events of the webview. */
export async function onDropFiles(h: DropHandlers): Promise<() => void> {
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload;
    if (p.type === "enter" || p.type === "over") h.onHover?.(true);
    else if (p.type === "leave") h.onHover?.(false);
    else if (p.type === "drop") {
      h.onHover?.(false);
      h.onDrop(p.paths);
    }
  });
}
