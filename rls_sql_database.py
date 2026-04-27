"""RLS-aware LangChain SQLDatabase integration."""

from __future__ import annotations

import json
import re
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Dict, Iterator, Literal, Optional, Sequence, Union

from langchain_community.utilities import SQLDatabase
from langchain_community.utilities.sql_database import sanitize_schema
from sqlalchemy import text
from sqlalchemy.engine import Connection, Result
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.sql.expression import Executable


_ACTIVE_RLS_USER_ID: ContextVar[str | None] = ContextVar(
    "active_rls_user_id",
    default=None,
)
_POSTGRES_IDENTIFIER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


@contextmanager
def scoped_rls_identity(user_id: str | None) -> Iterator[None]:
    """Set the active RLS identity for SQLDatabase work in this context."""
    token = _ACTIVE_RLS_USER_ID.set(user_id)
    try:
        yield
    finally:
        _ACTIVE_RLS_USER_ID.reset(token)


def _quote_postgres_identifier(identifier: str) -> str:
    if not _POSTGRES_IDENTIFIER.fullmatch(identifier):
        raise ValueError(f"Invalid PostgreSQL identifier: {identifier!r}")
    return f'"{identifier}"'


class RlsSQLDatabase(SQLDatabase):
    """SQLDatabase that applies Supabase-compatible RLS session context."""

    rls_role = "authenticated"

    def _apply_read_only_transaction(self, connection: Connection) -> None:
        """Enforce database-level read-only execution for Postgres queries."""
        if self.dialect == "postgresql":
            connection.exec_driver_sql("SET TRANSACTION READ ONLY")

    def _apply_rls_context(self, connection: Connection) -> None:
        user_id = _ACTIVE_RLS_USER_ID.get()
        if self.dialect != "postgresql" or not user_id:
            return

        # Supabase auth helpers read these PostgREST-style transaction settings.
        claims = json.dumps({"sub": user_id, "role": self.rls_role})
        connection.execute(
            text("select set_config('request.jwt.claim.sub', :user_id, true)"),
            {"user_id": user_id},
        )
        connection.execute(
            text("select set_config('request.jwt.claim.role', :role, true)"),
            {"role": self.rls_role},
        )
        connection.execute(
            text("select set_config('request.jwt.claims', :claims, true)"),
            {"claims": claims},
        )
        connection.exec_driver_sql(
            f"SET LOCAL ROLE {_quote_postgres_identifier(self.rls_role)}"
        )

    def _execute(
        self,
        command: Union[str, Executable],
        fetch: Literal["all", "one", "cursor"] = "all",
        *,
        parameters: Optional[Dict[str, Any]] = None,
        execution_options: Optional[Dict[str, Any]] = None,
    ) -> Union[Sequence[Dict[str, Any]], Result]:
        """Execute SQL through an RLS-scoped transaction when identity is present."""
        parameters = parameters or {}
        execution_options = execution_options or {}
        with self._engine.begin() as connection:
            self._apply_read_only_transaction(connection)
            self._apply_rls_context(connection)

            if self._schema is not None:
                if self.dialect == "snowflake":
                    connection.exec_driver_sql(
                        "ALTER SESSION SET search_path = %s",
                        (self._schema,),
                        execution_options=execution_options,
                    )
                elif self.dialect == "bigquery":
                    connection.exec_driver_sql(
                        "SET @@dataset_id=?",
                        (self._schema,),
                        execution_options=execution_options,
                    )
                elif self.dialect in {"mssql", "sqlany"}:
                    pass
                elif self.dialect == "trino":
                    connection.exec_driver_sql(
                        "USE ?",
                        (self._schema,),
                        execution_options=execution_options,
                    )
                elif self.dialect == "duckdb":
                    connection.exec_driver_sql(
                        f"SET search_path TO {self._schema}",
                        execution_options=execution_options,
                    )
                elif self.dialect == "oracle":
                    connection.exec_driver_sql(
                        f"ALTER SESSION SET CURRENT_SCHEMA = {self._schema}",
                        execution_options=execution_options,
                    )
                elif self.dialect == "postgresql":
                    connection.exec_driver_sql(
                        "SET search_path TO %s",
                        (self._schema,),
                        execution_options=execution_options,
                    )
                elif self.dialect == "hana":
                    connection.exec_driver_sql(
                        f"SET SCHEMA {sanitize_schema(self._schema)}",
                        execution_options=execution_options,
                    )

            if isinstance(command, str):
                command = text(command)
            elif not isinstance(command, Executable):
                raise TypeError(f"Query expression has unknown type: {type(command)}")

            cursor = connection.execute(
                command,
                parameters,
                execution_options=execution_options,
            )

            if cursor.returns_rows:
                if fetch == "all":
                    return [x._asdict() for x in cursor.fetchall()]
                if fetch == "one":
                    first_result = cursor.fetchone()
                    return [] if first_result is None else [first_result._asdict()]
                if fetch == "cursor":
                    return cursor
                raise ValueError(
                    "Fetch parameter must be either 'one', 'all', or 'cursor'"
                )
        return []

    def _get_sample_rows(self, table) -> str:
        command = table.select().limit(self._sample_rows_in_table_info)
        columns_str = "\t".join([col.name for col in table.columns])

        try:
            with self._engine.begin() as connection:
                self._apply_read_only_transaction(connection)
                self._apply_rls_context(connection)
                sample_rows_result = connection.execute(command)
                sample_rows = [
                    [str(value)[:100] for value in row] for row in sample_rows_result
                ]
            sample_rows_str = "\n".join(["\t".join(row) for row in sample_rows])
        except ProgrammingError:
            sample_rows_str = ""

        return (
            f"{self._sample_rows_in_table_info} rows from {table.name} table:\n"
            f"{columns_str}\n"
            f"{sample_rows_str}"
        )
