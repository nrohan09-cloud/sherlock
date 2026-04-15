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
- LangGraph runtime values are sent in `context`, not `config.configurable`.
