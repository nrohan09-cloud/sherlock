"""Supabase bearer-token verification for the authenticated proxy."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import httpx
import jwt
from jwt import InvalidTokenError, PyJWKClient
from starlette.exceptions import HTTPException

from settings import settings


@dataclass(frozen=True)
class SupabaseAuthConfig:
    """Supabase auth verification settings for one runtime database_id."""

    database_id: str
    supabase_url: str | None = None
    supabase_jwt_secret: str | None = None
    supabase_anon_key: str | None = None
    supabase_publishable_key: str | None = None
    supabase_jwks_url: str | None = None
    supabase_jwt_issuer: str | None = None
    supabase_jwt_audience: str | None = None


def _auth_config_error(detail: str) -> HTTPException:
    return HTTPException(status_code=500, detail=detail)


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=400, detail=detail)


def _unauthorized(detail: str = "Unauthorized") -> HTTPException:
    return HTTPException(
        status_code=401,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise _unauthorized("Missing Authorization header.")

    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized("Expected Authorization: Bearer <token>.")

    return token.strip()


def _config_from_mapping(database_id: str, raw_config: dict[str, Any]) -> SupabaseAuthConfig:
    return SupabaseAuthConfig(
        database_id=database_id,
        supabase_url=raw_config.get("supabase_url"),
        supabase_jwt_secret=raw_config.get("supabase_jwt_secret"),
        supabase_anon_key=raw_config.get("supabase_anon_key"),
        supabase_publishable_key=raw_config.get("supabase_publishable_key"),
        supabase_jwks_url=raw_config.get("supabase_jwks_url"),
        supabase_jwt_issuer=raw_config.get("supabase_jwt_issuer"),
        supabase_jwt_audience=raw_config.get("supabase_jwt_audience") or settings.supabase_jwt_audience,
    )


@lru_cache(maxsize=1)
def _get_supabase_auth_configs() -> tuple[SupabaseAuthConfig, ...]:
    configs = tuple(
        _config_from_mapping(database_id, raw_config)
        for database_id, raw_config in settings.supabase_auth_configs.items()
    )
    if configs:
        return configs

    if any(
        (
            settings.supabase_url,
            settings.supabase_jwt_secret,
            settings.supabase_anon_key,
            settings.supabase_publishable_key,
            settings.supabase_jwks_url,
            settings.supabase_jwt_issuer,
        )
    ):
        return (
            SupabaseAuthConfig(
                database_id="__default__",
                supabase_url=settings.supabase_url,
                supabase_jwt_secret=settings.supabase_jwt_secret,
                supabase_anon_key=settings.supabase_anon_key,
                supabase_publishable_key=settings.supabase_publishable_key,
                supabase_jwks_url=settings.supabase_jwks_url,
                supabase_jwt_issuer=settings.supabase_jwt_issuer,
                supabase_jwt_audience=settings.supabase_jwt_audience,
            ),
        )

    return ()


def _get_supabase_issuer(config: SupabaseAuthConfig) -> str | None:
    if config.supabase_jwt_issuer:
        return config.supabase_jwt_issuer
    if config.supabase_url:
        return f"{config.supabase_url}/auth/v1"
    return None


def _get_supabase_jwks_url(config: SupabaseAuthConfig) -> str | None:
    if config.supabase_jwks_url:
        return config.supabase_jwks_url
    if config.supabase_url:
        return f"{config.supabase_url}/auth/v1/.well-known/jwks.json"
    return None


def _get_supabase_api_key(config: SupabaseAuthConfig) -> str | None:
    return config.supabase_publishable_key or config.supabase_anon_key


def _decode_verified_jwt(
    token: str,
    key: Any,
    algorithms: list[str],
    config: SupabaseAuthConfig,
) -> dict[str, Any]:
    issuer = _get_supabase_issuer(config)
    audience = config.supabase_jwt_audience

    decode_kwargs: dict[str, Any] = {
        "jwt": token,
        "key": key,
        "algorithms": algorithms,
    }
    if issuer:
        decode_kwargs["issuer"] = issuer
    if audience:
        decode_kwargs["audience"] = audience

    return jwt.decode(**decode_kwargs)


@lru_cache(maxsize=32)
def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(
        jwks_url,
        cache_keys=True,
        cache_jwk_set=True,
        lifespan=600,
        timeout=settings.supabase_auth_timeout_seconds,
    )


def _verify_with_shared_secret(
    token: str,
    algorithm: str,
    config: SupabaseAuthConfig,
) -> dict[str, Any]:
    secret = config.supabase_jwt_secret
    if not secret:
        raise _auth_config_error(
            f"supabase_auth_configs[{config.database_id!r}].supabase_jwt_secret is required to verify HS* Supabase tokens locally."
        )
    try:
        return _decode_verified_jwt(token, secret, [algorithm], config)
    except InvalidTokenError as exc:
        raise _unauthorized("Invalid Supabase access token.") from exc


def _verify_with_jwks(
    token: str,
    algorithm: str,
    config: SupabaseAuthConfig,
) -> dict[str, Any]:
    jwks_url = _get_supabase_jwks_url(config)
    if not jwks_url:
        raise _auth_config_error(
            f"Set supabase_auth_configs[{config.database_id!r}].supabase_url or supabase_jwks_url to verify asymmetric Supabase tokens."
        )

    try:
        signing_key = _get_jwks_client(jwks_url).get_signing_key_from_jwt(token)
        return _decode_verified_jwt(token, signing_key.key, [algorithm], config)
    except InvalidTokenError as exc:
        raise _unauthorized("Invalid Supabase access token.") from exc
    except Exception as exc:
        raise _unauthorized("Unable to verify Supabase access token.") from exc


async def _verify_via_auth_server(token: str, config: SupabaseAuthConfig) -> dict[str, Any]:
    if not config.supabase_url:
        raise _auth_config_error(
            f"supabase_auth_configs[{config.database_id!r}].supabase_url is required for Supabase auth server token verification."
        )

    api_key = _get_supabase_api_key(config)
    if not api_key:
        raise _auth_config_error(
            f"Set supabase_auth_configs[{config.database_id!r}].supabase_publishable_key or supabase_anon_key to verify Supabase tokens via /auth/v1/user."
        )

    async with httpx.AsyncClient(timeout=settings.supabase_auth_timeout_seconds) as client:
        response = await client.get(
            f"{config.supabase_url}/auth/v1/user",
            headers={
                "apikey": api_key,
                "Authorization": f"Bearer {token}",
            },
        )

    if response.status_code != 200:
        raise _unauthorized("Invalid Supabase access token.")

    user = response.json()
    user_id = str(user.get("id") or "").strip()
    if not user_id:
        raise _unauthorized("Supabase user payload did not include an id.")

    return {
        "sub": user_id,
        "role": "authenticated",
        "email": user.get("email"),
        "app_metadata": user.get("app_metadata"),
        "user_metadata": user.get("user_metadata"),
    }


def _get_unverified_issuer(token: str) -> str | None:
    try:
        claims = jwt.decode(
            token,
            options={
                "verify_signature": False,
                "verify_exp": False,
                "verify_aud": False,
                "verify_iss": False,
            },
        )
    except InvalidTokenError:
        return None

    issuer = claims.get("iss") if isinstance(claims, dict) else None
    return issuer if isinstance(issuer, str) and issuer.strip() else None


def _candidate_configs(token: str, database_id: str | None) -> tuple[SupabaseAuthConfig, ...]:
    configs = _get_supabase_auth_configs()
    if not configs:
        raise _auth_config_error(
            "Set SUPABASE_AUTH_CONFIGS_JSON to map database_id values to Supabase auth configs."
        )

    if database_id:
        for config in configs:
            if config.database_id == database_id:
                return (config,)
        raise _auth_config_error(f"No Supabase auth config is configured for database_id {database_id!r}.")

    if len(configs) == 1:
        return configs

    issuer = _get_unverified_issuer(token)
    if issuer:
        issuer_matches = tuple(config for config in configs if _get_supabase_issuer(config) == issuer)
        if len(issuer_matches) == 1:
            return issuer_matches
        if len(issuer_matches) > 1:
            raise _bad_request(
                "database_id is required because multiple Supabase auth configs match this token issuer."
            )

    return configs


async def _verify_token_for_config(
    token: str,
    algorithm: str,
    config: SupabaseAuthConfig,
) -> dict[str, Any]:
    api_key = _get_supabase_api_key(config)

    if algorithm.startswith("HS"):
        if config.supabase_jwt_secret:
            try:
                return _verify_with_shared_secret(token, algorithm, config)
            except HTTPException:
                if config.supabase_url and api_key:
                    return await _verify_via_auth_server(token, config)
                raise
        return await _verify_via_auth_server(token, config)

    try:
        return _verify_with_jwks(token, algorithm, config)
    except HTTPException:
        if config.supabase_url and api_key:
            return await _verify_via_auth_server(token, config)
        raise


async def _verify_supabase_access_token(
    token: str,
    database_id: str | None,
) -> tuple[dict[str, Any], SupabaseAuthConfig]:
    try:
        header = jwt.get_unverified_header(token)
    except InvalidTokenError as exc:
        raise _unauthorized("Malformed Supabase access token.") from exc
    algorithm = str(header.get("alg") or "").strip()
    if not algorithm:
        raise _unauthorized("Supabase access token is missing an algorithm header.")

    candidates = _candidate_configs(token, database_id)
    successes: list[tuple[dict[str, Any], SupabaseAuthConfig]] = []
    auth_config_errors: list[HTTPException] = []
    unauthorized_errors: list[HTTPException] = []

    for config in candidates:
        try:
            claims = await _verify_token_for_config(token, algorithm, config)
        except HTTPException as exc:
            status_code = int(getattr(exc, "status_code", 500) or 500)
            if status_code >= 500:
                auth_config_errors.append(exc)
            else:
                unauthorized_errors.append(exc)
            continue
        successes.append((claims, config))

    if len(successes) == 1:
        return successes[0]
    if len(successes) > 1:
        raise _bad_request(
            "database_id is required because the Supabase token matched multiple auth configs."
        )
    if database_id and auth_config_errors:
        raise auth_config_errors[0]
    if auth_config_errors and not unauthorized_errors:
        raise auth_config_errors[0]
    raise _unauthorized("Invalid Supabase access token.")


def _build_authenticated_user(
    claims: dict[str, Any],
    config: SupabaseAuthConfig,
) -> dict[str, Any]:
    user_id = str(claims.get("sub") or "").strip()
    role = str(claims.get("role") or "").strip()
    if not user_id:
        raise _unauthorized("Supabase access token is missing sub.")
    if role and role != "authenticated":
        raise _unauthorized("Supabase access token must have role=authenticated.")

    email = claims.get("email")
    display_name = str(email).strip() if isinstance(email, str) and email.strip() else user_id

    return {
        "identity": user_id,
        "database_id": config.database_id,
        "display_name": display_name,
        "is_authenticated": True,
        "permissions": ["authenticated"],
        "auth_provider": "supabase",
        "email": email,
    }


async def verify_supabase_authorization(
    authorization: str | None,
    database_id: str | None = None,
) -> dict[str, Any]:
    """Verify a Supabase bearer token and return the authenticated user."""
    token = _extract_bearer_token(authorization)
    claims, config = await _verify_supabase_access_token(token, database_id)
    return _build_authenticated_user(claims, config)
