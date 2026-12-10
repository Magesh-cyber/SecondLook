"""Risk verdict engine combining CoinGecko pool metrics and Solana RPC checks."""

from app.schemas import SafetyCheck, TokenSnapshot, VerdictType
from app.services.solana_rpc import MintAuthorityInfo

# Verified CoinGecko IDs for regulated stablecoins & tokenized stocks/RWAs where
# issuer-controlled mint/freeze authority is expected and must NOT trigger AVOID.
VERIFIED_ISSUER_MANAGED_COIN_IDS = {
    "usd-coin",
    "tether",
    "paypal-usd",
    "first-digital-usd",
    "euro-coin",
    "usds",
    "ondo-us-dollar-yield",
    "ondo-u-s-dollar-token",
    "paxos-standard",
    "true-usd",
    "gemini-dollar",
    "circle-usyc",
    "blackrock-usd-institutional-digital-liquidity-fund",
}

ISSUER_MANAGED_NAME_KEYWORDS = (
    "xstock",
    "tokenized",
    "ondo",
    "backed",
    "usd coin",
    "tether",
    "paypal usd",
    "euro coin",
)

VERIFIED_XSTOCK_SYMBOLS = {
    "TSLAX",
    "NVDAX",
    "AAPLX",
    "GOOGLX",
    "METAX",
    "AMZNX",
    "MSFTX",
    "SPYX",
    "QQQX",
    "COINX",
    "HOODX",
    "MSTRX",
    "CRCLX",
}

LOW_LIQUIDITY_AVOID_USD = 10_000.0
LOW_LIQUIDITY_WATCH_USD = 50_000.0
YOUNG_POOL_AVOID_HOURS = 24.0
YOUNG_POOL_WATCH_HOURS = 168.0  # 7 days


def is_verified_issuer_managed(token: TokenSnapshot) -> bool:
    """Return True for verified CoinGecko-mapped stablecoins or tokenized RWAs/stocks."""
    if not token.coingecko_coin_id:
        return False
    coin_id = token.coingecko_coin_id.lower()
    if coin_id in VERIFIED_ISSUER_MANAGED_COIN_IDS:
        return True
    symbol_upper = token.symbol.upper()
    if symbol_upper in VERIFIED_XSTOCK_SYMBOLS or (symbol_upper.endswith("X") and len(symbol_upper) >= 4 and "xstock" in coin_id):
        return True
    name_lower = token.name.lower()
    return any(keyword in name_lower or keyword in coin_id for keyword in ISSUER_MANAGED_NAME_KEYWORDS)


def evaluate_verdict(
    token: TokenSnapshot | None,
    copycat_count: int,
    rpc_info: MintAuthorityInfo | None,
) -> tuple[VerdictType, list[SafetyCheck], list[str]]:
    """Evaluate SAFE / WATCH / AVOID verdict with plain-English safety checks."""
    if token is None:
        check = SafetyCheck(
            id="pool_lookup",
            label="Solana Pool Lookup",
            status="fail",
            detail="No active Solana liquidity pool found on CoinGecko Onchain.",
        )
        return "AVOID", [check], ["No verified or active Solana liquidity pool was found for this query."]

    checks: list[SafetyCheck] = []
    reasons: list[str] = []
    has_avoid = False
    has_watch = False

    # 1. CoinGecko authenticity & copycat check
    if token.coingecko_coin_id:
        if copycat_count > 0:
            checks.append(
                SafetyCheck(
                    id="copycats",
                    label="Authenticity & Copycats",
                    status="info",
                    detail=(
                        f"Selected CoinGecko-verified asset ({token.coingecko_coin_id}); "
                        f"{copycat_count} unverified/competing mint(s) share this ticker on Solana."
                    ),
                )
            )
            reasons.append(
                f"Selected verified {token.symbol} pool, but {copycat_count} copycat/competing mint(s) also use ${token.symbol}."
            )
        else:
            checks.append(
                SafetyCheck(
                    id="copycats",
                    label="Authenticity & Copycats",
                    status="pass",
                    detail=f"Mapped to CoinGecko asset '{token.coingecko_coin_id}' with no competing Solana mints in search.",
                )
            )
    else:
        if copycat_count > 0:
            has_watch = True
            checks.append(
                SafetyCheck(
                    id="copycats",
                    label="Authenticity & Copycats",
                    status="warn",
                    detail=f"Not mapped on CoinGecko; {copycat_count} other mint(s) share this ticker on Solana.",
                )
            )
            reasons.append(
                f"Token is unverified on CoinGecko and {copycat_count} competing mint(s) share this ticker."
            )
        else:
            has_watch = True
            checks.append(
                SafetyCheck(
                    id="copycats",
                    label="Authenticity & Copycats",
                    status="warn",
                    detail="Token is not mapped to an official CoinGecko coin ID yet.",
                )
            )
            reasons.append("Token has no official CoinGecko coin ID mapping.")

    # 2. Liquidity check
    reserve = token.reserve_usd
    if reserve is None:
        has_watch = True
        checks.append(
            SafetyCheck(
                id="liquidity",
                label="Pool Liquidity",
                status="unknown",
                detail="Pool liquidity USD was not reported.",
            )
        )
        reasons.append("Pool liquidity data is unavailable.")
    elif reserve < LOW_LIQUIDITY_AVOID_USD:
        has_avoid = True
        checks.append(
            SafetyCheck(
                id="liquidity",
                label="Pool Liquidity",
                status="fail",
                detail=f"Very thin pool liquidity (${reserve:,.0f} USD; high slippage/rug risk).",
            )
        )
        reasons.append(f"Critically low liquidity (${reserve:,.0f} USD < $10,000).")
    elif reserve < LOW_LIQUIDITY_WATCH_USD:
        has_watch = True
        checks.append(
            SafetyCheck(
                id="liquidity",
                label="Pool Liquidity",
                status="warn",
                detail=f"Moderate/thin liquidity (${reserve:,.0f} USD; watch slippage).",
            )
        )
        reasons.append(f"Moderate liquidity (${reserve:,.0f} USD < $50,000).")
    else:
        checks.append(
            SafetyCheck(
                id="liquidity",
                label="Pool Liquidity",
                status="pass",
                detail=f"Strong pool liquidity (${reserve:,.0f} USD).",
            )
        )

    # 3. Pool age check
    age_hours = token.pool_age_hours
    if age_hours is None:
        checks.append(
            SafetyCheck(
                id="pool_age",
                label="Pool Age",
                status="unknown",
                detail="Pool creation timestamp was not reported.",
            )
        )
    elif age_hours < YOUNG_POOL_AVOID_HOURS:
        has_avoid = True
        checks.append(
            SafetyCheck(
                id="pool_age",
                label="Pool Age",
                status="fail",
                detail=f"Brand-new pool ({age_hours:.1f} hours old; < 24h launch risk).",
            )
        )
        reasons.append(f"Pool is only {age_hours:.1f} hours old (< 24 hours).")
    elif age_hours < YOUNG_POOL_WATCH_HOURS:
        has_watch = True
        days = age_hours / 24.0
        checks.append(
            SafetyCheck(
                id="pool_age",
                label="Pool Age",
                status="warn",
                detail=f"Young pool ({days:.1f} days old; < 7 days).",
            )
        )
        reasons.append(f"Pool is {days:.1f} days old (< 7 days).")
    else:
        days = age_hours / 24.0
        checks.append(
            SafetyCheck(
                id="pool_age",
                label="Pool Age",
                status="pass",
                detail=f"Established pool ({days:.0f} days old).",
            )
        )

    # 4. Solana RPC mint & freeze authority check
    if rpc_info is None or not rpc_info.rpc_ok:
        detail = rpc_info.error if rpc_info and rpc_info.error else "Solana RPC check could not be completed."
        checks.append(
            SafetyCheck(
                id="authorities",
                label="Mint & Freeze Authority",
                status="unknown",
                detail=detail,
            )
        )
    else:
        mint_active = rpc_info.mint_authority is not None
        freeze_active = rpc_info.freeze_authority is not None
        issuer_managed = is_verified_issuer_managed(token)

        if not mint_active and not freeze_active:
            checks.append(
                SafetyCheck(
                    id="authorities",
                    label="Mint & Freeze Authority",
                    status="pass",
                    detail="Mint and freeze authorities are both revoked (null).",
                )
            )
        elif issuer_managed:
            active_list = [
                name
                for name, flag in (("mint authority", mint_active), ("freeze authority", freeze_active))
                if flag
            ]
            checks.append(
                SafetyCheck(
                    id="authorities",
                    label="Mint & Freeze Authority",
                    status="info",
                    detail=(
                        f"Issuer-managed verified asset ({token.coingecko_coin_id}): "
                        f"active {' & '.join(active_list)} is expected for regulated reserves/compliance."
                    ),
                )
            )
        elif not token.coingecko_coin_id:
            has_avoid = True
            active_list = [
                name
                for name, flag in (("mint authority", mint_active), ("freeze authority", freeze_active))
                if flag
            ]
            checks.append(
                SafetyCheck(
                    id="authorities",
                    label="Mint & Freeze Authority",
                    status="fail",
                    detail=f"Unverified token has active {' & '.join(active_list)} on Solana.",
                )
            )
            reasons.append(f"Unverified token retains active {' and '.join(active_list)}.")
        else:
            has_watch = True
            active_list = [
                name
                for name, flag in (("mint authority", mint_active), ("freeze authority", freeze_active))
                if flag
            ]
            checks.append(
                SafetyCheck(
                    id="authorities",
                    label="Mint & Freeze Authority",
                    status="warn",
                    detail=f"Verified token still has active {' & '.join(active_list)}.",
                )
            )
            reasons.append(f"Token retains active {' and '.join(active_list)}.")

    if has_avoid:
        verdict: VerdictType = "AVOID"
    elif has_watch:
        verdict = "WATCH"
    else:
        verdict = "SAFE"

    if not reasons:
        reasons.append(
            f"{token.symbol} passes liquidity, pool age, and Solana mint/freeze authority checks."
        )

    return verdict, checks, reasons
