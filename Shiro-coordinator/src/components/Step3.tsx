/** STEP 3: confirm sorting plan; per-folder file lists with sorting controls. */
import { useMemo, useState } from "react";
import type { AppState, PreviewItem, SortDir, SortField } from "../state/types";
import { buildPreview, countUnassigned, sortItems } from "../lib/buildPlan";
import { extensionLabel } from "../lib/extension";

interface Step3Props { state: AppState }

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDate(ms: number): string {
  return ms > 0 ? new Date(ms).toLocaleString("ja-JP") : "-";
}

const COLUMNS: Array<{ field: SortField; label: string }> = [
  { field: "name", label: "ファイル名" },
  { field: "size", label: "サイズ" },
  { field: "modifiedAt", label: "更新日時" },
];

export function Step3({ state }: Step3Props) {
  const { files, groups } = state;
  const preview = useMemo(() => buildPreview({ files, groups }), [files, groups]);
  const unassignedCount = useMemo(() => countUnassigned({ files, groups }), [files, groups]);
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const byFolder = new Map<string, PreviewItem[]>();
  for (const item of preview) {
    const list = byFolder.get(item.folderId) ?? [];
    list.push(item);
    byFolder.set(item.folderId, list);
  }

  function toggle(field: SortField) {
    // Clicking the active column flips direction; another column selects it ascending.
    if (field === sortField) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  return (
    <section>
      <h2>仕分け内容の確認</h2>
      <div className="sort-controls">
        {COLUMNS.map((c) => (
          <button key={c.field} type="button" className={sortField === c.field ? "active" : ""} onClick={() => toggle(c.field)}>
            {c.label} {sortField === c.field ? (sortDir === "asc" ? "▲" : "▼") : ""}
          </button>
        ))}
      </div>
      {[...byFolder.entries()].map(([folderId, items]) => {
        const sorted = sortItems(items, sortField, sortDir);
        return (
          <div key={folderId} className="folder-preview">
            <h3>{items[0].folderName} <span className="count">{items.length} 件</span></h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>ファイル名</th><th>拡張子</th><th>サイズ</th><th>更新日時</th></tr>
                </thead>
                <tbody>
                  {sorted.map((it) => (
                    <tr key={it.file.path}>
                      <td>{it.file.name}</td>
                      <td>{extensionLabel(it.file.extension)}</td>
                      <td className="num">{formatSize(it.file.size)}</td>
                      <td>{formatDate(it.file.modifiedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {unassignedCount > 0 && (
        <p className="hint">未割り当てのファイルが {unassignedCount} 件あります（移動されません）。</p>
      )}
      {preview.length === 0 && <p className="hint">プレビューできるフォルダがありません（空フォルダは表示されません）。</p>}
    </section>
  );
}
