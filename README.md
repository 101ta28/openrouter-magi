# MAGI TUI

OpenRouter API に 3 つのモデルを問い合わせし、モデル間で対話ラウンドを行ったうえで `YES/NO/CONDITIONAL` を多数決集計する MAGI 風 TUI です。

- 1ラウンド内: 3モデルを並列実行
- 各ラウンド: 草案(並列) -> 更新(並列) の二段階
- ラウンド間: 前ラウンドまでの対話履歴を次ラウンドに反映
- 画面下部に `Dialogue Feed` として対話内容（round / speaker / decision / rationale）を表示
- 各パネルの枠色と decision バッジ色を判定結果に連動
- `CONDITIONAL` は「具体的で検証可能な条件」がある場合のみ有効（抽象条件は YES/NO に補正）

## 要件

- Bun (もしくは npm系列)
- OpenRouter API キー

## セットアップ

```bash
bun install
```

`.env` を作成:

```env
OPENROUTER_API_KEY=your_openrouter_api_key

# 必須に近い基本設定
# fixed_rounds | until_consensus
MAGI_DIALOGUE_MODE=fixed_rounds

# 対話回数（1-10）
# fixed_rounds: 固定回数
# until_consensus: 合意成立まで試行する最大回数
MAGI_DIALOGUE_ROUNDS=2

# 任意: SSE を無効化して非ストリーミングにする場合
OPENROUTER_STREAM=true

# 任意: 出力言語（rationale / conditions / risks / suggested_next）
# 例: Japanese, English
MAGI_OUTPUT_LANGUAGE=Japanese

# 任意（未設定時はデフォルトモデルを使用）
MAGI1_MODEL=openai/gpt-4o-mini
MAGI2_MODEL=anthropic/claude-3.5-haiku
MAGI3_MODEL=google/gemini-2.0-flash-001
```

デフォルトモデルは `src/magi/prompts.ts` の `DEFAULT_MODELS` で定義しています。  
`.env` の `MAGI1_MODEL` / `MAGI2_MODEL` / `MAGI3_MODEL` が未設定の場合、以下が使われます。

- `MAGI-1`: `openai/gpt-4o-mini`
- `MAGI-2`: `anthropic/claude-3.5-haiku`
- `MAGI-3`: `google/gemini-2.0-flash-001`

## 実行

```bash
bun run dev -- "新機能を今週リリースしてよい？"
```

ファイルを添付して実行:

```bash
bun run dev -- --file docs/spec.md "この仕様でリリース可能？"
```

複数ファイルを添付:

```bash
bun run dev -- --file docs/spec.md --file notes/risk.txt "総合判断してください"
```

または:

```bash
bun run start -- "問い"
```

型チェック:

```bash
bun run typecheck
```

## License

MIT
