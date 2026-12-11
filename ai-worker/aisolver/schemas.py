"""JSON schemas for the model stages (copied from tg-solver service.py; figures are disabled in the bot)."""

SOLVE_SCHEMA = {
    "type": "object",
    "required": [
        "status",
        "problem_statement",
        "final_answer",
        "message",
        "confidence",
        "figures",
        "reading_changed",
        "disputed",
        "drawing_only",
    ],
    "properties": {
        "reading_changed": {"type": "boolean"},
        "disputed": {"type": "boolean"},
        "drawing_only": {"type": "boolean"},
        "figures": {"type": "array", "items": {"type": "object"}},
        "status": {
            "type": "string",
            "enum": ["solved", "solution_is_correct", "need_clarification", "cannot_solve"],
        },
        "problem_statement": {"type": "string"},
        "final_answer": {"type": "string"},
        "message": {"type": "string"},
        "confidence": {"type": "number"},
        "question": {"type": "string"},
    },
}

VERIFY_SCHEMA = {
    "type": "object",
    "required": [
        "verdict",
        "independent_answer",
        "issues",
        "figure_ok",
        "bad_figures",
        "statement_matches",
        "contradicts_earlier",
        "issue_kind",
    ],
    "properties": {
        "issue_kind": {"type": "string", "enum": ["none", "format", "answer"]},
        "statement_matches": {"type": "boolean"},
        "contradicts_earlier": {"type": "boolean"},
        "figure_ok": {"type": "boolean"},
        "bad_figures": {"type": "array", "items": {"type": "integer"}},
        "verdict": {"type": "string", "enum": ["correct", "incorrect", "unsure"]},
        "independent_answer": {"type": "string"},
        "issues": {"type": "string"},
    },
}

REPAIR_SCHEMA = {
    "type": "object",
    "required": ["message"],
    "properties": {"message": {"type": "string"}},
}


# Groups write in Uzbek unless config.json "languages" names another language for them.
