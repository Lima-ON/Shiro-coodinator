//! Filesystem access is centralized here (spec section 6).
//! The frontend never touches the filesystem directly.

pub mod fs_ops;
pub mod plan;

use fs_ops::FileInfo;
use plan::MoveReq;

/// Return metadata for the given absolute paths.
/// Paths that cannot be stat-ed are skipped; the rest are returned in order.
#[tauri::command]
fn get_file_info(paths: Vec<String>) -> Result<Vec<FileInfo>, String> {
    fs_ops::collect_file_info(&paths)
}

/// STEP 5: compute the move plan without touching the filesystem.
#[tauri::command]
fn dry_run(requests: Vec<MoveReq>) -> Result<plan::DryRunResult, String> {
    Ok(fs_ops::run_dry_run(&requests))
}

/// STEP 5: apply moves, persist undo history, return per-file results.
#[tauri::command]
fn execute_moves(app: tauri::AppHandle, requests: Vec<MoveReq>) -> Result<plan::ExecuteResult, String> {
    let history_file = fs_ops::history_path(&app)?;
    fs_ops::run_execute(&requests, &history_file)
}

/// STEP 5: undo the most recent persisted operation.
#[tauri::command]
fn undo_last_operation(app: tauri::AppHandle) -> Result<plan::UndoResult, String> {
    let history_file = fs_ops::history_path(&app)?;
    fs_ops::run_undo(&history_file)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_file_info,
            dry_run,
            execute_moves,
            undo_last_operation
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::plan;
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn tmpdir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fo-lib-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn req(src: &PathBuf, dest: &PathBuf, rename: bool) -> MoveReq {
        MoveReq {
            source: src.to_str().unwrap().to_string(),
            destination: dest.to_str().unwrap().to_string(),
            rename,
        }
    }

    #[test]
    fn test_7_dry_run_does_not_modify_files() {
        let dir = tmpdir("dryrun");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        let reqs = vec![MoveReq {
            source: src.to_str().unwrap().to_string(),
            destination: "sub/a.txt".to_string(),
            rename: false,
        }];
        let result = fs_ops::run_dry_run(&reqs);
        assert!(result.ready);
        assert!(!dir.join("sub").exists());
        assert!(src.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn dry_run_detects_same_destination_in_batch() {
        let dir = tmpdir("dryrun-dup");
        fs::create_dir_all(dir.join("a")).unwrap();
        fs::create_dir_all(dir.join("b")).unwrap();
        let a = dir.join("a/x.txt");
        let b = dir.join("b/x.txt");
        fs::write(&a, "1").unwrap();
        fs::write(&b, "2").unwrap();
        let out = dir.join("out/x.txt");

        // rename=false: the second one must be reported as a conflict.
        let r = fs_ops::run_dry_run(&[req(&a, &out, false), req(&b, &out, false)]);
        assert!(!r.ready);
        assert_eq!(r.entries[0].kind, "ok");
        assert_eq!(r.entries[1].kind, "conflict");

        // rename=true: the dry run must show the same name the real run picks.
        let r = fs_ops::run_dry_run(&[req(&a, &out, true), req(&b, &out, true)]);
        assert!(r.ready);
        assert_eq!(PathBuf::from(&r.entries[1].destination_path), dir.join("out/x (1).txt"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn test_9_undo_restores_files() {
        let dir = tmpdir("undo");
        let history_file = dir.join("last-operation.json");
        let src = dir.join("a.txt");
        let dest_dir = dir.join("imgs");
        fs::write(&src, "x").unwrap();

        let reqs = vec![req(&src, &dest_dir.join("a.txt"), false)];
        let exec = fs_ops::run_execute(&reqs, &history_file).unwrap();
        assert_eq!(exec.succeeded, 1);
        assert!(exec.warning.is_none());
        assert!(!src.exists());
        assert!(dest_dir.join("a.txt").exists());

        let undo = fs_ops::run_undo(&history_file).unwrap();
        assert_eq!(undo.succeeded, 1);
        assert!(!undo.aborted);
        assert!(src.exists());
        assert_eq!(fs::read_to_string(&src).unwrap(), "x");
        assert!(!history_file.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn test_9_undo_aborts_safely_on_occupied_target() {
        let dir = tmpdir("undo-abort");
        let history_file = dir.join("last-operation.json");
        let src = dir.join("a.txt");
        let dest = dir.join("imgs/a.txt");
        fs::write(&src, "x").unwrap();

        fs_ops::run_execute(&[req(&src, &dest, false)], &history_file).unwrap();
        fs::write(&src, "new").unwrap();

        let undo = fs_ops::run_undo(&history_file).unwrap();
        assert!(undo.aborted);
        assert_eq!(undo.succeeded, 0);
        assert_eq!(fs::read_to_string(&src).unwrap(), "new");
        assert!(dest.exists());
        assert!(history_file.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn test_9_undo_partial_keeps_remaining_history() {
        let dir = tmpdir("undo-partial");
        let history_file = dir.join("last-operation.json");
        let a = dir.join("a.txt");
        let b = dir.join("b.txt");
        fs::write(&a, "a").unwrap();
        fs::write(&b, "b").unwrap();

        let reqs = vec![
            req(&a, &dir.join("x/a.txt"), false),
            req(&b, &dir.join("x/b.txt"), false),
        ];
        fs_ops::run_execute(&reqs, &history_file).unwrap();

        // Undo runs in reverse: b is restored first, then it stops at a.
        fs::write(&a, "occupied").unwrap();
        let undo = fs_ops::run_undo(&history_file).unwrap();
        assert!(undo.aborted);
        assert_eq!(undo.succeeded, 1);
        assert_eq!(undo.items.len(), 2); // nothing after the stop is touched
        assert!(b.exists());
        assert_eq!(fs::read_to_string(&a).unwrap(), "occupied");
        assert!(dir.join("x/a.txt").exists());

        let rest = plan::load_history(&history_file).unwrap().unwrap();
        assert_eq!(rest.moves.len(), 1);
        assert!(rest.moves[0].destination_path.ends_with("a.txt"));

        // Resolve the conflict and retry: only a is left to restore.
        fs::remove_file(&a).unwrap();
        let retry = fs_ops::run_undo(&history_file).unwrap();
        assert!(!retry.aborted);
        assert_eq!(retry.succeeded, 1);
        assert_eq!(fs::read_to_string(&a).unwrap(), "a");
        assert!(!history_file.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn test_10_error_does_not_break_integrity() {
        let dir = tmpdir("integrity");
        let history_file = dir.join("last-operation.json");
        let src = dir.join("a.txt");
        fs::write(&src, "x").unwrap();
        let reqs = vec![
            req(&src, &dir.join("b.txt"), false),
            req(&dir.join("missing.txt"), &dir.join("c.txt"), false),
        ];
        let exec = fs_ops::run_execute(&reqs, &history_file).unwrap();
        assert_eq!(exec.succeeded, 1);
        assert_eq!(exec.failed, 1);
        assert!(!exec.items[1].ok);
        assert!(exec.items[1].error.is_some());
        assert!(dir.join("b.txt").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
