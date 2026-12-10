"""Unit and endpoint tests for SecondLook FastAPI backend."""

from datetime import datetime, timedelta, timezone

import pytest
import respx
from fastapi.testclient import TestClient
from httpx import Response

from app.config import Settings, get_settings
from app.main import app
from app.schemas import TokenSnapshot
from app.services.coingecko import parse_pool_lookup, parse_wallet_memory
from app.services.errors import ExtractionError
from app.services.extractor import extract_query
from app.services.solana_rpc import MintAuthorityInfo
from app.services.verdict import evaluate_verdict


def _iso_hours_ago(hours: float) -> str:
    return (datetime.now(timezone.utc) - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")


def test_extract_query_mint_and_cashtag() -> None:
    bonk_mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
    val, kind = extract_query(f"Check out {bonk_mint} right now!")
    assert val == bonk_mint
    assert kind == "mint"

    val, kind = extract_query("Apeing into $BONK before breakout")
    assert val == "BONK"
    assert kind == "ticker"

    val, kind = extract_query("tslax")
    assert val == "TSLAX"
    assert kind == "ticker"

    with pytest.raises(ExtractionError):
        extract_query("nothing actionable here at all")


def test_pool_lookup_selects_highest_liquidity_authentic_and_counts_copycats() -> None:
    payload = {
        "data": [
            {
                "id": "solana_pool_copycat",
                "type": "pool",
                "attributes": {
                    "address": "PoolCopy111111111111111111111111111111111",
                    "name": "BONK / SOL",
                    "pool_created_at": _iso_hours_ago(2),
                    "base_token_price_usd": "0.00001",
                    "reserve_in_usd": "999999.0",
                    "volume_usd": {"h24": "5000"},
                    "price_change_percentage": {"h24": "12.0"},
                },
                "relationships": {
                    "base_token": {"data": {"id": "solana_FakeBonkMint11111111111111111111111"}},
                    "quote_token": {"data": {"id": "solana_So11111111111111111111111111111111111111112"}},
                    "dex": {"data": {"id": "solana_pumpswap"}},
                },
            },
            {
                "id": "solana_pool_real",
                "type": "pool",
                "attributes": {
                    "address": "PoolReal111111111111111111111111111111111",
                    "name": "BONK / SOL",
                    "pool_created_at": _iso_hours_ago(2000),
                    "base_token_price_usd": "0.00002",
                    "reserve_in_usd": "450000.0",
                    "volume_usd": {"h24": "1250000"},
                    "price_change_percentage": {"h24": "4.5"},
                },
                "relationships": {
                    "base_token": {"data": {"id": "solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"}},
                    "quote_token": {"data": {"id": "solana_So11111111111111111111111111111111111111112"}},
                    "dex": {"data": {"id": "solana_raydium"}},
                },
            },
        ],
        "included": [
            {
                "id": "solana_FakeBonkMint11111111111111111111111",
                "type": "token",
                "attributes": {
                    "address": "FakeBonkMint11111111111111111111111",
                    "name": "Fake Bonk",
                    "symbol": "BONK",
                    "coingecko_coin_id": None,
                },
            },
            {
                "id": "solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
                "type": "token",
                "attributes": {
                    "address": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
                    "name": "Bonk",
                    "symbol": "BONK",
                    "coingecko_coin_id": "bonk",
                },
            },
            {
                "id": "solana_raydium",
                "type": "dex",
                "attributes": {"name": "Raydium"},
            },
            {
                "id": "solana_pumpswap",
                "type": "dex",
                "attributes": {"name": "PumpSwap"},
            },
        ],
    }

    result = parse_pool_lookup(payload, "BONK", "ticker")
    assert result.selected_token is not None
    assert result.selected_token.mint_address == "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
    assert result.selected_token.dex_name == "Raydium"
    assert result.copycat_count == 1


def test_stablecoin_and_rwa_authority_rule() -> None:
    usdc = TokenSnapshot(
        symbol="USDC",
        name="USD Coin",
        mint_address="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        reserve_usd=5_000_000.0,
        pool_age_hours=5000.0,
        coingecko_coin_id="usd-coin",
    )
    rpc_active = MintAuthorityInfo(
        mint_address=usdc.mint_address,
        mint_authority="2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9",
        freeze_authority="3sNBr7kMccME5D55xNgsmWCdVN3eM97pY5u7W8iS7w99",
        rpc_ok=True,
    )
    verdict, checks, _ = evaluate_verdict(usdc, copycat_count=0, rpc_info=rpc_active)
    assert verdict == "SAFE"
    auth_check = next(c for c in checks if c.id == "authorities")
    assert auth_check.status == "info"

    tslax = TokenSnapshot(
        symbol="TSLAx",
        name="Tesla xStock",
        mint_address="XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
        reserve_usd=250_000.0,
        pool_age_hours=720.0,
        coingecko_coin_id="tesla-xstock",
    )
    verdict_rwa, checks_rwa, _ = evaluate_verdict(tslax, copycat_count=0, rpc_info=rpc_active)
    assert verdict_rwa == "SAFE"
    assert next(c for c in checks_rwa if c.id == "authorities").status == "info"

    unverified = TokenSnapshot(
        symbol="SCAM",
        name="Scam Token",
        mint_address="ScamMint11111111111111111111111111111111111",
        reserve_usd=75_000.0,
        pool_age_hours=200.0,
        coingecko_coin_id=None,
    )
    verdict_unverified, checks_unverified, _ = evaluate_verdict(unverified, copycat_count=0, rpc_info=rpc_active)
    assert verdict_unverified == "AVOID"
    assert next(c for c in checks_unverified if c.id == "authorities").status == "fail"


def test_parse_wallet_memory_computes_holdings_and_warnings() -> None:
    balances_payload = {
        "data": {
            "attributes": {
                "total_value_usd": "1250.50",
                "total_holdings": 2,
                "balances": [
                    {
                        "network": "solana",
                        "address": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
                        "symbol": "BONK",
                        "name": "Bonk",
                        "decimals": 5,
                        "balance_raw": "100000000",
                        "balance": None,
                        "value_usd": "250.50",
                    }
                ],
            }
        }
    }
    pnl_payload = {
        "data": {
            "attributes": {
                "total_realized_pnl_usd": "-320.0",
                "total_unrealized_pnl_usd": "-40.0",
                "total_tokens": 3,
                "token_stats": [
                    {
                        "address": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
                        "symbol": "BONK",
                        "realized_pnl_usd": "-180.0",
                        "unrealized_pnl_usd": "-20.0",
                        "total_buy_count": 4,
                        "total_sell_count": 2,
                    },
                    {
                        "address": "Mint2",
                        "symbol": "FOO",
                        "realized_pnl_usd": "-100.0",
                        "unrealized_pnl_usd": "0",
                        "total_buy_count": 1,
                        "total_sell_count": 1,
                    },
                    {
                        "address": "Mint3",
                        "symbol": "BAR",
                        "realized_pnl_usd": "50.0",
                        "unrealized_pnl_usd": "0",
                        "total_buy_count": 1,
                        "total_sell_count": 1,
                    },
                ],
            }
        }
    }

    memory = parse_wallet_memory(
        wallet_address="Wallet1111111111111111111111111111111111111",
        balances_payload=balances_payload,
        pnl_payload=pnl_payload,
        target_mint="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
        target_symbol="BONK",
    )
    assert memory.has_history is True
    assert memory.current_holding_amount == 1000.0
    assert memory.token_realized_pnl_usd == -180.0
    assert memory.win_rate_pct == 33.3
    assert len(memory.warnings) == 3


@respx.mock
def test_post_secondlook_end_to_end(monkeypatch: pytest.MonkeyPatch) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("COINGECKO_API_KEY", "test-key")
    monkeypatch.setenv("COINGECKO_BASE_URL", "https://pro-api.coingecko.com/api/v3")
    monkeypatch.setenv("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com")

    bonk_mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
    wallet = "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH"

    respx.get("https://pro-api.coingecko.com/api/v3/onchain/search/pools").mock(
        return_value=Response(
            200,
            json={
                "data": [
                    {
                        "id": "solana_pool_1",
                        "type": "pool",
                        "attributes": {
                            "address": "Pool1",
                            "name": "BONK / SOL",
                            "pool_created_at": _iso_hours_ago(500),
                            "base_token_price_usd": "0.000025",
                            "reserve_in_usd": "1200000",
                            "volume_usd": {"h24": "900000"},
                            "price_change_percentage": {"h24": "3.1"},
                        },
                        "relationships": {
                            "base_token": {"data": {"id": f"solana_{bonk_mint}"}},
                            "quote_token": {"data": {"id": "solana_SOL"}},
                            "dex": {"data": {"id": "solana_raydium"}},
                        },
                    }
                ],
                "included": [
                    {
                        "id": f"solana_{bonk_mint}",
                        "type": "token",
                        "attributes": {
                            "address": bonk_mint,
                            "name": "Bonk",
                            "symbol": "BONK",
                            "coingecko_coin_id": "bonk",
                        },
                    },
                    {
                        "id": "solana_raydium",
                        "type": "dex",
                        "attributes": {"name": "Raydium"},
                    },
                ],
            },
        )
    )
    respx.post("https://api.mainnet-beta.solana.com").mock(
        return_value=Response(
            200,
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "result": {
                    "value": {
                        "data": {
                            "program": "spl-token",
                            "parsed": {
                                "info": {
                                    "decimals": 5,
                                    "mintAuthority": None,
                                    "freezeAuthority": None,
                                }
                            },
                        }
                    }
                },
            },
        )
    )
    respx.get(f"https://pro-api.coingecko.com/api/v3/onchain/wallets/{wallet}/balances").mock(
        return_value=Response(200, json={"data": {"attributes": {"total_value_usd": "0", "total_holdings": 0, "balances": []}}})
    )
    respx.get(f"https://pro-api.coingecko.com/api/v3/onchain/wallets/{wallet}/pnl").mock(
        return_value=Response(200, json={"data": {"attributes": {"total_realized_pnl_usd": "0", "total_unrealized_pnl_usd": "0", "total_tokens": 0, "token_stats": []}}})
    )

    with TestClient(app) as client:
        resp = client.post("/api/secondlook", json={"raw_text": "Check $BONK", "wallet_address": wallet})

    assert resp.status_code == 200
    body = resp.json()
    assert body["verdict"] == "SAFE"
    assert body["token"]["dex_name"] == "Raydium"
    assert body["attribution"] == "Data provided by CoinGecko"
    assert body["wallet_memory"]["has_history"] is False
    get_settings.cache_clear()


def test_extract_query_urls_and_noisy_ocr() -> None:
    mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
    pool = "31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777"

    assert extract_query(f"Check this gem https://dexscreener.com/solana/{pool}?maker=foo") == (pool, "mint")
    assert extract_query(f"https://birdeye.so/token/{mint}?chain=solana") == (mint, "mint")
    assert extract_query(f"https://solscan.io/token/{mint}") == (mint, "mint")
    assert extract_query(f"https://pump.fun/coin/{mint}") == (mint, "mint")
    assert extract_query(
        f"https://jup.ag/swap/So11111111111111111111111111111111111111112-{mint}"
    ) == (mint, "mint")

    noisy_ocr_pair = "BUY SELL USD VOL MCAP 24H 10:30 AM PM\nBONK / SOL\nPRICE $0.000019\nLIQ 188K"
    assert extract_query(noisy_ocr_pair) == ("BONK", "ticker")

    noisy_ocr_cashtag = "BUY SELL USD VOL MCAP 24H PM\nCheck $USD value vs $TSLAx chart"
    assert extract_query(noisy_ocr_cashtag) == ("TSLAX", "ticker")

    with pytest.raises(ExtractionError):
        extract_query("BUY SELL USD VOL MCAP FDV 24H 1H AM PM UTC")


@respx.mock
def test_dexscreener_pool_address_resolves_base_token_mint_for_rpc(monkeypatch: pytest.MonkeyPatch) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("COINGECKO_API_KEY", "test-key")
    monkeypatch.setenv("COINGECKO_BASE_URL", "https://pro-api.coingecko.com/api/v3")
    monkeypatch.setenv("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com")

    pool_addr = "31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777"
    bonk_mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"

    respx.get(f"https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/{pool_addr}/pools").mock(
        return_value=Response(404, json={"error": "not found"})
    )
    respx.get(f"https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/{pool_addr}").mock(
        return_value=Response(
            200,
            json={
                "data": {
                    "id": f"solana_{pool_addr}",
                    "type": "pool",
                    "attributes": {
                        "address": pool_addr,
                        "name": "Bonk / USDC",
                        "pool_created_at": _iso_hours_ago(500),
                        "base_token_price_usd": "0.000019",
                        "reserve_in_usd": "188000",
                        "volume_usd": {"h24": "240000"},
                        "price_change_percentage": {"h24": "-1.5"},
                    },
                    "relationships": {
                        "base_token": {"data": {"id": f"solana_{bonk_mint}"}},
                        "quote_token": {"data": {"id": "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"}},
                        "dex": {"data": {"id": "solana_meteora"}},
                    },
                },
                "included": [
                    {
                        "id": f"solana_{bonk_mint}",
                        "type": "token",
                        "attributes": {
                            "address": bonk_mint,
                            "name": "Bonk",
                            "symbol": "BONK",
                            "coingecko_coin_id": "bonk",
                        },
                    },
                    {
                        "id": "solana_meteora",
                        "type": "dex",
                        "attributes": {"name": "Meteora"},
                    },
                ],
            },
        )
    )

    rpc_route = respx.post("https://api.mainnet-beta.solana.com").mock(
        return_value=Response(
            200,
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "result": {
                    "value": {
                        "data": {
                            "program": "spl-token",
                            "parsed": {"info": {"decimals": 5, "mintAuthority": None, "freezeAuthority": None}},
                        }
                    }
                },
            },
        )
    )

    with TestClient(app) as client:
        resp = client.post("/api/secondlook", json={"raw_text": f"https://dexscreener.com/solana/{pool_addr}"})

    assert resp.status_code == 200
    body = resp.json()
    assert body["verdict"] == "SAFE"
    assert body["token"]["mint_address"] == bonk_mint
    assert rpc_route.called
    assert bonk_mint in rpc_route.calls[0].request.content.decode()
    assert pool_addr not in rpc_route.calls[0].request.content.decode()
    get_settings.cache_clear()
