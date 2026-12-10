"""FastAPI entrypoint for SecondLook backend proxy."""

import asyncio
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.schemas import (
    COINGECKO_ATTRIBUTION,
    SecondLookRequest,
    SecondLookResponse,
    WalletMemory,
    WalletMemoryResponse,
)
from app.services.coingecko import CoinGeckoClient, parse_wallet_memory
from app.services.errors import ExtractionError, UpstreamAPIError
from app.services.extractor import extract_query, is_likely_solana_address
from app.services.solana_rpc import MintAuthorityInfo, fetch_mint_authorities
from app.services.verdict import evaluate_verdict


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
        app.state.http_client = client
        yield


app = FastAPI(
    title="SecondLook API",
    version="0.1.0",
    description="CoinGecko Onchain + Solana RPC risk check proxy for SecondLook.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_clients() -> tuple[httpx.AsyncClient, CoinGeckoClient, str]:
    settings = get_settings()
    http_client: httpx.AsyncClient = app.state.http_client
    cg_client = CoinGeckoClient(
        http_client=http_client,
        api_key=settings.coingecko_api_key,
        base_url=settings.coingecko_base_url,
    )
    return http_client, cg_client, settings.solana_rpc_url


async def _safe_wallet_memory(
    cg_client: CoinGeckoClient,
    wallet_address: str,
    target_mint: str | None = None,
    target_symbol: str | None = None,
) -> WalletMemory:
    try:
        balances_payload, pnl_payload = await cg_client.fetch_wallet_raw(wallet_address)
        return parse_wallet_memory(
            wallet_address=wallet_address,
            balances_payload=balances_payload,
            pnl_payload=pnl_payload,
            target_mint=target_mint,
            target_symbol=target_symbol,
        )
    except UpstreamAPIError as exc:
        return WalletMemory(
            wallet_address=wallet_address,
            has_history=False,
            error=str(exc),
        )


@app.get("/health")
async def health() -> dict[str, object]:
    """Return service health and configuration status without exposing secrets."""
    settings = get_settings()
    return {
        "status": "ok",
        "coingecko_configured": bool(settings.coingecko_api_key.strip()),
        "attribution": COINGECKO_ATTRIBUTION,
    }


@app.get("/api/wallet/{wallet_address}/memory", response_model=WalletMemoryResponse)
async def get_wallet_memory(wallet_address: str) -> WalletMemoryResponse:
    """Fetch Solana Wallet Memory summary for the Home Screen card."""
    cleaned = wallet_address.strip()
    if not is_likely_solana_address(cleaned):
        raise HTTPException(status_code=422, detail="Invalid Solana wallet address format.")

    _, cg_client, _ = _get_clients()
    try:
        balances_payload, pnl_payload = await cg_client.fetch_wallet_raw(cleaned)
    except UpstreamAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    memory = parse_wallet_memory(
        wallet_address=cleaned,
        balances_payload=balances_payload,
        pnl_payload=pnl_payload,
    )
    return WalletMemoryResponse(wallet_memory=memory, attribution=COINGECKO_ATTRIBUTION)


@app.post("/api/secondlook", response_model=SecondLookResponse)
async def run_secondlook(payload: SecondLookRequest) -> SecondLookResponse:
    """Extract token, inspect Solana pools + RPC authorities + Wallet Memory, and return verdict."""
    try:
        query_extracted, query_type = extract_query(payload.raw_text)
    except ExtractionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    wallet_address = payload.wallet_address.strip() if payload.wallet_address else None
    if wallet_address and not is_likely_solana_address(wallet_address):
        raise HTTPException(status_code=422, detail="Invalid wallet_address format.")

    http_client, cg_client, rpc_url = _get_clients()

    try:
        pool_result = await cg_client.lookup_solana_token(query_extracted, query_type)
    except UpstreamAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    selected_token = pool_result.selected_token

    rpc_task = (
        fetch_mint_authorities(http_client, rpc_url, selected_token.mint_address)
        if selected_token
        else asyncio.sleep(0, result=None)
    )
    wallet_task = (
        _safe_wallet_memory(
            cg_client,
            wallet_address=wallet_address,
            target_mint=selected_token.mint_address if selected_token else None,
            target_symbol=selected_token.symbol if selected_token else query_extracted,
        )
        if wallet_address
        else asyncio.sleep(0, result=None)
    )

    rpc_info: MintAuthorityInfo | None
    wallet_memory: WalletMemory | None
    rpc_info, wallet_memory = await asyncio.gather(rpc_task, wallet_task)

    verdict, safety_checks, reasons = evaluate_verdict(
        token=selected_token,
        copycat_count=pool_result.copycat_count,
        rpc_info=rpc_info,
    )

    return SecondLookResponse(
        verdict=verdict,
        query_extracted=query_extracted,
        query_type=query_type,
        token=selected_token,
        safety_checks=safety_checks,
        reasons=reasons,
        copycat_count=pool_result.copycat_count,
        wallet_memory=wallet_memory,
        attribution=COINGECKO_ATTRIBUTION,
    )
