/**
 * Single application state store (spec section 5).
 * All components consume AppState via useReducer; no component-local
 * copies of files/groups. The preview is derived (see lib/buildPlan.ts).
 */
import type { AppState, DroppedFile, FolderGroup } from "./types";
import { NO_EXTENSION } from "./types";
import { normalizeExtension } from "../lib/extension";
import { validateFolderName } from "../lib/folderName";

/** Sentinel folder id for the "unassigned" tray. Never persisted as a real folder. */
export const UNASSIGNED_ID = "__unassigned__";

export const initialState: AppState = {
  step: 1,
  files: [],
  groups: [],
  options: { numberingPrefix: false, resolveDuplicates: false, outputDir: null },
  history: null,
  error: null,
};

export type Action =
  | { type: "ADD_FILES"; files: Array<Pick<DroppedFile, "path" | "size" | "modifiedAt"> & { name?: string }> }
  | { type: "REMOVE_FILE"; path: string }
  | { type: "MOVE_EXTENSION"; extension: string; fromFolderId: string; toFolderId: string }
  | { type: "CREATE_FOLDER"; name: string }
  | { type: "RENAME_FOLDER"; folderId: string; name: string }
  | { type: "DELETE_FOLDER"; folderId: string }
  | { type: "SET_STEP"; step: AppState["step"] }
  | { type: "SET_OPTIONS"; options: Partial<AppState["options"]> }
  | { type: "SET_HISTORY"; history: AppState["history"] }
  | { type: "SET_ERROR"; error: string | null }
  | { type: "RESET" };

let folderSeq = 0;
function nextFolderId(): string {
  folderSeq += 1;
  return `folder-${Date.now().toString(36)}-${folderSeq}`;
}

/** Folder names collide case-insensitively (Windows / macOS default). */
function nameTaken(groups: FolderGroup[], name: string, exceptId?: string): boolean {
  const lower = name.toLowerCase();
  return groups.some((g) => g.id !== exceptId && g.name.toLowerCase() === lower);
}

function uniqueGroupName(groups: FolderGroup[], base: string): string {
  if (!nameTaken(groups, base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!nameTaken(groups, candidate)) return candidate;
  }
}

/** Create one independent group per extension (no dictionary classification). */
function ensureGroupsForExtensions(groups: FolderGroup[], extensions: string[]): FolderGroup[] {
  let next = groups;
  for (const ext of extensions) {
    const exists = next.some((g) => g.extensions.includes(ext));
    if (!exists) {
      const base = ext === NO_EXTENSION ? "その他パッケージ" : `.${ext} パッケージ`;
      next = [...next, { id: nextFolderId(), name: uniqueGroupName(next, base), extensions: [ext] }];
    }
  }
  return next;
}

/** Which folder currently owns an extension (excluding the unassigned tray). */
export function ownerOf(groups: FolderGroup[], extension: string): FolderGroup | null {
  return groups.find((g) => g.extensions.includes(extension)) ?? null;
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "ADD_FILES": {
      // Deduplicate by absolute path; keep first registration.
      const seen = new Set(state.files.map((f) => f.path));
      const incoming: DroppedFile[] = [];
      for (const f of action.files) {
        if (seen.has(f.path)) continue;
        seen.add(f.path);
        const name = f.name ?? f.path.split(/[\\/]/).pop() ?? f.path;
        incoming.push({
          path: f.path,
          name,
          extension: normalizeExtension(name),
          size: f.size,
          modifiedAt: f.modifiedAt,
        });
      }
      const extensions = [...new Set(incoming.map((f) => f.extension))];
      return {
        ...state,
        files: [...state.files, ...incoming],
        groups: ensureGroupsForExtensions(state.groups, extensions),
      };
    }
    case "REMOVE_FILE": {
      // Groups persist per spec; only the preview hides empty folders (section 4).
      return { ...state, files: state.files.filter((f) => f.path !== action.path) };
    }
    case "MOVE_EXTENSION": {
      const { extension, fromFolderId, toFolderId } = action;
      if (fromFolderId === toFolderId) return state;
      if (toFolderId === UNASSIGNED_ID) {
        return {
          ...state,
          groups: state.groups.map((g) =>
            g.id === fromFolderId ? { ...g, extensions: g.extensions.filter((e) => e !== extension) } : g
          ),
        };
      }
      if (!state.groups.some((g) => g.id === toFolderId)) return state;
      // An extension may belong to at most one folder: remove from any owner first.
      const groups = state.groups.map((g) => ({ ...g, extensions: g.extensions.filter((e) => e !== extension) }));
      return {
        ...state,
        groups: groups.map((g) =>
          g.id === toFolderId ? { ...g, extensions: [...g.extensions, extension] } : g
        ),
      };
    }
    case "CREATE_FOLDER": {
      const v = validateFolderName(action.name);
      if (!v.ok) return { ...state, error: v.reason };
      const name = action.name.trim();
      if (nameTaken(state.groups, name)) return { ...state, error: "同じ名前のフォルダが既にあります" };
      return { ...state, error: null, groups: [...state.groups, { id: nextFolderId(), name, extensions: [] }] };
    }
    case "RENAME_FOLDER": {
      const v = validateFolderName(action.name);
      if (!v.ok) return { ...state, error: v.reason };
      const name = action.name.trim();
      if (nameTaken(state.groups, name, action.folderId)) {
        return { ...state, error: "同じ名前のフォルダが既にあります" };
      }
      return {
        ...state,
        error: null,
        groups: state.groups.map((g) => (g.id === action.folderId ? { ...g, name } : g)),
      };
    }
    case "DELETE_FOLDER": {
      // Extensions of a deleted folder return to the unassigned tray (spec 3.2.10).
      return { ...state, groups: state.groups.filter((g) => g.id !== action.folderId) };
    }
    case "SET_STEP":
      return { ...state, step: action.step };
    case "SET_OPTIONS":
      return { ...state, options: { ...state.options, ...action.options } };
    case "SET_HISTORY":
      return { ...state, history: action.history };
    case "SET_ERROR":
      return { ...state, error: action.error };
    case "RESET":
      return initialState;
    default:
      return state;
  }
}
