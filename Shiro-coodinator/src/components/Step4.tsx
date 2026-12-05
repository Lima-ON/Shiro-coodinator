/** STEP 4: options — numbering prefix, duplicate resolution, output dir. */
import type { Dispatch } from "react";
import type { AppState } from "../state/types";
import type { Action } from "../state/reducer";
import { isAbsolutePath } from "../lib/buildPlan";
import { pickFolder } from "../lib/ipc";

interface Step4Props {
  state: AppState;
  dispatch: Dispatch<Action>;
}

export function Step4({ state, dispatch }: Step4Props) {
  const o = state.options;
  const invalidDir = o.outputDir !== null && !isAbsolutePath(o.outputDir.trim());

  async function chooseFolder() {
    try {
      const dir = await pickFolder();
      if (dir) dispatch({ type: "SET_OPTIONS", options: { outputDir: dir } });
    } catch (e) {
      dispatch({ type: "SET_ERROR", error: String(e) });
    }
  }

  return (
    <section>
      <h2>オプション設定</h2>
      <label className="option-row">
        <input
          type="checkbox"
          checked={o.numberingPrefix}
          onChange={(e) => dispatch({ type: "SET_OPTIONS", options: { numberingPrefix: e.target.checked } })}
        />
        連番プレフィックスを付与する（例: 001_写真.jpg。フォルダごとにファイル名順）
      </label>
      <label className="option-row">
        <input
          type="checkbox"
          checked={o.resolveDuplicates}
          onChange={(e) => dispatch({ type: "SET_OPTIONS", options: { resolveDuplicates: e.target.checked } })}
        />
        同名ファイルが存在する場合、連番で回避する（上書きはしません）
      </label>
      <div className="option-row">
        <label htmlFor="outdir">出力先フォルダ（省略時は元の親フォルダ）</label>
        <div className="path-row">
          <input
            id="outdir"
            type="text"
            value={o.outputDir ?? ""}
            placeholder="絶対パス（例: /Users/me/整理済み）"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => dispatch({ type: "SET_OPTIONS", options: { outputDir: e.target.value.length > 0 ? e.target.value : null } })}
          />
          <button type="button" onClick={chooseFolder}>選択…</button>
        </div>
        {invalidDir && <p className="field-error">出力先は絶対パスで指定してください。</p>}
      </div>
      <p className="hint">
        どちらのオプションも、既存ファイルを上書きすることはありません。同名ファイルがあり
        「連番で回避」がオフの場合は、ドライランで競合として表示され、実行できません。
      </p>
    </section>
  );
}
