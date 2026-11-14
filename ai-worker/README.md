# ai-worker — AI yechish quvuri (Oliy Matematika TV)

`aisolver/` — tg-solver (`D:\Linux\Projects\tg-solver`, commit `0b79920`) quvurining nusxasi: solve -> lint -> verify -> arifmetik qulflar.
Manba o'zgarsa qo'lda sinxronlanadi (`llm.py lint.py arith.py bio.py chem.py`, `prompts/{solve,format,verify}.md`).
Model `claude -p` (`CLAUDE_CODE_OAUTH_TOKEN` yoki `ANTHROPIC_API_KEY` muhitdan), vositasiz va MCP'siz: faqat JSON qaytaradi.

    python -m aisolver.product --image rasm.png --text "izoh" --out natija.json
