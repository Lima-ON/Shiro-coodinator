/** STEP 1: drop files, auto-extract extensions, show per-extension counts. */
import { useEffect, useState } from "react";
import type { Dispatch } from "react";
import type { AppState } from "../state/types";
import { extensionLabel } from "../lib/extension";
import { getFileInfo, onDropFiles, pickFiles } from "../lib/ipc";
import type { Action } from "../state/reducer";

interface Step1Props {
  state: AppState;
  dispatch: Dispatch<Action>;
}

export function Step1({ state, dispatch }: Step1Props) {
  const [dropping, setDropping] = useState(false);

  async function ingest(paths: string[]) {
    if (paths.length === 0) return;
    try {
      const infos = await getFileInfo(paths);
      dispatch({
        type: "ADD_FILES",
        files: infos.map((i) => ({ path: i.path, name: i.name, size: i.size, modifiedAt: i.modifiedAt })),
      });
      if (infos.length < paths.length) {
        dispatch({
          type: "SET_ERROR",
          error: `${paths.length - infos.length} 件はファイルではない（または読めない）ためスキップしました`,
        });
      }
    } catch (e) {
      dispatch({ type: "SET_ERROR", error: `ファイル情報の取得に失敗しました: ${String(e)}` });
    }
  }

  // OS drag&drop is delivered by Tauri (the webview never sees HTML5 drop events).
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    onDropFiles({ onHover: setDropping, onDrop: (paths) => void ingest(paths) })
      .then((fn) => {
        if (cancelled) fn(); // unmounted (e.g. StrictMode) before registration finished
        else unlisten = fn;
      })
      .catch(() => { /* not running inside Tauri: the picker still works */ });
    return () => {
      cancelled = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = () =>
    pickFiles()
      .then(ingest)
      .catch((err) => dispatch({ type: "SET_ERROR", error: String(err) }));

  const counts = new Map<string, number>();
  for (const f of state.files) counts.set(f.extension, (counts.get(f.extension) ?? 0) + 1);

  return (
    <section>
      <h2>整理するファイルを投入してください</h2>
      <div
        className={`drop-zone ${dropping ? "active" : ""}`}
        role="button"
        tabIndex={0}
        onClick={pick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void pick();
          }
        }}
      >
        ファイルをドラッグ＆ドロップ
        <br />またはクリックして選択
      </div>
      {counts.size > 0 && (
        <ul className="extension-counts">
          {[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([ext, n]) => (
            <li key={ext}><span className="tag">{extensionLabel(ext)}</span> {n} 件</li>
          ))}
        </ul>
      )}
      {state.files.length > 0 && (
        <ul className="file-list small">
          {state.files.map((f) => (
            <li key={f.path}>
              <span>{f.name}</span>
              <button type="button" onClick={() => dispatch({ type: "REMOVE_FILE", path: f.path })} aria-label={`${f.name} を削除`}>×</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
