# ファイル整理ウィザード (Shiro-coordinator)

Windows向けの拡張子ベースファイル整理デスクトップアプリ。
Tauri v2 + React + TypeScript + Vite + dnd-kit + Rust で構成されています。

## 機能（5ステップウィザード）

1. **ファイル投入** — ドラッグ＆ドロップまたはクリックでファイルを選択。拡張子は小文字に統一（`.JPG` == `.jpg`）。拡張子ごとの件数を表示し、拡張子ごとに独立したフォルダグループを自動生成。
2. **フォルダグループ編集** — 拡張子タグをdnd-kitでドラッグ＆ドロップしてフォルダ間移動。1つの拡張子は1つのフォルダにのみ割り当て可。フォルダ名はダブルクリックで編集、新規作成・削除可（削除時の拡張子は「未割り当て」へ戻る）。Windows禁止文字・予約名は拒否。
3. **内容確認** — フォルダごとのファイル一覧（名前・拡張子・サイズ・更新日時）。名前/サイズ/更新日時の昇順・降順並び替え。
4. **オプション設定** — 連番プレフィックス、同名ファイルの連番回避、出力先フォルダ指定。**既存ファイルを上書きすることはありません。**
5. **実行と結果** — 必ずドライランで移動予定を確認してから実行。成功/エラー件数と結果一覧を表示し、Undoで元に戻せます。復元先が占有されている場合は安全に停止して報告します。

## 空フォルダの仕様

- 拡張子が1つ以上割り当てられたフォルダのみプレビューに表示されます。
- 空フォルダは実際の仕分け時に生成されません。
- 空フォルダの設定情報は、明示的に削除するまで保持されます。

## 動作の詳細

- **フォルダ名**: 前後の空白は除去して保存します。制御文字・禁止文字・予約名・末尾のピリオド/空白は拒否し、大文字小文字を区別しない重複名も拒否します。
- **拡張子**: `.gitignore` のようなドットファイルは「その他」に分類します。
- **連番プレフィックス**: 3桁以上のゼロ埋め（`001_name.ext`）で、フォルダごとにファイル名順に採番します。
- **出力先フォルダ**: 絶対パスのみ有効です（Step 4 の「選択…」ボタンで指定できます）。
- **ドライラン**: 同一バッチ内の移動先重複も検出し、実行時と同じ名前（`name (1).ext` など）を表示します。移動元と移動先が同一の場合はエラーです。
- **別ドライブへの移動**: コピー後に元ファイルを削除します。
- **Undo**: 逆順に復元し、最初の衝突で停止します。復元済みの分は履歴から外れ、残りだけ再試行できます。
- **実行後**: Undoするまで「戻る」は無効です。「完了」で最初の状態に戻ります。

## 開発

```bash
npm install
npm run tauri dev # 開発モード
npm run test # フロントロジックのテスト (vitest)
cd src-tauri && cargo test # Rust側テスト（移動・Undo・整合性）
```

アイコンが無い場合は `npm run tauri icon path/to/source.png`（1024x1024のPNG）で生成してください。

## Windowsインストーラーの生成

```bash
npm run tauri build
# -> src-tauri/target/release/bundle/nsis/Shiro-coordinator_x.y.z_x64-setup.exe
```

### GitHub Actions でビルドする場合

このフォルダをGitHubリポジトリにpushし、Actions タブの `build-windows` を「Run workflow」で実行すると、
Artifacts から `Shiro-coordinator.exe`（単体実行ファイル）と NSIS インストーラー / MSI をダウンロードできます
（`.github/workflows/build-windows.yml`）。`src-tauri/icons/` が必要です。

### 単体 exe（Linux からのクロスビルド）

Windows 用の単体 exe は、Linux 上で次のようにビルドできます（mingw-w64 と、`x86_64-pc-windows-gnu` 用の Rust 標準ライブラリが必要）。

```bash
npm run build
cd src-tauri
CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc \
  cargo build --release --target x86_64-pc-windows-gnu --features tauri/custom-protocol
# -> src-tauri/target/x86_64-pc-windows-gnu/release/Shiro-coordinator.exe
```

GNU ターゲットの exe は `WebView2Loader.dll`（`webview2-com-sys` クレートの `x64/` に同梱）を同じフォルダに置く必要があります。
`#[tauri::command]` を付けた関数は `lib.rs` 直下では `pub` にできません（マクロが重複定義になりコンパイルエラーになります）。

## アーキテクチャ

- ファイルシステム操作はすべてRust側に集約（`src-tauri/src/fs_ops.rs`, `plan.rs`）。
- フロントエンドはTauri IPC経由でのみFsにアクセス（`src/lib/ipc.ts`）。
- 全ステップの状態は単一の `AppState`（`src/state/reducer.ts`）で管理。プレビューは `files` と `groups` から都度計算します（`src/lib/buildPlan.ts`）。
- Undo履歴は `last-operation.json` としてアプリデータディレクトリに永続化。

## テスト項目対応表

| # | 項目 | 実装/テスト場所 |
|---|------|----------------|
| 1 | `.JPG`/`.jpg` 同一分類 | `extension.ts` / `reducer.test.ts` |
| 2 | 拡張子なし→「その他」 | `extension.ts` / `reducer.test.ts` |
| 3 | タグのグループ間移動 | `reducer.ts` / `reducer.test.ts` |
| 4 | 重複割り当て禁止 | `reducer.ts` / `reducer.test.ts` |
| 5 | 禁止文字の拒否 | `folderName.ts` / `reducer.test.ts` |
| 6 | 空フォルダ非表示 | `buildPlan.ts` / `buildPlan.test.ts` |
| 7 | ドライラン無変更 | `lib.rs` tests (test_7, dry_run_detects_same_destination_in_batch) |
| 8 | 上書き禁止 | `plan.rs` tests (test_8, reserved, same_path) |
| 9 | Undo復元 | `lib.rs` tests (test_9, undo-abort, undo-partial) |
| 10 | エラー時整合性 | `lib.rs` tests (test_10) |
