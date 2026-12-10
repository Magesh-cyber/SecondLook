"""CoinGecko Pro / Analyst Onchain API client and response parser."""

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

import httpx

from app.schemas import QueryType, TokenHoldingPreview, TokenSnapshot, WalletMemory
from app.services.errors import UpstreamAPIError


def _to_float(value: Any) -> float | None:
    """Safely convert CoinGecko numeric strings or numbers to float."""
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _to_int(value: Any, default: int = 0) -> int:
    """Safely convert numeric values to int."""
    if value is None or value == "":
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _compute_pool_age_hours(pool_created_at: str | None) -> float | None:
    """Return age in hours from an ISO 8601 timestamp."""
    if not pool_created_at:
        return None
    try:
        parsed = datetime.fromisoformat(pool_created_at.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        age = (datetime.now(timezone.utc) - parsed).total_seconds() / 3600.0
        return max(0.0, round(age, 2))
    except ValueError:
        return None


@dataclass(slots=True)
class PoolLookupResult:
    """Parsed token pool selection and copycat count from CoinGecko Onchain."""

    selected_token: TokenSnapshot | None
    copycat_count: int = 0
    candidate_mints: list[str] = field(default_factory=list)


class CoinGeckoClient:
    """Async client for CoinGecko Pro Onchain API."""

    def __init__(
        self,
        http_client: httpx.AsyncClient,
        api_key: str,
        base_url: str = "https://pro-api.coingecko.com/api/v3",
    ) -> None:
        self._client = http_client
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")

    def _headers(self) -> dict[str, str]:
        if not self._api_key:
            raise UpstreamAPIError(
                "COINGECKO_API_KEY is not configured in backend/.env.",
                status_code=503,
            )
        return {
            "x-cg-pro-api-key": self._api_key,
            "Accept": "application/json",
        }

    async def _get(
        self,
        path: str,
        params: dict[str, Any] | None = None,
        allow_not_found: bool = False,
    ) -> dict[str, Any] | None:
        url = f"{self._base_url}{path}"
        try:
            response = await self._client.get(url, headers=self._headers(), params=params)
        except httpx.HTTPError as exc:
            raise UpstreamAPIError(f"CoinGecko request failed: {exc}", status_code=502) from exc

        if allow_not_found and response.status_code == 404:
            return None
        if response.status_code in (401, 403):
            raise UpstreamAPIError(
                f"CoinGecko authentication/plan error ({response.status_code}). Check COINGECKO_API_KEY.",
                status_code=502,
            )
        if response.status_code == 429:
            raise UpstreamAPIError("CoinGecko API rate limit exceeded. Retry shortly.", status_code=429)
        if response.status_code >= 400:
            raise UpstreamAPIError(
                f"CoinGecko API returned HTTP {response.status_code}.",
                status_code=502,
            )
        try:
            return response.json()
        except ValueError as exc:
            raise UpstreamAPIError("CoinGecko returned invalid JSON.", status_code=502) from exc

    async def lookup_solana_token(self, query: str, query_type: QueryType) -> PoolLookupResult:
        """Find the highest-liquidity authentic Solana pool and detect copycat mints."""
        include_param = "base_token,quote_token,dex"
        if query_type == "mint":
            payload = await self._get(
                f"/onchain/networks/solana/tokens/{query}/pools",
                params={"include": include_param},
                allow_not_found=True,
            )
            if not payload or not payload.get("data"):
                # Handle DexScreener pool/pair addresses cleanly via /pools/{address}
                payload = await self._get(
                    f"/onchain/networks/solana/pools/{query}",
                    params={"include": include_param},
                    allow_not_found=True,
                )
            if not payload or not payload.get("data"):
                payload = await self._get(
                    "/onchain/search/pools",
                    params={"query": query, "network": "solana", "include": include_param},
                )
        else:
            payload = await self._get(
                "/onchain/search/pools",
                params={"query": query, "network": "solana", "include": include_param},
            )

        if not payload:
            return PoolLookupResult(selected_token=None)

        return parse_pool_lookup(payload=payload, query=query, query_type=query_type)

    async def fetch_wallet_raw(self, wallet_address: str) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
        """Fetch raw Solana wallet balances and PnL payloads concurrently."""
        balances_coro = self._get(
            f"/onchain/wallets/{wallet_address}/balances",
            params={"networks": "solana", "per_page": 50},
            allow_not_found=True,
        )
        pnl_coro = self._get(
            f"/onchain/wallets/{wallet_address}/pnl",
            params={"networks": "solana", "per_page": 100},
            allow_not_found=True,
        )
        balances_payload, pnl_payload = await asyncio.gather(balances_coro, pnl_coro)
        return balances_payload, pnl_payload


def _index_included(included: list[dict[str, Any]]) -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    """Build lookup maps for included token and dex resources."""
    tokens_by_id: dict[str, dict[str, Any]] = {}
    dexes_by_id: dict[str, str] = {}
    for item in included:
        item_type = item.get("type")
        item_id = item.get("id")
        attrs = item.get("attributes") or {}
        if not item_id:
            continue
        if item_type == "token":
            tokens_by_id[item_id] = attrs
        elif item_type == "dex":
            dexes_by_id[item_id] = attrs.get("name") or item_id
    return tokens_by_id, dexes_by_id


def parse_pool_lookup(payload: dict[str, Any], query: str, query_type: QueryType) -> PoolLookupResult:
    """Select the highest-liquidity authentic Solana pool and count copycats."""
    raw_data = payload.get("data")
    if isinstance(raw_data, dict):
        pools = [raw_data]
    else:
        pools = raw_data or []
    included = payload.get("included") or []
    tokens_by_id, dexes_by_id = _index_included(included)

    if not pools:
        return PoolLookupResult(selected_token=None)

    candidates: list[tuple[tuple[int, float, float], TokenSnapshot]] = []
    distinct_mints: set[str] = set()
    target_upper = query.upper()

    for pool in pools:
        pool_id = str(pool.get("id") or "")
        if pool_id and not pool_id.startswith("solana_"):
            # Guard against cross-chain bleed if search returns non-Solana results
            network_id = ((pool.get("relationships") or {}).get("network") or {}).get("data", {}).get("id")
            if network_id and network_id != "solana":
                continue

        attrs = pool.get("attributes") or {}
        rels = pool.get("relationships") or {}
        base_id = ((rels.get("base_token") or {}).get("data") or {}).get("id")
        quote_id = ((rels.get("quote_token") or {}).get("data") or {}).get("id")
        dex_id = ((rels.get("dex") or {}).get("data") or {}).get("id")

        base_token = tokens_by_id.get(base_id or "", {})
        quote_token = tokens_by_id.get(quote_id or "", {})

        if query_type == "mint":
            if base_token.get("address") == query:
                target_token = base_token
                is_quote_target = False
            elif quote_token.get("address") == query:
                target_token = quote_token
                is_quote_target = True
            elif attrs.get("address") == query and base_token.get("address"):
                # Resolved from a Solana pool/pair address (e.g. DexScreener pair URL);
                # always inspect the underlying base_token mint address.
                target_token = base_token
                is_quote_target = False
            else:
                continue
        else:
            base_sym = str(base_token.get("symbol") or "").upper()
            quote_sym = str(quote_token.get("symbol") or "").upper()
            if base_sym == target_upper:
                target_token = base_token
                is_quote_target = False
            elif quote_sym == target_upper:
                target_token = quote_token
                is_quote_target = True
            else:
                continue

        mint_addr = str(target_token.get("address") or "")
        if not mint_addr:
            continue
        distinct_mints.add(mint_addr)

        reserve_usd = _to_float(attrs.get("reserve_in_usd")) or 0.0
        volume_24h = _to_float((attrs.get("volume_usd") or {}).get("h24")) or 0.0
        price_usd = _to_float(
            attrs.get("quote_token_price_usd") if is_quote_target else attrs.get("base_token_price_usd")
        )
        price_change_24h = _to_float((attrs.get("price_change_percentage") or {}).get("h24"))
        pool_created_at = attrs.get("pool_created_at")
        coingecko_coin_id = target_token.get("coingecko_coin_id")

        dex_name = dexes_by_id.get(dex_id or "") or (dex_id.replace("solana_", "") if dex_id else None)
        snapshot = TokenSnapshot(
            symbol=str(target_token.get("symbol") or query),
            name=str(target_token.get("name") or target_token.get("symbol") or query),
            mint_address=mint_addr,
            pool_address=attrs.get("address"),
            pool_name=attrs.get("name"),
            dex_name=dex_name,
            price_usd=price_usd,
            price_change_24h_pct=price_change_24h,
            reserve_usd=reserve_usd if attrs.get("reserve_in_usd") is not None else None,
            volume_24h_usd=volume_24h if (attrs.get("volume_usd") or {}).get("h24") is not None else None,
            fdv_usd=_to_float(attrs.get("fdv_usd")),
            market_cap_usd=_to_float(attrs.get("market_cap_usd")),
            pool_created_at=pool_created_at,
            pool_age_hours=_compute_pool_age_hours(pool_created_at),
            coingecko_coin_id=coingecko_coin_id,
            image_url=target_token.get("image_url"),
        )
        auth_rank = 1 if coingecko_coin_id else 0
        candidates.append(((auth_rank, reserve_usd, volume_24h), snapshot))

    if not candidates:
        return PoolLookupResult(selected_token=None)

    candidates.sort(key=lambda item: item[0], reverse=True)
    selected = candidates[0][1]
    copycat_count = max(0, len(distinct_mints) - 1)
    return PoolLookupResult(
        selected_token=selected,
        copycat_count=copycat_count,
        candidate_mints=sorted(distinct_mints),
    )


def parse_wallet_memory(
    wallet_address: str,
    balances_payload: dict[str, Any] | None,
    pnl_payload: dict[str, Any] | None,
    target_mint: str | None = None,
    target_symbol: str | None = None,
) -> WalletMemory:
    """Parse CoinGecko wallet balances + PnL into WalletMemory and behavioral alerts."""
    bal_attrs = ((balances_payload or {}).get("data") or {}).get("attributes") or {}
    pnl_attrs = ((pnl_payload or {}).get("data") or {}).get("attributes") or {}

    balances = bal_attrs.get("balances") or []
    token_stats = pnl_attrs.get("token_stats") or []

    total_portfolio_usd = _to_float(bal_attrs.get("total_value_usd"))
    total_holdings_count = _to_int(bal_attrs.get("total_holdings"), default=len(balances))
    total_realized = _to_float(pnl_attrs.get("total_realized_pnl_usd"))
    total_unrealized = _to_float(pnl_attrs.get("total_unrealized_pnl_usd"))
    tracked_tokens = _to_int(pnl_attrs.get("total_tokens"), default=len(token_stats))

    has_history = bool(balances or token_stats or total_holdings_count > 0 or tracked_tokens > 0)

    top_holdings: list[TokenHoldingPreview] = []
    current_holding_amount: float | None = None
    current_holding_usd: float | None = None
    target_sym_upper = target_symbol.upper() if target_symbol else None

    for item in balances:
        addr = str(item.get("address") or "")
        sym = str(item.get("symbol") or "UNKNOWN")
        name = str(item.get("name") or sym)
        decimals = _to_int(item.get("decimals"), default=0)
        bal = _to_float(item.get("balance"))
        if bal is None and item.get("balance_raw") is not None:
            raw = _to_float(item.get("balance_raw"))
            if raw is not None:
                bal = raw / (10**decimals)
        bal = bal or 0.0
        val_usd = _to_float(item.get("value_usd"))

        if len(top_holdings) < 5 and bal > 0:
            top_holdings.append(
                TokenHoldingPreview(
                    symbol=sym,
                    name=name,
                    mint_address=addr,
                    balance=round(bal, 6),
                    value_usd=round(val_usd, 2) if val_usd is not None else None,
                )
            )

        matches_target = (target_mint and addr == target_mint) or (
            not target_mint and target_sym_upper and sym.upper() == target_sym_upper
        )
        if matches_target:
            current_holding_amount = bal
            current_holding_usd = val_usd

    token_realized: float | None = None
    token_unrealized: float | None = None
    token_buys = 0
    token_sells = 0
    wins = 0
    evaluated = 0

    for stat in token_stats:
        stat_addr = str(stat.get("address") or "")
        stat_sym = str(stat.get("symbol") or "").upper()
        r_pnl = _to_float(stat.get("realized_pnl_usd")) or 0.0
        u_pnl = _to_float(stat.get("unrealized_pnl_usd"))
        buys = _to_int(stat.get("total_buy_count"))
        sells = _to_int(stat.get("total_sell_count"))

        if buys > 0 or sells > 0:
            evaluated += 1
            if r_pnl + (u_pnl or 0.0) > 0:
                wins += 1

        matches_target = (target_mint and stat_addr == target_mint) or (
            not target_mint and target_sym_upper and stat_sym == target_sym_upper
        )
        if matches_target:
            token_realized = _to_float(stat.get("realized_pnl_usd"))
            token_unrealized = u_pnl
            token_buys = buys
            token_sells = sells

    win_rate_pct = round((wins / evaluated) * 100.0, 1) if evaluated > 0 else None
    warnings: list[str] = []

    if current_holding_amount is not None and current_holding_amount > 0:
        usd_text = f" (${current_holding_usd:,.2f})" if current_holding_usd is not None else ""
        warnings.append(
            f"You already hold {current_holding_amount:,.4g} {target_symbol or 'tokens'}{usd_text} — check concentration before adding."
        )

    if token_realized is not None or token_unrealized is not None:
        r_val = token_realized or 0.0
        u_val = token_unrealized or 0.0
        net_token = r_val + u_val
        if net_token < 0:
            warnings.append(
                f"Past history on this token: ${net_token:,.2f} net PnL ({token_buys} buys / {token_sells} sells). Beware revenge trading."
            )
        elif token_buys > 0 or token_sells > 0:
            warnings.append(
                f"Past history on this token: +${net_token:,.2f} net PnL ({token_buys} buys / {token_sells} sells)."
            )

    if win_rate_pct is not None and evaluated >= 3 and win_rate_pct < 45.0:
        warnings.append(
            f"Solana win rate is {win_rate_pct:.1f}% across {evaluated} traded tokens — consider a cooldown before aping."
        )
    elif total_realized is not None and total_realized < -100.0:
        warnings.append(
            f"Wallet realized Solana PnL is -${abs(total_realized):,.2f} — stay disciplined with position sizing."
        )

    return WalletMemory(
        wallet_address=wallet_address,
        has_history=has_history,
        total_portfolio_usd=round(total_portfolio_usd, 2) if total_portfolio_usd is not None else None,
        total_holdings_count=total_holdings_count,
        current_holding_amount=round(current_holding_amount, 6) if current_holding_amount is not None else None,
        current_holding_usd=round(current_holding_usd, 2) if current_holding_usd is not None else None,
        token_realized_pnl_usd=round(token_realized, 2) if token_realized is not None else None,
        token_unrealized_pnl_usd=round(token_unrealized, 2) if token_unrealized is not None else None,
        token_buy_count=token_buys,
        token_sell_count=token_sells,
        total_realized_pnl_usd=round(total_realized, 2) if total_realized is not None else None,
        total_unrealized_pnl_usd=round(total_unrealized, 2) if total_unrealized is not None else None,
        win_rate_pct=win_rate_pct,
        tracked_tokens_count=tracked_tokens,
        top_holdings=top_holdings,
        warnings=warnings,
    )
