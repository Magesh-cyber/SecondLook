"""Solana JSON-RPC client for mint and freeze authority inspection."""

from dataclasses import dataclass

import httpx


@dataclass(slots=True)
class MintAuthorityInfo:
    """Result of getAccountInfo(jsonParsed) on an SPL Token / Token-2022 mint."""

    mint_address: str
    mint_authority: str | None = None
    freeze_authority: str | None = None
    decimals: int | None = None
    program: str | None = None
    rpc_ok: bool = False
    error: str | None = None


async def fetch_mint_authorities(
    client: httpx.AsyncClient,
    rpc_url: str,
    mint_address: str,
) -> MintAuthorityInfo:
    """Query Solana RPC getAccountInfo (jsonParsed) to inspect mint/freeze authorities."""
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "getAccountInfo",
        "params": [mint_address, {"encoding": "jsonParsed"}],
    }
    try:
        response = await client.post(rpc_url, json=payload)
        response.raise_for_status()
        body = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        return MintAuthorityInfo(
            mint_address=mint_address,
            rpc_ok=False,
            error=f"Solana RPC unavailable: {exc}",
        )

    if "error" in body and body["error"]:
        err_msg = body["error"].get("message", "Unknown RPC error")
        return MintAuthorityInfo(mint_address=mint_address, rpc_ok=False, error=err_msg)

    value = (body.get("result") or {}).get("value")
    if not value:
        return MintAuthorityInfo(
            mint_address=mint_address,
            rpc_ok=False,
            error="Mint account not found on Solana RPC",
        )

    data = value.get("data")
    if not isinstance(data, dict):
        return MintAuthorityInfo(
            mint_address=mint_address,
            rpc_ok=False,
            error="Mint account is not jsonParsed",
        )

    parsed = data.get("parsed") or {}
    info = parsed.get("info") or {}
    return MintAuthorityInfo(
        mint_address=mint_address,
        mint_authority=info.get("mintAuthority"),
        freeze_authority=info.get("freezeAuthority"),
        decimals=info.get("decimals"),
        program=data.get("program"),
        rpc_ok=True,
    )
