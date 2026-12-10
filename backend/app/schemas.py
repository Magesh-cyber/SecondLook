"""Pydantic request and response schemas for SecondLook."""

from typing import Literal

from pydantic import BaseModel, Field

COINGECKO_ATTRIBUTION = "Data provided by CoinGecko"

VerdictType = Literal["SAFE", "WATCH", "AVOID"]
CheckStatus = Literal["pass", "warn", "fail", "info", "unknown"]
QueryType = Literal["mint", "ticker"]


class SecondLookRequest(BaseModel):
    """Request payload for running a SecondLook token & wallet check."""

    raw_text: str = Field(..., min_length=1, max_length=2000)
    wallet_address: str | None = Field(default=None, max_length=64)


class SafetyCheck(BaseModel):
    """Individual safety signal displayed in the SecondLook card."""

    id: str
    label: str
    status: CheckStatus
    detail: str


class TokenSnapshot(BaseModel):
    """Selected highest-liquidity authentic Solana pool and token summary."""

    symbol: str
    name: str
    mint_address: str
    pool_address: str | None = None
    pool_name: str | None = None
    dex_name: str | None = None
    price_usd: float | None = None
    price_change_24h_pct: float | None = None
    reserve_usd: float | None = None
    volume_24h_usd: float | None = None
    fdv_usd: float | None = None
    market_cap_usd: float | None = None
    pool_created_at: str | None = None
    pool_age_hours: float | None = None
    coingecko_coin_id: str | None = None
    image_url: str | None = None


class TokenHoldingPreview(BaseModel):
    """Compact holding row for the Home Screen Wallet Memory summary card."""

    symbol: str
    name: str
    mint_address: str
    balance: float
    value_usd: float | None = None


class WalletMemory(BaseModel):
    """Personal Solana wallet holdings and PnL memory."""

    wallet_address: str
    has_history: bool = False
    total_portfolio_usd: float | None = None
    total_holdings_count: int = 0
    current_holding_amount: float | None = None
    current_holding_usd: float | None = None
    token_realized_pnl_usd: float | None = None
    token_unrealized_pnl_usd: float | None = None
    token_buy_count: int = 0
    token_sell_count: int = 0
    total_realized_pnl_usd: float | None = None
    total_unrealized_pnl_usd: float | None = None
    win_rate_pct: float | None = None
    tracked_tokens_count: int = 0
    top_holdings: list[TokenHoldingPreview] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    error: str | None = None


class SecondLookResponse(BaseModel):
    """Structured SecondLook check verdict returned to the mobile app."""

    verdict: VerdictType
    query_extracted: str
    query_type: QueryType
    token: TokenSnapshot | None = None
    safety_checks: list[SafetyCheck] = Field(default_factory=list)
    reasons: list[str] = Field(default_factory=list)
    copycat_count: int = 0
    wallet_memory: WalletMemory | None = None
    attribution: str = COINGECKO_ATTRIBUTION


class WalletMemoryResponse(BaseModel):
    """Standalone Wallet Memory summary response for the Home Screen card."""

    wallet_memory: WalletMemory
    attribution: str = COINGECKO_ATTRIBUTION
