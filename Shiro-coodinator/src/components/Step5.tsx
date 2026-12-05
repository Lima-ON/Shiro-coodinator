/** STEP 5: dry run -> execute -> results + Undo. */
import { useState } from "react";
import type { Dispatch } from "react";
import type { AppState, DryRunResult, ExecuteResult, IpcMoveReq, UndoResult } from "../state/types";
import { buildMoveRequests, isAbsolutePath } from "../lib/buildPlan";
import { dryRun, executeMoves, undoLastOperation } from "../lib/ipc";
import type { Action } from "../state/reducer";

interface Step5Props {
  state: AppState;
  dispatch: Dispatch<Action>;
}

type Phase = "idle" | "dry-run" | "executed" | "undone";

export function Step5({ state, dispatch }: Step5Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [dry, setDry] = useState<DryRunResult | null>(null);
  const [result, setResult] = useState<ExecuteResult | null>(null);
  const [undo, setUndo] = useState<UndoResult | null>(null);
  const [busy, setBusy] = useState(false);

  const outDir = state.options.outputDir;
  const outDirInvalid = outDir !== null && !isAbsolutePath(outDir.trim());

  const requests: IpcMoveReq[] = buildMoveRequests(state).map((r) => ({
    source: r.sourcePath,
    destination: r.destinationPath,
    rename: state.options.resolveDuplicates,
  }));

  async function runDry() {
    setBusy(true);
    try {
      const res = await dryRun(requests);
      setDry(res);
      setPhase("dry-run");
    } catch (e) {
      dispatch({ type: "SET_ERROR", error: `ドライランに失敗しました: ${String(e)}` });
    } finally { setBusy(false); }
  }

  async function runExecute() {
    setBusy(true);
    try {
      const res = await executeMoves(requests);
      setResult(res);
      // An empty history (nothing moved) must not count as "undoable".
      if (res.succeeded > 0) dispatch({ type: "SET_HISTORY", history: res.history });
      setPhase("executed");
    } catch (e) {
      dispatch({ type: "SET_ERROR", error: `移動に失敗しました: ${String(e)}` });
    } finally { setBusy(false); }
  }

  async function runUndo() {
    setBusy(true);
    try {
      const res = await undoLastOperation();
      setUndo(res);
      // When aborted, Rust keeps the remaining history so the user can retry.
      if (!res.aborted) dispatch({ type: "SET_HISTORY", history: null });
      setPhase("undone");
    } catch (e) {
      dispatch({ type: "SET_ERROR", error: `Undoに失敗しました: ${String(e)}` });
    } finally { setBusy(false); }
  }

  return (
    <section>
      <h2>実行と結果</h2>
      {phase === "idle" && (
        <>
          {requests.length === 0 ? (
            <p className="hint">移動対象のファイルがありません。STEP 2 でフォルダへの割り当てを確認してください。</p>
          ) : (
            <p>ドライランで移動予定を確認してから実行してください。</p>
          )}
          {outDirInvalid && <p className="field-error">出力先が絶対パスではありません。STEP 4 で修正してください。</p>}
          <button type="button" className="primary" disabled={busy || requests.length === 0 || outDirInvalid} onClick={runDry}>
            ドライラン（{requests.length} 件）
          </button>
        </>
      )}
      {phase === "dry-run" && dry && (
        <>
          <h3>移動予定プレビュー</h3>
          <div className="table-scroll">
            <table>
              <thead><tr><th>移動元</th><th>移動先</th><th>状態</th></tr></thead>
              <tbody>
                {dry.entries.map((e, i) => (
                  <tr key={i} className={e.kind === "ok" ? "" : "conflict"}>
                    <td>{e.sourcePath}</td>
                    <td>{e.destinationPath}</td>
                    <td>{e.kind === "ok" ? "OK" : `競合: ${e.note}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button type="button" disabled={busy} onClick={runDry}>再チェック</button>
            <button type="button" className="primary" disabled={busy || !dry.ready} onClick={runExecute}>
              {dry.ready ? "この内容で実行" : "競合を解消してください"}
            </button>
          </div>
        </>
      )}
      {phase === "executed" && result && (
        <>
          <h3>実行結果</h3>
          <p>成功: {result.succeeded} 件 ／ エラー: {result.failed} 件</p>
          {result.warning && <p className="field-error">{result.warning}</p>}
          <ul className="result-list">
            {result.items.map((it, i) => (
              <li key={i} className={it.ok ? "ok" : "error"}>
                {it.ok ? "✓" : "✗"} {it.sourcePath} → {it.destinationPath}
                {it.error && <em> {it.error}</em>}
              </li>
            ))}
          </ul>
          <div className="actions">
            {result.succeeded > 0 && (
              <button type="button" disabled={busy} onClick={runUndo}>Undo（元に戻す）</button>
            )}
            {result.succeeded === 0 && (
              <button type="button" onClick={() => setPhase("idle")}>やり直し</button>
            )}
          </div>
        </>
      )}
      {phase === "undone" && undo && (
        <>
          <h3>Undo結果</h3>
          <p>復元: {undo.succeeded} 件 ／ 失敗: {undo.failed} 件{undo.aborted && "（安全に停止しました）"}</p>
          <ul className="result-list">
            {undo.items.map((it, i) => (
              <li key={i} className={it.ok ? "ok" : "error"}>
                {it.ok ? "✓" : "✗"} {it.sourcePath} → {it.destinationPath}
                {it.error && <em> {it.error}</em>}
              </li>
            ))}
          </ul>
          {undo.aborted ? (
            <>
              <p className="hint">復元先のファイルを移動または削除してから、再試行してください。</p>
              <div className="actions">
                <button type="button" disabled={busy} onClick={runUndo}>再試行</button>
              </div>
            </>
          ) : (
            <p className="hint">元に戻しました。「戻る」で内容を調整できます。</p>
          )}
        </>
      )}
    </section>
  );
}
