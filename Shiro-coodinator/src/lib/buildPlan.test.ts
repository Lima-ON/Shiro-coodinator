import { describe, it, expect } from "vitest";
import { reducer, initialState } from "../state/reducer";
import { buildPreview, buildMoveRequests, numberedName, sortItems, isAbsolutePath, countUnassigned } from "../lib/buildPlan";
import type { AppState } from "../state/types";

function loaded(): AppState {
  return reducer(initialState, {
    type: "ADD_FILES",
    files: [
      { path: "C:/a/photo.JPG", size: 100, modifiedAt: 3 },
      { path: "C:/a/photo2.jpg", size: 200, modifiedAt: 2 },
      { path: "C:/a/doc.pdf", size: 300, modifiedAt: 1 },
      { path: "C:/a/README", size: 50, modifiedAt: 4 },
    ],
  });
}

describe("buildPreview", () => {
  it("only includes folders with extensions; skips unassigned & empty", () => {
    let s = loaded();
    s = reducer(s, { type: "CREATE_FOLDER", name: "Empty" });
    let p = buildPreview(s);
    expect(p).toHaveLength(4);
    expect(p.every((i) => i.folderName !== "Empty")).toBe(true);

    // delete pdf folder -> its file becomes unassigned & hidden from preview
    const pdfFolder = s.groups.find((g) => g.extensions.includes("pdf"))!;
    s = reducer(s, { type: "DELETE_FOLDER", folderId: pdfFolder.id });
    p = buildPreview(s);
    expect(p.map((i) => i.file.name)).not.toContain("doc.pdf");
    expect(countUnassigned(s)).toBe(1);
  });
});

describe("Test 6 (end-to-end): 空フォルダがプレビューに出ない", () => {
  it("requests contain no path into empty folders", () => {
    let s = loaded();
    s = reducer(s, { type: "CREATE_FOLDER", name: "空フォルダ" });
    const reqs = buildMoveRequests(s);
    expect(reqs).toHaveLength(4);
    expect(reqs.every((r) => !r.destinationPath.includes("空フォルダ"))).toBe(true);
  });
});

describe("numberingPrefix (STEP 4 option)", () => {
  it("prepends 3-digit zero-padded counters per folder, in name order", () => {
    let s = loaded();
    s = reducer(s, { type: "SET_OPTIONS", options: { numberingPrefix: true } });
    const reqs = buildMoveRequests(s);
    const jpg = reqs.filter((r) => r.destinationPath.includes("jpg パッケージ"));
    expect(jpg.map((r) => r.destinationPath.split("/").pop()!.split("_")[0])).toEqual(["001", "002"]);
    expect(jpg[0].destinationPath.endsWith("001_photo.JPG")).toBe(true);
  });
  it("numberedName keeps extension", () => {
    expect(numberedName("photo.jpg", 2, 3)).toBe("003_photo.jpg");
    expect(numberedName("README", 0, 2)).toBe("01_README");
  });
});

describe("sorting (STEP 3)", () => {
  it("sorts by size and modifiedAt asc/desc without mutating the input", () => {
    const p = buildPreview(loaded());
    const before = p.map((i) => i.file.name);
    expect(sortItems(p, "size", "asc").map((i) => i.file.size)).toEqual([50, 100, 200, 300]);
    expect(sortItems(p, "size", "desc").map((i) => i.file.size)).toEqual([300, 200, 100, 50]);
    expect(sortItems(p, "modifiedAt", "desc")[0].file.name).toBe("README");
    expect(sortItems(p, "modifiedAt", "asc")[0].file.name).toBe("doc.pdf");
    expect(p.map((i) => i.file.name)).toEqual(before);
  });
});

describe("outputDir (STEP 4 option)", () => {
  it("redirects destinations and strips trailing separators", () => {
    let s = loaded();
    s = reducer(s, { type: "SET_OPTIONS", options: { outputDir: "D:/Out/" } });
    const reqs = buildMoveRequests(s);
    expect(reqs.every((r) => r.destinationPath.startsWith("D:/Out/"))).toBe(true);
    expect(reqs.every((r) => !r.destinationPath.includes("//"))).toBe(true);
  });
  it("detects absolute paths", () => {
    expect(isAbsolutePath("C:\\Users\\me")).toBe(true);
    expect(isAbsolutePath("D:/Out")).toBe(true);
    expect(isAbsolutePath("\\\\server\\share")).toBe(true);
    expect(isAbsolutePath("/Users/me")).toBe(true);
    expect(isAbsolutePath("out/dir")).toBe(false);
  });
});
