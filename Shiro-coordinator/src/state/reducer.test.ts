import { describe, it, expect } from "vitest";
import { reducer, initialState, UNASSIGNED_ID, ownerOf } from "../state/reducer";
import type { FolderGroup } from "../state/types";
import { normalizeExtension } from "../lib/extension";
import { validateFolderName } from "../lib/folderName";

const file = (path: string) => ({ path, size: 10, modifiedAt: 1 });

describe("Test 1: .JPG と .jpg は同一分類", () => {
  it("normalizes case and groups together", () => {
    expect(normalizeExtension("photo.JPG")).toBe("jpg");
    expect(normalizeExtension("photo.jpg")).toBe("jpg");
    const s = reducer(initialState, { type: "ADD_FILES", files: [file("C:/a/photo.JPG"), file("C:/a/photo.jpg")] });
    expect(s.files).toHaveLength(2);
    expect(s.groups).toHaveLength(1);
    expect(s.groups[0].extensions).toEqual(["jpg"]);
  });
});

describe("Test 2: 拡張子なしは「その他」", () => {
  it("classifies extensionless files and dotfiles as その他", () => {
    expect(normalizeExtension("README")).toBe("その他");
    expect(normalizeExtension("dot.")).toBe("その他");
    expect(normalizeExtension(".gitignore")).toBe("その他");
    const s = reducer(initialState, { type: "ADD_FILES", files: [file("C:/a/README")] });
    expect(s.groups[0].name).toBe("その他パッケージ");
    expect(s.groups[0].extensions).toEqual(["その他"]);
  });
});

describe("STEP 1 dedup", () => {
  it("prevents duplicate registration of the same path", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("C:/a/x.pdf")] });
    s = reducer(s, { type: "ADD_FILES", files: [file("C:/a/x.pdf")] });
    expect(s.files).toHaveLength(1);
    expect(s.groups).toHaveLength(1);
  });
});

describe("Test 3: 拡張子タグを別グループへ移動できる", () => {
  it("moves extension between folders and between tray", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("a.png"), file("b.pdf")] });
    const png = s.groups.find((g) => g.extensions.includes("png"))!;
    const pdf = s.groups.find((g) => g.extensions.includes("pdf"))!;
    s = reducer(s, { type: "MOVE_EXTENSION", extension: "png", fromFolderId: png.id, toFolderId: pdf.id });
    expect(ownerOf(s.groups, "png")?.id).toBe(pdf.id);
    expect(ownerOf(s.groups, "png")!.extensions).toEqual(["pdf", "png"]);
    s = reducer(s, { type: "MOVE_EXTENSION", extension: "png", fromFolderId: pdf.id, toFolderId: UNASSIGNED_ID });
    expect(ownerOf(s.groups, "png")).toBeNull();
    expect(s.groups.find((g) => g.id === pdf.id)!.extensions).toEqual(["pdf"]);
  });

  it("ignores a move to a folder that does not exist", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("a.png")] });
    const png = s.groups[0];
    s = reducer(s, { type: "MOVE_EXTENSION", extension: "png", fromFolderId: png.id, toFolderId: "nope" });
    expect(ownerOf(s.groups, "png")?.id).toBe(png.id);
  });
});

describe("Test 4: 1つの拡張子が重複割り当てされない", () => {
  it("re-assigning pulls the extension from its previous owner", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("a.png"), file("b.pdf")] });
    const png = s.groups.find((g) => g.extensions.includes("png"))!;
    const pdf = s.groups.find((g) => g.extensions.includes("pdf"))!;
    s = reducer(s, { type: "MOVE_EXTENSION", extension: "png", fromFolderId: png.id, toFolderId: pdf.id });
    s = reducer(s, { type: "MOVE_EXTENSION", extension: "pdf", fromFolderId: pdf.id, toFolderId: png.id });
    const all = s.groups.flatMap((g) => g.extensions);
    expect(all).toHaveLength(new Set(all).size);
  });
});

describe("Test 5: フォルダ名の禁止文字が拒否される", () => {
  it("rejects forbidden chars and reserved names", () => {
    for (const bad of ["a<b>", "a:b", "a/b", "a\\b", "CON", "nul", "lpt9", "trailing.", "a\tb", ".."]) {
      expect(validateFolderName(bad).ok, bad).toBe(false);
    }
    expect(validateFolderName("画像").ok).toBe(true);
    let s = reducer(initialState, { type: "CREATE_FOLDER", name: "bad:name" });
    expect(s.groups).toHaveLength(0);
    expect(s.error).not.toBeNull();
    s = reducer(initialState, { type: "CREATE_FOLDER", name: "  写真  " });
    expect(s.groups).toHaveLength(1);
    expect(s.groups[0].name).toBe("写真"); // trimmed
    expect(s.groups[0].extensions).toEqual([]);
  });
});

describe("duplicate folder names", () => {
  it("rejects same names case-insensitively on create and rename", () => {
    let s = reducer(initialState, { type: "CREATE_FOLDER", name: "Photos" });
    s = reducer(s, { type: "CREATE_FOLDER", name: "photos" });
    expect(s.groups).toHaveLength(1);
    expect(s.error).not.toBeNull();
    s = reducer(s, { type: "CREATE_FOLDER", name: "Docs" });
    const docs = s.groups[1];
    s = reducer(s, { type: "RENAME_FOLDER", folderId: docs.id, name: "PHOTOS" });
    expect(s.groups[1].name).toBe("Docs");
    // renaming to its own name (different case) is allowed
    s = reducer(s, { type: "RENAME_FOLDER", folderId: docs.id, name: "docs" });
    expect(s.groups[1].name).toBe("docs");
    expect(s.error).toBeNull();
  });

  it("auto-named groups never collide with user-named ones", () => {
    let s = reducer(initialState, { type: "CREATE_FOLDER", name: ".png パッケージ" });
    s = reducer(s, { type: "ADD_FILES", files: [file("a.png")] });
    expect(new Set(s.groups.map((g) => g.name.toLowerCase())).size).toBe(s.groups.length);
  });
});

describe("STEP 2 folder lifecycle", () => {
  it("delete returns extensions to unassigned; rename validates", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("a.png")] });
    const g = s.groups[0];
    s = reducer(s, { type: "DELETE_FOLDER", folderId: g.id });
    expect(s.groups).toHaveLength(0);
    expect(ownerOf(s.groups, "png")).toBeNull();
    s = reducer(s, { type: "RENAME_FOLDER", folderId: g.id, name: "ok name" });
    expect(s.groups).toHaveLength(0);
    s = reducer(s, { type: "CREATE_FOLDER", name: "F" });
    s = reducer(s, { type: "RENAME_FOLDER", folderId: s.groups[0].id, name: "ok name" });
    expect(s.groups[0].name).toBe("ok name");
    s = reducer(s, { type: "RENAME_FOLDER", folderId: s.groups[0].id, name: "a|b" });
    expect(s.groups[0].name).toBe("ok name");
    expect(s.error).not.toBeNull();
  });
});

describe("Test 6: 空フォルダはプレビューに表示されない", () => {
  it("empty folders produce no preview entries", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("a.png")] });
    s = reducer(s, { type: "CREATE_FOLDER", name: "Empty" });
    const withExt = (g: FolderGroup) => g.extensions.length > 0;
    expect(s.groups.filter(withExt)).toHaveLength(1);
    expect(s.groups.filter(withExt).map((g) => g.name)).toEqual([".png パッケージ"]);
  });
});

describe("RESET", () => {
  it("returns to the initial state", () => {
    let s = reducer(initialState, { type: "ADD_FILES", files: [file("a.png")] });
    s = reducer(s, { type: "SET_STEP", step: 3 });
    expect(reducer(s, { type: "RESET" })).toEqual(initialState);
  });
});
