/** Installer-style wizard shell with progress indicator (spec section 7). */
import type { ReactNode } from "react";
import type { AppState } from "../state/types";

const STEP_LABELS = ["ファイル投入", "フォルダ編集", "内容確認", "オプション", "実行"];

interface WizardProps {
  state: AppState;
  onBack: () => void;
  onNext: () => void;
  nextDisabled: boolean;
  backDisabled?: boolean;
  children: ReactNode;
}

export function Wizard({ state, onBack, onNext, nextDisabled, backDisabled, children }: WizardProps) {
  return (
    <div className="wizard">
      <header className="wizard-header">
        <h1>ファイル整理ウィザード</h1>
        <ol className="progress">
          {STEP_LABELS.map((label, i) => {
            const step = (i + 1) as AppState["step"];
            const cls = step === state.step ? "current" : step < state.step ? "done" : "todo";
            return (
              <li key={step} className={`progress-step ${cls}`} aria-current={step === state.step ? "step" : undefined}>
                <span className="progress-dot">{i + 1}</span>
                <span className="progress-label">{label}</span>
              </li>
            );
          })}
        </ol>
      </header>
      <main className="wizard-body">{children}</main>
      {state.error && <div className="error-banner" role="alert">{state.error}</div>}
      <footer className="wizard-footer">
        <button type="button" onClick={onBack} disabled={state.step === 1 || backDisabled}>戻る</button>
        <button type="button" className="primary" onClick={onNext} disabled={nextDisabled}>
          {state.step === 5 ? "完了（最初に戻る）" : "次へ"}
        </button>
      </footer>
    </div>
  );
}
