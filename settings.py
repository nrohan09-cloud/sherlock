"""
Configuration settings for the Analyst Agent service.

Uses Pydantic Settings to manage environment variables and configuration
with proper validation and type checking.
"""

import json
from typing import Any, Optional, List
from urllib.parse import urlparse, urlunparse
from pydantic import Field, validator, AliasChoices
from pydantic_settings import BaseSettings


def normalize_sql_database_url(value: Any) -> Optional[str]:
    """Normalize supported Postgres DSNs to the project's psycopg v3 form."""
    if value is None:
        return None

    text = str(value).strip()
    if not text:
        return None

    if text.startswith("postgresql://"):
        return "postgresql+psycopg://" + text[len("postgresql://"):]
    if text.startswith("postgresql+psycopg2://"):
        return "postgresql+psycopg://" + text[len("postgresql+psycopg2://"):]
    return text


def normalize_azure_openai_endpoint(value: Any) -> Optional[str]:
    """Normalize Azure OpenAI endpoints and full Responses URLs to resource URLs."""
    if value is None:
        return None

    text = str(value).strip()
    if not text:
        return None

    parsed = urlparse(text)
    if not parsed.scheme or not parsed.netloc:
        return text.rstrip("/")

    openai_path_index = parsed.path.find("/openai")
    path = parsed.path[:openai_path_index] if openai_path_index >= 0 else parsed.path
    normalized = urlunparse(
        (parsed.scheme, parsed.netloc, path.rstrip("/"), "", "", "")
    )
    return normalized.rstrip("/")


class Settings(BaseSettings):
    """Application settings with environment variable support."""
    
    # Application settings
    app_name: str = Field(default="Analyst Agent", description="Application name")
    app_version: str = Field(default="0.1.0", description="Application version")
    debug: bool = Field(
        default=False,
        description="Debug mode",
        validation_alias=AliasChoices("DEBUG", "debug"),
    )
    
    # API settings
    api_host: str = Field(
        default="0.0.0.0",
        description="API host",
        validation_alias=AliasChoices("API_HOST", "api_host"),
    )
    api_port: int = Field(
        default=8000,
        description="API port",
        validation_alias=AliasChoices("API_PORT", "api_port"),
    )
    api_prefix: str = Field(default="/v1", description="API prefix")
    
    # Security settings
    secret_key: str = Field(
        default="your-secret-key-change-this-in-production",
        description="Secret key for JWT tokens"
    )
    access_token_expire_minutes: int = Field(
        default=30, 
        description="Access token expiration time in minutes"
    )
    allowed_origins: List[str] = Field(
        default=["*"],
        description="Allowed CORS origins"
    )
    
    # Database settings
    database_url: Optional[str] = Field(
        default=None,
        description="Database connection URL"
    )
    sql_database_url: Optional[str] = Field(
        default=None,
        description="SQL database connection URL",
        validation_alias=AliasChoices("SQL_DATABASE_URL", "sql_database_url"),
    )
    database_urls: dict[str, str] = Field(
        default_factory=dict,
        description="Server-side mapping of database_id to SQL database URL",
        validation_alias=AliasChoices("DATABASE_URLS_JSON", "database_urls"),
    )
    postgres_uri: Optional[str] = Field(
        default=None,
        description="Postgres URI for LangGraph store/checkpointer",
        validation_alias=AliasChoices("POSTGRES_URI", "postgres_uri"),
    )
    database_tool_cache_size: int = Field(
        default=8,
        description="Maximum number of lazily cached SQL toolkit bundles",
        validation_alias=AliasChoices("DATABASE_TOOL_CACHE_SIZE", "database_tool_cache_size"),
    )
    database_pool_size: int = Field(
        default=10,
        description="Database connection pool size"
    )
    
    # LLM Provider settings
    openai_api_key: Optional[str] = Field(
        default=None,
        description="OpenAI API key"
    )
    anthropic_api_key: Optional[str] = Field(
        default=None,
        description="Anthropic API key"
    )
    openrouter_api_key: Optional[str] = Field(
        default=None,
        description="OpenRouter API key",
        validation_alias=AliasChoices("OPENROUTER_API_KEY", "openrouter_api_key"),
    )
    openrouter_base_url: str = Field(
        default="https://openrouter.ai/api/v1",
        description="OpenRouter OpenAI-compatible API base URL",
        validation_alias=AliasChoices("OPENROUTER_BASE_URL", "openrouter_base_url"),
    )
    gemini_api_key: Optional[str] = Field(
        default=None,
        description="Gemini API key",
        validation_alias=AliasChoices("GEMINI_API_KEY", "gemini_api_key"),
    )
    gemini_base_url: str = Field(
        default="https://generativelanguage.googleapis.com/v1beta/openai/",
        description="Gemini OpenAI-compatible API base URL",
        validation_alias=AliasChoices("GEMINI_BASE_URL", "gemini_base_url"),
    )
    azure_openai_api_key: Optional[str] = Field(
        default=None,
        description="Azure OpenAI API key",
        validation_alias=AliasChoices(
            "AZURE_OPENAI_API_KEY",
            "AZURE_API_KEY",
            "azure_openai_api_key",
        ),
    )
    azure_openai_endpoint: Optional[str] = Field(
        default="https://aimodel-advista.cognitiveservices.azure.com",
        description="Azure OpenAI resource endpoint",
        validation_alias=AliasChoices(
            "AZURE_OPENAI_ENDPOINT",
            "AZURE_API_URL",
            "azure_openai_endpoint",
        ),
    )
    azure_openai_api_version: str = Field(
        default="2025-04-01-preview",
        description="Azure OpenAI REST API version",
        validation_alias=AliasChoices(
            "AZURE_OPENAI_API_VERSION",
            "azure_openai_api_version",
        ),
    )
    azure_openai_deployment: Optional[str] = Field(
        default=None,
        description="Optional Azure OpenAI deployment name",
        validation_alias=AliasChoices(
            "AZURE_OPENAI_DEPLOYMENT",
            "azure_openai_deployment",
        ),
    )
    azure_openai_use_responses_api: bool = Field(
        default=True,
        description="Use Azure OpenAI Responses API for Azure chat models",
        validation_alias=AliasChoices(
            "AZURE_OPENAI_USE_RESPONSES_API",
            "azure_openai_use_responses_api",
        ),
    )
    azure_openai_max_output_tokens: Optional[int] = Field(
        default=16384,
        description="Default Azure OpenAI maximum output tokens",
        validation_alias=AliasChoices(
            "AZURE_OPENAI_MAX_OUTPUT_TOKENS",
            "azure_openai_max_output_tokens",
        ),
    )
    default_llm_provider: str = Field(
        default="openai",
        description="Default LLM provider (openai, azure, anthropic, openrouter, gemini, local)",
        validation_alias=AliasChoices("DEFAULT_LLM_PROVIDER", "default_llm_provider"),
    )
    default_llm_model: str = Field(
        default="gpt-4o",
        description="Default LLM model",
        validation_alias=AliasChoices("DEFAULT_LLM_MODEL", "default_llm_model"),
    )
    llm_temperature: float = Field(
        default=0.0,
        description="Default LLM temperature (0.0-1.0)",
        validation_alias=AliasChoices("LLM_TEMPERATURE", "TEMPERATURE", "llm_temperature"),
    )

    # LangSmith settings
    langsmith_tracing: bool = Field(
        default=False,
        description="Enable LangSmith tracing",
        validation_alias=AliasChoices("LANGSMITH_TRACING", "langsmith_tracing"),
    )
    langsmith_api_key: Optional[str] = Field(
        default=None,
        description="LangSmith API key",
        validation_alias=AliasChoices("LANGSMITH_API_KEY", "langsmith_api_key"),
    )
    langsmith_endpoint: Optional[str] = Field(
        default=None,
        description="LangSmith endpoint URL",
        validation_alias=AliasChoices("LANGSMITH_ENDPOINT", "langsmith_endpoint"),
    )
    langsmith_project: Optional[str] = Field(
        default=None,
        description="LangSmith project name",
        validation_alias=AliasChoices("LANGSMITH_PROJECT", "LANGCHAIN_PROJECT", "langsmith_project"),
    )

    # Supabase auth settings
    supabase_url: Optional[str] = Field(
        default=None,
        description="Supabase project URL used for JWT issuer and JWKS discovery",
        validation_alias=AliasChoices("SUPABASE_URL", "supabase_url"),
    )
    supabase_jwt_secret: Optional[str] = Field(
        default=None,
        description="Legacy/shared Supabase JWT secret for local HS256 verification",
        validation_alias=AliasChoices("SUPABASE_JWT_SECRET", "supabase_jwt_secret"),
    )
    supabase_anon_key: Optional[str] = Field(
        default=None,
        description="Supabase anon API key used for /auth/v1/user token verification fallback",
        validation_alias=AliasChoices("SUPABASE_ANON_KEY", "supabase_anon_key"),
    )
    supabase_publishable_key: Optional[str] = Field(
        default=None,
        description="Supabase publishable API key used for /auth/v1/user token verification fallback",
        validation_alias=AliasChoices("SUPABASE_PUBLISHABLE_KEY", "supabase_publishable_key"),
    )
    supabase_auth_configs: dict[str, dict[str, Any]] = Field(
        default_factory=dict,
        description="Server-side mapping of database_id to Supabase auth verification config",
        validation_alias=AliasChoices("SUPABASE_AUTH_CONFIGS_JSON", "supabase_auth_configs"),
    )
    supabase_jwks_url: Optional[str] = Field(
        default=None,
        description="Explicit Supabase JWKS URL. Defaults to <SUPABASE_URL>/auth/v1/.well-known/jwks.json",
        validation_alias=AliasChoices("SUPABASE_JWKS_URL", "supabase_jwks_url"),
    )
    supabase_jwt_issuer: Optional[str] = Field(
        default=None,
        description="Expected Supabase JWT issuer. Defaults to <SUPABASE_URL>/auth/v1",
        validation_alias=AliasChoices("SUPABASE_JWT_ISSUER", "supabase_jwt_issuer"),
    )
    supabase_jwt_audience: Optional[str] = Field(
        default="authenticated",
        description="Expected Supabase JWT audience for end-user access tokens",
        validation_alias=AliasChoices("SUPABASE_JWT_AUDIENCE", "supabase_jwt_audience"),
    )
    supabase_auth_timeout_seconds: float = Field(
        default=5.0,
        description="Timeout for Supabase auth server verification requests",
        validation_alias=AliasChoices("SUPABASE_AUTH_TIMEOUT_SECONDS", "supabase_auth_timeout_seconds"),
    )

    # Proxy settings
    langgraph_upstream_url: str = Field(
        default="http://127.0.0.1:8123",
        description="Internal LangGraph server URL used by the authenticated proxy",
        validation_alias=AliasChoices("LANGGRAPH_UPSTREAM_URL", "langgraph_upstream_url"),
    )
    proxy_upstream_timeout_seconds: float = Field(
        default=30.0,
        description="Timeout for non-streaming proxy requests to the internal LangGraph server",
        validation_alias=AliasChoices("PROXY_UPSTREAM_TIMEOUT_SECONDS", "proxy_upstream_timeout_seconds"),
    )
    proxy_health_timeout_seconds: float = Field(
        default=2.0,
        description="Timeout for proxy health checks against the internal LangGraph server",
        validation_alias=AliasChoices("PROXY_HEALTH_TIMEOUT_SECONDS", "proxy_health_timeout_seconds"),
    )
    
    # Analysis settings
    max_execution_time: int = Field(
        default=300,
        description="Maximum execution time for analysis in seconds"
    )
    max_memory_mb: int = Field(
        default=1024,
        description="Maximum memory usage for analysis in MB"
    )
    enable_code_execution: bool = Field(
        default=True,
        description="Enable safe code execution for analysis"
    )
    
    # LangGraph / workflow settings
    graph_recursion_limit: int = Field(
        default=25,
        description="LangGraph recursion limit for workflow loops",
        validation_alias=AliasChoices("RECURSION_LIMIT", "GRAPH_RECURSION_LIMIT", "LANGGRAPH_RECURSION_LIMIT"),
    )
    
    # Logging settings
    log_level: str = Field(
        default="INFO",
        description="Logging level"
    )
    log_format: str = Field(
        default="json",
        description="Log format (json, text)"
    )
    
    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        case_sensitive = False
        
    @validator("log_level")
    def validate_log_level(cls, v):
        valid_levels = ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]
        if v.upper() not in valid_levels:
            raise ValueError(f"log_level must be one of {valid_levels}")
        return v.upper()
    
    @validator("default_llm_provider")
    def validate_llm_provider(cls, v):
        valid_providers = ["openai", "azure", "anthropic", "openrouter", "gemini", "local"]
        if v.lower() not in valid_providers:
            raise ValueError(f"default_llm_provider must be one of {valid_providers}")
        return v.lower()

    @validator("azure_openai_endpoint", pre=True)
    def normalize_azure_openai_endpoint_value(cls, v):
        return normalize_azure_openai_endpoint(v)

    @validator("azure_openai_max_output_tokens")
    def validate_azure_openai_max_output_tokens(cls, v):
        if v is not None and v < 1:
            raise ValueError("azure_openai_max_output_tokens must be at least 1")
        return v

    @validator("supabase_url", "supabase_jwks_url", "supabase_jwt_issuer", pre=True)
    def normalize_optional_url_like_value(cls, v):
        if v is None:
            return None
        text = str(v).strip()
        if not text:
            return None
        return text.rstrip("/")

    @validator("langgraph_upstream_url", pre=True)
    def normalize_langgraph_upstream_url(cls, v):
        text = str(v).strip()
        if not text:
            raise ValueError("langgraph_upstream_url cannot be empty")
        return text.rstrip("/")

    @validator("supabase_jwt_audience", pre=True)
    def normalize_supabase_jwt_audience(cls, v):
        if v is None:
            return None
        text = str(v).strip()
        return text or None

    @validator("supabase_auth_timeout_seconds")
    def validate_supabase_auth_timeout_seconds(cls, v):
        try:
            timeout = float(v)
        except Exception:
            raise ValueError("supabase_auth_timeout_seconds must be a number")
        if timeout <= 0:
            raise ValueError("supabase_auth_timeout_seconds must be greater than 0")
        return timeout

    @validator("sql_database_url")
    def normalize_sql_database_url(cls, v):
        return normalize_sql_database_url(v)

    @validator("database_urls", pre=True)
    def parse_database_urls(cls, v):
        if v is None or v == "":
            return {}

        if isinstance(v, str):
            try:
                v = json.loads(v)
            except json.JSONDecodeError as exc:
                raise ValueError("database_urls must be a valid JSON object") from exc

        if not isinstance(v, dict):
            raise ValueError("database_urls must be a JSON object mapping database_id to URL")

        normalized: dict[str, str] = {}
        for raw_key, raw_value in v.items():
            database_id = str(raw_key).strip()
            if not database_id:
                raise ValueError("database_urls contains an empty database_id key")

            sql_database_url = normalize_sql_database_url(raw_value)
            if sql_database_url is None:
                raise ValueError(f"database_urls[{database_id!r}] must be a non-empty database URL")

            normalized[database_id] = sql_database_url

        return normalized

    @validator("supabase_auth_configs", pre=True)
    def parse_supabase_auth_configs(cls, v):
        if v is None or v == "":
            return {}

        if isinstance(v, str):
            try:
                v = json.loads(v)
            except json.JSONDecodeError as exc:
                raise ValueError("supabase_auth_configs must be a valid JSON object") from exc

        if not isinstance(v, dict):
            raise ValueError("supabase_auth_configs must be a JSON object mapping database_id to config")

        normalized: dict[str, dict[str, Any]] = {}
        url_keys = {"supabase_url", "supabase_jwks_url", "supabase_jwt_issuer"}
        string_keys = {
            "supabase_url",
            "supabase_jwt_secret",
            "supabase_anon_key",
            "supabase_publishable_key",
            "supabase_jwks_url",
            "supabase_jwt_issuer",
            "supabase_jwt_audience",
        }

        for raw_key, raw_config in v.items():
            database_id = str(raw_key).strip()
            if not database_id:
                raise ValueError("supabase_auth_configs contains an empty database_id key")
            if not isinstance(raw_config, dict):
                raise ValueError(f"supabase_auth_configs[{database_id!r}] must be a JSON object")

            config: dict[str, Any] = {}
            for raw_config_key, raw_config_value in raw_config.items():
                config_key = str(raw_config_key).strip()
                if config_key not in string_keys:
                    raise ValueError(
                        f"supabase_auth_configs[{database_id!r}] contains unsupported key {config_key!r}"
                    )
                if raw_config_value is None:
                    continue

                text = str(raw_config_value).strip()
                if not text:
                    continue
                if config_key in url_keys:
                    text = text.rstrip("/")
                config[config_key] = text

            normalized[database_id] = config

        return normalized

    @validator("database_tool_cache_size")
    def validate_database_tool_cache_size(cls, v):
        try:
            iv = int(v)
        except Exception:
            raise ValueError("database_tool_cache_size must be an integer")
        if iv < 1:
            iv = 1
        if iv > 128:
            iv = 128
        return iv

    @validator("graph_recursion_limit")
    def validate_graph_recursion_limit(cls, v):
        # Keep within sane bounds to avoid runaway loops
        try:
            iv = int(v)
        except Exception:
            raise ValueError("graph_recursion_limit must be an integer")
        if iv < 5:
            iv = 5
        if iv > 500:
            iv = 500
        return iv

    @validator("llm_temperature")
    def validate_llm_temperature(cls, v):
        try:
            fv = float(v)
        except Exception:
            raise ValueError("llm_temperature must be a float")
        if fv < 0.0:
            fv = 0.0
        if fv > 1.0:
            fv = 1.0
        return fv


# Global settings instance
settings = Settings() 
