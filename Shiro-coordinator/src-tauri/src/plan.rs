//! Pure planning logic for STEP 5 (dry run, move, undo).
//! Kept free of Tauri types so it can be unit-tested with a temp dir.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// One requested move. `rename` allows collision resolution with "name (n).ext".
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveReq {
    pub source: String,
    pub destination: String,
    pub rename: bool,
}

/// Outcome of one planned move (flat struct matching the frontend contract).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DryRunEntry {
    /// "ok" or "conflict".
    pub kind: &'static str,
    pub source_path: String,
    pub destination_path: String,
    /// Human-readable note when kind == "conflict".
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DryRunResult {
    pub entries: Vec<DryRunEntry>,
    /// true when every entry is "ok".
    pub ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedMove {
    pub source_path: String,
    pub destination_path: String,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteResult {
    pub succeeded: u32,
    pub failed: u32,
    pub items: Vec<AppliedMove>,
    pub history: OperationHistory,
    /// Set when the moves succeeded but the undo history could not be saved.
    pub warning: Option<String>,
}

/// Persisted undo history.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationHistory {
    /// Ordered applied moves; undo replays in reverse.
    pub moves: Vec<AppliedMove>,
    pub executed_at: u64,
}

/// For undo items: `source_path` = current location, `destination_path` = restore target.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    pub succeeded: u32,
    pub failed: u32,
    pub items: Vec<AppliedMove>,
    /// true when undo stopped safely because a target was occupied.
    pub aborted: bool,
}

/// Resolve the final destination for a move request.
///
/// Rules (spec sections 3.5 and 6):
/// - Moving a file onto itself is an error (never turned into "name (1)").
/// - Never overwrite: if the destination exists (or is already reserved by an
///   earlier entry of the same batch) and `rename` is false -> error.
/// - If `rename` is true, pick "name (n).ext" with the smallest free n >= 1.
/// - Relative destinations are resolved against the source's parent directory.
///
/// `reserved` holds destinations already claimed in this batch (dry run only;
/// pass an empty set when really moving, because the filesystem is then the truth).
pub fn resolve_destination(
    source: &Path,
    destination: &str,
    rename: bool,
    reserved: &HashSet<PathBuf>,
) -> Result<PathBuf, String> {
    let dest = if Path::new(destination).is_absolute() {
        PathBuf::from(destination)
    } else {
        source
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(destination)
    };
    if dest == source {
        return Err("移動元と移動先が同じです".to_string());
    }
    // symlink_metadata also sees dangling symlinks, which exists() would miss.
    let taken = |p: &Path| p.symlink_metadata().is_ok() || reserved.contains(p);
    if !taken(&dest) {
        return Ok(dest);
    }
    if !rename {
        return Err(format!(
            "移動先に同名のファイルが存在します: {}",
            dest.display()
        ));
    }
    let stem = dest
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "無効なファイル名です".to_string())?;
    let ext = dest
        .extension()
        .and_then(|s| s.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    for n in 1u32.. {
        let candidate = dest.with_file_name(format!("{stem} ({n}){ext}"));
        if candidate != source && !taken(&candidate) {
            return Ok(candidate);
        }
    }
    unreachable!("u32 space exhausted")
}

/// Validate one move without touching the filesystem.
pub fn validate_move(source: &Path, destination: &Path) -> Result<(), String> {
    if !source.exists() {
        return Err(format!("移動元が存在しません: {}", source.display()));
    }
    if !source.is_file() {
        return Err(format!("移動元がファイルではありません: {}", source.display()));
    }
    if source == destination {
        return Err("移動元と移動先が同じです".to_string());
    }
    if destination.symlink_metadata().is_ok() {
        return Err(format!("移動先に同名のファイルが存在します: {}", destination.display()));
    }
    Ok(())
}

/// Load the persisted operation history (if any).
pub fn load_history(path: &Path) -> Result<Option<OperationHistory>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("履歴の読み込みに失敗しました: {e}"))?;
    let history: OperationHistory = serde_json::from_str(&text)
        .map_err(|e| format!("履歴の解析に失敗しました: {e}"))?;
    Ok(Some(history))
}

/// Persist the operation history for a later Undo.
pub fn save_history(path: &Path, history: &OperationHistory) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("履歴ディレクトリの作成に失敗しました: {e}"))?;
    }
    let text = serde_json::to_string_pretty(history)
        .map_err(|e| format!("履歴のシリアライズに失敗しました: {e}"))?;
    std::fs::write(path, text)
        .map_err(|e| format!("履歴の保存に失敗しました: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmpdir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fo-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn none() -> HashSet<PathBuf> {
        HashSet::new()
    }

    #[test]
    fn test_8_no_overwrite_when_rename_disabled() {
        let dir = tmpdir("overwrite");
        let src = dir.join("a.txt");
        let dst = dir.join("b.txt");
        fs::write(&src, "x").unwrap();
        fs::write(&dst, "y").unwrap();
        let err = resolve_destination(&src, dst.to_str().unwrap(), false, &none()).unwrap_err();
        assert!(err.contains("同名"));
        assert_eq!(fs::read_to_string(&dst).unwrap(), "y");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn test_8_rename_picks_first_free_number() {
        let dir = tmpdir("rename");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        let dst1 = dir.join("b.txt");
        let dst2 = dir.join("b (1).txt");
        fs::write(&dst1, "y").unwrap();
        fs::write(&dst2, "z").unwrap();
        let got = resolve_destination(&src, dst1.to_str().unwrap(), true, &none()).unwrap();
        assert_eq!(got, dir.join("b (2).txt"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reserved_destinations_are_treated_as_taken() {
        let dir = tmpdir("reserved");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        let target = dir.join("out/b.txt");
        let mut reserved = HashSet::new();
        reserved.insert(target.clone());
        let err = resolve_destination(&src, target.to_str().unwrap(), false, &reserved).unwrap_err();
        assert!(err.contains("同名"));
        let got = resolve_destination(&src, target.to_str().unwrap(), true, &reserved).unwrap();
        assert_eq!(got, dir.join("out/b (1).txt"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn same_path_is_rejected_even_with_rename() {
        let dir = tmpdir("samepath");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        let err = resolve_destination(&src, src.to_str().unwrap(), true, &none()).unwrap_err();
        assert!(err.contains("同じ"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn relative_destination_resolves_against_source_parent() {
        let dir = tmpdir("relative");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        let got = resolve_destination(&src, "imgs/a.txt", false, &none()).unwrap();
        assert_eq!(got, dir.join("imgs/a.txt"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn validate_move_rejects_missing_and_identical() {
        let dir = tmpdir("validate");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        assert!(validate_move(&src, &src).is_err());
        assert!(validate_move(&dir.join("missing.txt"), &dir.join("b.txt")).is_err());
        assert!(validate_move(&src, &dir.join("b.txt")).is_ok());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn history_roundtrip_and_missing_file() {
        let dir = tmpdir("history");
        let path = dir.join("sub/last-operation.json");
        assert!(load_history(&path).unwrap().is_none());
        let history = OperationHistory {
            moves: vec![AppliedMove {
                source_path: "a".into(),
                destination_path: "b".into(),
                ok: true,
                error: None,
            }],
            executed_at: 42,
        };
        save_history(&path, &history).unwrap();
        let loaded = load_history(&path).unwrap().unwrap();
        assert_eq!(loaded.executed_at, 42);
        assert_eq!(loaded.moves[0].destination_path, "b");
        fs::remove_dir_all(&dir).unwrap();
    }
}
