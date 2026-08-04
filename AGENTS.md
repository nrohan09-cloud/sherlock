# Project Conventions

## API and Data Contracts

- Define one canonical representation for each field, identifier, and config key.
- Avoid permanent aliasing/fallback logic across naming styles because it increases ambiguity and maintenance burden.
- If compatibility is required, treat it as a time-boxed migration with clear remove-by criteria.
- Optimize for readability and predictable behavior over implicit convenience.

## Naming Consistency

- Use a single naming style per boundary (runtime context, config, API payloads, storage metadata).
- Prefer contract consistency across backend and frontend over ad-hoc local adaptations.
- Record naming decisions in this file so future changes stay aligned.

## Change Management

- Make non-breaking migrations explicit and reversible.
- When deprecating old keys/fields, add a clear cleanup step and remove deprecated paths once callers are updated.
- Keep implementation simple: one path for the long term, temporary bridges only when necessary.

## Current Canonical Key Example

- Runtime user identity key: `user_id`.
- Runtime database selection key: `database_id`.
- Runtime tool input/output display key: `tool_display_mode`, with values `hidden`, `summary`, or `raw`.
- LangGraph runtime values are sent in `context`, not `config.configurable`.
- Generated chart UI payloads use `kind`, `title`, `summary`, `x_key`, `y_key`, `series`, `label_key`, `value_key`, and `rows`.
- Azure OpenAI config keys use `AZURE_OPENAI_*`: `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_USE_RESPONSES_API`, and `AZURE_OPENAI_MAX_OUTPUT_TOKENS`.
- Temporary Azure migration aliases: `AZURE_API_KEY` and `AZURE_API_URL`; remove them once callers are updated to `AZURE_OPENAI_*`.
- Gemini config keys use `GEMINI_*`: `GEMINI_API_KEY` and `GEMINI_BASE_URL`.

## Protected Tool Display Guardrail

- When `tool_display_mode` is `hidden` or `summary`, database schema and query internals are treated as non-disclosable.
- `hidden` shows only a short, LLM-generated progress line and never exposes collapsible work details, raw tool inputs, or raw tool outputs.
- `summary` shows safe, high-level tool summaries and may expose them in a collapsible work-details section.
- Schema-disclosure requests include direct or indirect asks for table names, columns, fields, joins, keys, relationships, SQL, DDL, ERDs, data dictionaries, or where/how values are stored.
- Normal business and analytics questions remain allowed in protected modes when the user asks for an outcome rather than implementation details.
