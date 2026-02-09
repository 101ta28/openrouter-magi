# MAGI TUI

OpenRouter API に 3 つのモデルを並列で問い合わせし、`YES/NO/CONDITIONAL` を多数決で集計する MAGI 風 TUI です。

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

# 任意（未設定時はデフォルトモデルを使用）
MAGI1_MODEL=openai/gpt-4o-mini
MAGI2_MODEL=anthropic/claude-3.5-haiku
MAGI3_MODEL=google/gemini-2.0-flash-001

# 任意: 出力言語（rationale / conditions / risks / suggested_next）
# 例: Japanese, English
MAGI_OUTPUT_LANGUAGE=Japanese

# 任意: SSE を無効化して非ストリーミングにする場合
# OPENROUTER_STREAM=false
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
