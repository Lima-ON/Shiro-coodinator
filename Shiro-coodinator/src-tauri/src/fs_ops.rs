use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::Manager;

use crate::plan::{
    self, AppliedMove, DryRunEntry, DryRunResult, ExecuteResult, MoveReq, OperationHistory, UndoResult,
};

/// Metadata for one file, returned to the frontend.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Epoch milliseconds (frontend contract).
    pub modified_at: u64,
}

fn file_info_for(path: &Path) -> Option<FileInfo> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Some(FileInfo {
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string_lossy().into_owned()),
        size: meta.len(),
        modified_at: modified,
    })
}

pub fn collect_file_info(paths: &[String]) -> Result<Vec<FileInfo>, String> {
    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        if let Some(info) = file_info_for(Path::new(p)) {
            out.push(info);
        }
    }
    Ok(out)
}

/// Path of the persisted undo history file (inside the app data dir).
pub fn history_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("データディレクトリの取得に失敗しました: {e}"))?;
    Ok(dir.join("last-operation.json"))
}

/// EXDEV (Unix) / ERROR_NOT_SAME_DEVICE (Windows): rename across volumes.
fn is_cross_device(e: &std::io::Error) -> bool {
    #[cfg(unix)]
    {
        e.raw_os_error() == Some(18)
    }
    #[cfg(windows)]
    {
        e.raw_os_error() == Some(17)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = e;
        false
    }
}

/// Move a file; falls back to copy + delete across volumes.
/// Callers must already have verified that `dst` does not exist.
fn move_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    match std::fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(e) if is_cross_device(&e) => {
            std::fs::copy(src, dst)?;
            std::fs::remove_file(src)
        }
        Err(e) => Err(e),
    }
}

/// STEP 5 dry run: validate every move, never touch the filesystem.
/// Destinations claimed earlier in the batch are reserved, so duplicates are
/// reported exactly as the real run would resolve them.
pub fn run_dry_run(requests: &[MoveReq]) -> DryRunResult {
    let mut entries = Vec::with_capacity(requests.len());
    let mut ready = true;
    let mut reserved: HashSet<PathBuf> = HashSet::new();
    for req in requests {
        let source = PathBuf::from(&req.source);
        let (kind, dest_str, note) =
            match plan::resolve_destination(&source, &req.destination, req.rename, &reserved) {
                Ok(dest) => match plan::validate_move(&source, &dest) {
                    Ok(()) => {
                        let s = dest.to_string_lossy().into_owned();
                        reserved.insert(dest);
                        ("ok", s, None)
                    }
                    Err(note) => {
                        ready = false;
                        ("conflict", dest.to_string_lossy().into_owned(), Some(note))
                    }
                },
                Err(note) => {
                    ready = false;
                    ("conflict", req.destination.clone(), Some(note))
                }
            };
        entries.push(DryRunEntry {
            kind,
            source_path: req.source.clone(),
            destination_path: dest_str,
            note,
        });
    }
    DryRunResult { entries, ready }
}

/// Apply moves one by one. On failure the individual move is recorded as an
/// error and processing continues; successfully applied moves are recorded so
/// Undo can restore them. History is persisted only when something moved.
/// A failure to save history does not hide the result: it becomes `warning`.
pub fn run_execute(requests: &[MoveReq], history_file: &Path) -> Result<ExecuteResult, String> {
    let mut all_items: Vec<AppliedMove> = Vec::with_capacity(requests.len());
    let mut ok_moves: Vec<AppliedMove> = Vec::new();
    let no_reservations: HashSet<PathBuf> = HashSet::new();

    for req in requests {
        let source = PathBuf::from(&req.source);
        let outcome = plan::resolve_destination(&source, &req.destination, req.rename, &no_reservations)
            .and_then(|dest| {
                plan::validate_move(&source, &dest)?;
                if let Some(parent) = dest.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|e| format!("出力先ディレクトリの作成に失敗しました: {e}"))?;
                }
                move_file(&source, &dest).map_err(|e| format!("移動に失敗しました: {e}"))?;
                Ok::<_, String>(dest)
            });
        let item = match outcome {
            Ok(dest) => AppliedMove {
                source_path: req.source.clone(),
                destination_path: dest.to_string_lossy().into_owned(),
                ok: true,
                error: None,
            },
            Err(error) => AppliedMove {
                source_path: req.source.clone(),
                destination_path: req.destination.clone(),
                ok: false,
                error: Some(error),
            },
        };
        if item.ok {
            ok_moves.push(item.clone());
        }
        all_items.push(item);
    }

    let succeeded = all_items.iter().filter(|m| m.ok).count() as u32;
    let failed = all_items.len() as u32 - succeeded;

    let (history, warning) = if succeeded > 0 {
        let history = OperationHistory {
            moves: ok_moves,
            executed_at: now_millis(),
        };
        let warning = plan::save_history(history_file, &history)
            .err()
            .map(|e| format!("移動は完了しましたが、Undo用の履歴を保存できませんでした: {e}"));
        (history, warning)
    } else {
        (OperationHistory { moves: vec![], executed_at: 0 }, None)
    };

    Ok(ExecuteResult {
        succeeded,
        failed,
        items: all_items,
        history,
        warning,
    })
}

/// Restore one file. Never overwrites anything.
fn restore_one(current: &Path, original: &Path) -> Result<(), String> {
    if current.exists() && !original.exists() {
        if let Some(parent) = original.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("元のフォルダの作成に失敗しました: {e}"))?;
        }
        move_file(current, original).map_err(|e| format!("復元に失敗しました: {e}"))
    } else if current.exists() && original.exists() {
        Err("復元先にも同名のファイルが存在するため、安全に停止しました".to_string())
    } else {
        Err("復元対象のファイルが見つかりません".to_string())
    }
}

/// Undo the persisted operation. Restores files in reverse order and stops at
/// the first problem (aborted=true) without touching the remaining files.
/// Already-restored moves are removed from the history so a retry only
/// handles what is left (spec section 3.5 / test 9 & 10).
pub fn run_undo(history_file: &Path) -> Result<UndoResult, String> {
    let history = plan::load_history(history_file)?;
    let Some(history) = history else {
        return Err("Undo 可能な履歴がありません".to_string());
    };
    let mut items: Vec<AppliedMove> = Vec::with_capacity(history.moves.len());
    let mut succeeded = 0u32;
    let mut failed = 0u32;
    let mut aborted = false;

    for mv in history.moves.iter().rev() {
        let current = PathBuf::from(&mv.destination_path);
        let original = PathBuf::from(&mv.source_path);
        let res = restore_one(&current, &original);
        items.push(AppliedMove {
            source_path: mv.destination_path.clone(),
            destination_path: mv.source_path.clone(),
            ok: res.is_ok(),
            error: res.as_ref().err().cloned(),
        });
        if res.is_ok() {
            succeeded += 1;
        } else {
            failed += 1;
            aborted = true;
            break;
        }
    }

    if !aborted {
        let _ = std::fs::remove_file(history_file);
    } else if succeeded > 0 {
        // Restored moves are the last `succeeded` entries; keep the rest.
        let remaining = history.moves.len() - succeeded as usize;
        let rest = OperationHistory {
            moves: history.moves[..remaining].to_vec(),
            executed_at: history.executed_at,
        };
        plan::save_history(history_file, &rest)?;
    }
    Ok(UndoResult { succeeded, failed, items, aborted })
}

fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
