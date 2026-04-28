"""Supabase bearer-token verification for the authenticated proxy."""

from __future__ import annotations

from functools import lru_cache
from typing import Any

import httpx
import jwt
from jwt import InvalidTokenError, PyJWKClient
from starlette.exceptions import HTTPException

from settings import settings


def _auth_config_error(detail: str) -> HTTPException:
    return HTTPException(status_code=500, detail=detail)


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


def _get_supabase_issuer() -> str | None:
    if settings.supabase_jwt_issuer:
        return settings.supabase_jwt_issuer
    if settings.supabase_url:
        return f"{settings.supabase_url}/auth/v1"
    return None


def _get_supabase_jwks_url() -> str | None:
    if settings.supabase_jwks_url:
        return settings.supabase_jwks_url
    if settings.supabase_url:
        return f"{settings.supabase_url}/auth/v1/.well-known/jwks.json"
    return None


def _get_supabase_api_key() -> str | None:
    return settings.supabase_publishable_key or settings.supabase_anon_key


def _decode_verified_jwt(token: str, key: Any, algorithms: list[str]) -> dict[str, Any]:
    issuer = _get_supabase_issuer()
    audience = settings.supabase_jwt_audience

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


@lru_cache(maxsize=1)
def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(
        jwks_url,
        cache_keys=True,
        cache_jwk_set=True,
        lifespan=600,
        timeout=settings.supabase_auth_timeout_seconds,
    )


def _verify_with_shared_secret(token: str, algorithm: str) -> dict[str, Any]:
    secret = settings.supabase_jwt_secret
    if not secret:
        raise _auth_config_error(
            "SUPABASE_JWT_SECRET is required to verify HS* Supabase tokens locally."
        )
    try:
        return _decode_verified_jwt(token, secret, [algorithm])
    except InvalidTokenError as exc:
        raise _unauthorized("Invalid Supabase access token.") from exc


def _verify_with_jwks(token: str, algorithm: str) -> dict[str, Any]:
    jwks_url = _get_supabase_jwks_url()
    if not jwks_url:
        raise _auth_config_error(
            "Set SUPABASE_URL or SUPABASE_JWKS_URL to verify asymmetric Supabase tokens."
        )

    try:
        signing_key = _get_jwks_client(jwks_url).get_signing_key_from_jwt(token)
        return _decode_verified_jwt(token, signing_key.key, [algorithm])
    except InvalidTokenError as exc:
        raise _unauthorized("Invalid Supabase access token.") from exc
    except Exception as exc:
        raise _unauthorized("Unable to verify Supabase access token.") from exc


async def _verify_via_auth_server(token: str) -> dict[str, Any]:
    if not settings.supabase_url:
        raise _auth_config_error(
            "SUPABASE_URL is required for Supabase auth server token verification."
        )

    api_key = _get_supabase_api_key()
    if not api_key:
        raise _auth_config_error(
            "Set SUPABASE_PUBLISHABLE_KEY or SUPABASE_ANON_KEY to verify Supabase tokens via /auth/v1/user."
        )

    async with httpx.AsyncClient(timeout=settings.supabase_auth_timeout_seconds) as client:
        response = await client.get(
            f"{settings.supabase_url}/auth/v1/user",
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


async def _verify_supabase_access_token(token: str) -> dict[str, Any]:
    try:
        header = jwt.get_unverified_header(token)
    except InvalidTokenError as exc:
        raise _unauthorized("Malformed Supabase access token.") from exc
    algorithm = str(header.get("alg") or "").strip()
    if not algorithm:
        raise _unauthorized("Supabase access token is missing an algorithm header.")

    api_key = _get_supabase_api_key()

    if algorithm.startswith("HS"):
        if settings.supabase_jwt_secret:
            try:
                return _verify_with_shared_secret(token, algorithm)
            except HTTPException:
                if settings.supabase_url and api_key:
                    return await _verify_via_auth_server(token)
                raise
        return await _verify_via_auth_server(token)

    try:
        return _verify_with_jwks(token, algorithm)
    except HTTPException:
        if settings.supabase_url and api_key:
            return await _verify_via_auth_server(token)
        raise


def _build_authenticated_user(claims: dict[str, Any]) -> dict[str, Any]:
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
        "display_name": display_name,
        "is_authenticated": True,
        "permissions": ["authenticated"],
        "auth_provider": "supabase",
        "email": email,
    }


async def verify_supabase_authorization(
    authorization: str | None,
) -> dict[str, Any]:
    """Verify a Supabase bearer token and return the authenticated user."""
    token = _extract_bearer_token(authorization)
    claims = await _verify_supabase_access_token(token)
    return _build_authenticated_user(claims)
