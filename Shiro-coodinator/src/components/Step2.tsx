/** STEP 2: drag extension tags between folder boxes (dnd-kit). */
import { useRef, useState } from "react";
import type { Dispatch } from "react";
import { DndContext, useDraggable, useDroppable, DragOverlay, PointerSensor, KeyboardSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import type { AppState, FolderGroup } from "../state/types";
import { extensionLabel } from "../lib/extension";
import { UNASSIGNED_ID } from "../state/reducer";
import type { Action } from "../state/reducer";

interface Step2Props {
  state: AppState;
  dispatch: Dispatch<Action>;
}

interface DragData {
  folderId: string;
  ext: string;
}

/** Plain visual tag (also used inside DragOverlay, which must not be draggable). */
function TagView({ ext, className = "" }: { ext: string; className?: string }) {
  return <span className={`tag ${className}`}>{extensionLabel(ext)}</span>;
}

function ExtTag({ ext, folderId }: { ext: string; folderId: string }) {
  const data: DragData = { folderId, ext };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `${folderId}|${ext}`, data });
  return (
    <span
      ref={setNodeRef}
      className={`tag draggable ${isDragging ? "dragging" : ""}`}
      {...attributes}
      {...listeners}
    >
      {extensionLabel(ext)}
    </span>
  );
}

function FolderBox({ group, onRename, onDelete }: { group: FolderGroup; onRename: (name: string) => void; onDelete: () => void }) {
  const { isOver, setNodeRef } = useDroppable({ id: group.id });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(group.name);
  const finished = useRef(false); // Enter and the following blur must commit only once

  function startEdit() {
    setDraft(group.name);
    finished.current = false;
    setEditing(true);
  }

  function finish(save: boolean) {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    if (save && draft.trim() !== group.name) onRename(draft);
  }

  return (
    <div ref={setNodeRef} className={`folder-box ${isOver ? "drop-target" : ""}`}>
      <header>
        {editing ? (
          <form onSubmit={(e) => { e.preventDefault(); finish(true); }}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") finish(false); }}
              onBlur={() => finish(true)}
              aria-label="フォルダ名"
              autoFocus
            />
          </form>
        ) : (
          <h3 onDoubleClick={startEdit} title="ダブルクリックで編集">{group.name}</h3>
        )}
        <button type="button" onClick={onDelete} aria-label="フォルダ削除">×</button>
      </header>
      <div className="tag-area">
        {group.extensions.map((ext) => (
          <ExtTag key={ext} ext={ext} folderId={group.id} />
        ))}
        {group.extensions.length === 0 && <span className="hint">空のフォルダ（プレビュー非表示）</span>}
      </div>
    </div>
  );
}

export function Step2({ state, dispatch }: Step2Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor)
  );
  const [active, setActive] = useState<DragData | null>(null);
  const tray = useDroppable({ id: UNASSIGNED_ID });

  // Extensions present in files but owned by no folder (after deletes).
  const owned = new Set(state.groups.flatMap((g) => g.extensions));
  const unassigned = [...new Set(state.files.map((f) => f.extension))].filter((e) => !owned.has(e));

  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    const data = e.active.data.current as DragData | undefined;
    if (!e.over || !data) return;
    const toFolderId = String(e.over.id);
    if (data.folderId === toFolderId) return;
    dispatch({ type: "MOVE_EXTENSION", extension: data.ext, fromFolderId: data.folderId, toFolderId });
  }

  return (
    <section>
      <h2>フォルダグループを編集</h2>
      <p className="hint">拡張子タグをドラッグしてフォルダを移動します。フォルダ名はダブルクリックで編集できます。</p>
      <DndContext
        sensors={sensors}
        onDragStart={(e) => setActive((e.active.data.current as DragData | undefined) ?? null)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <div className="folder-grid">
          {state.groups.map((g) => (
            <FolderBox
              key={g.id}
              group={g}
              onRename={(name) => dispatch({ type: "RENAME_FOLDER", folderId: g.id, name })}
              onDelete={() => dispatch({ type: "DELETE_FOLDER", folderId: g.id })}
            />
          ))}
          <div
            ref={tray.setNodeRef}
            className={`folder-box unassigned ${tray.isOver ? "drop-target" : ""}`}
          >
            <header><h3>未割り当て（移動されません）</h3></header>
            <div className="tag-area">
              {unassigned.map((ext) => (
                <ExtTag key={ext} ext={ext} folderId={UNASSIGNED_ID} />
              ))}
              {unassigned.length === 0 && <span className="hint">ここへドロップすると移動対象から外せます</span>}
            </div>
          </div>
        </div>
        <DragOverlay>{active && <TagView ext={active.ext} className="draggable" />}</DragOverlay>
      </DndContext>
      <div className="new-folder-row">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem("name") as HTMLInputElement;
            dispatch({ type: "CREATE_FOLDER", name: input.value });
            input.value = "";
          }}
        >
          <input name="name" placeholder="新規フォルダ名" aria-label="新規フォルダ名" autoComplete="off" />
          <button type="submit">フォルダを追加</button>
        </form>
      </div>
    </section>
  );
}
