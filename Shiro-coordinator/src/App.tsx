import { useReducer } from "react";
import { initialState, reducer } from "./state/reducer";
import type { AppState } from "./state/types";
import { Wizard } from "./components/Wizard";
import { Step1 } from "./components/Step1";
import { Step2 } from "./components/Step2";
import { Step3 } from "./components/Step3";
import { Step4 } from "./components/Step4";
import { Step5 } from "./components/Step5";

type Step = AppState["step"];

function clampStep(n: number): Step {
  return Math.min(Math.max(n, 1), 5) as Step;
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);

  function goNext() {
    if (state.step === 5) {
      // "完了": start over with a clean state.
      dispatch({ type: "RESET" });
      return;
    }
    dispatch({ type: "SET_ERROR", error: null });
    dispatch({ type: "SET_STEP", step: clampStep(state.step + 1) });
  }

  function goBack() {
    dispatch({ type: "SET_ERROR", error: null });
    dispatch({ type: "SET_STEP", step: clampStep(state.step - 1) });
  }

  return (
    <Wizard
      state={state}
      onBack={goBack}
      onNext={goNext}
      nextDisabled={state.step === 1 && state.files.length === 0}
      // After a real run, going back would re-plan moves for files that are gone.
      // Undo (which clears the history) re-enables it.
      backDisabled={state.step === 5 && state.history !== null}
    >
      {state.step === 1 && <Step1 state={state} dispatch={dispatch} />}
      {state.step === 2 && <Step2 state={state} dispatch={dispatch} />}
      {state.step === 3 && <Step3 state={state} />}
      {state.step === 4 && <Step4 state={state} dispatch={dispatch} />}
      {state.step === 5 && <Step5 state={state} dispatch={dispatch} />}
    </Wizard>
  );
}
