"""Token ticker and Solana mint address extraction from free-form text, URLs, and OCR."""

import re

from app.schemas import QueryType
from app.services.errors import ExtractionError

BASE58_RE = re.compile(r"(?<![1-9A-HJ-NP-Za-km-z])([1-9A-HJ-NP-Za-km-z]{32,44})(?![1-9A-HJ-NP-Za-km-z])")
CASHTAG_RE = re.compile(r"\$([A-Za-z][A-Za-z0-9_]{0,14})\b")
PLAIN_TICKER_RE = re.compile(r"^[A-Za-z][A-Za-z0-9]{1,14}$")

# Common Solana DEX & explorer URLs
SOLANA_PATH_URL_RE = re.compile(
    r"https?://(?:www\.)?(?:"
    r"dexscreener\.com/solana|"
    r"birdeye\.so/token|"
    r"solscan\.io/token|"
    r"pump\.fun(?:/coin)?"
    r")/([1-9A-HJ-NP-Za-km-z]{32,44})(?:[/?#&\s]|$)",
    re.IGNORECASE,
)
JUP_SWAP_URL_RE = re.compile(
    r"https?://(?:www\.)?jup\.ag/swap/([^\s/?#]+)",
    re.IGNORECASE,
)

# Common quote/base addresses to deprioritize in Jupiter swap pairs when paired with a target token
COMMON_QUOTE_MINTS = {
    "SOL",
    "USDC",
    "USDT",
    "So11111111111111111111111111111111111111112",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
}

# Trading-pair headers commonly seen in DexScreener/Birdeye/TradingView screenshots
PAIR_HEADER_RE = re.compile(
    r"\b([A-Za-z][A-Za-z0-9]{1,14})\s*/\s*(?:SOL|USDC|USDT|WSOL|USD)\b",
    re.IGNORECASE,
)

# Noisy uppercase chart/UI words from OCR screenshots that are NOT token tickers
OCR_NOISE_WORDS = {
    "BUY",
    "SELL",
    "USD",
    "VOL",
    "VOLUME",
    "MCAP",
    "MKTCAP",
    "FDV",
    "LIQ",
    "LIQUIDITY",
    "24H",
    "12H",
    "6H",
    "1H",
    "15M",
    "5M",
    "1M",
    "AM",
    "PM",
    "UTC",
    "GMT",
    "SOL",
    "USDC",
    "USDT",
    "SOLANA",
    "PRICE",
    "CHART",
    "SWAP",
    "TRADE",
    "TRADING",
    "MAX",
    "MIN",
    "HIGH",
    "LOW",
    "TOP",
    "NEW",
    "HOT",
    "TXNS",
    "TXN",
    "MKT",
    "CAP",
    "ALL",
    "LIVE",
    "PAIR",
    "AGE",
    "HOLDERS",
    "SCORE",
    "OPEN",
    "CLOSE",
    "CHANGE",
    "INFO",
    "AUDIT",
    "SHARE",
    "COPY",
    "WATCH",
    "SAFE",
    "AVOID",
    "APR",
    "APY",
    "ROI",
    "PNL",
    "DEX",
    "POOL",
    "MINT",
    "TOKEN",
    "CA",
    "HTTP",
    "HTTPS",
    "WWW",
    "COM",
    "IO",
    "FUN",
    "AG",
}

STANDALONE_TOKEN_RE = re.compile(r"\b([A-Za-z][A-Za-z0-9]{1,12})\b")


def is_likely_solana_address(candidate: str) -> bool:
    """Return True when candidate matches Solana Base58 address shape."""
    if not (32 <= len(candidate) <= 44):
        return False
    if not re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]+", candidate):
        return False
    has_digit = any(ch.isdigit() for ch in candidate)
    has_upper = any(ch.isupper() for ch in candidate)
    has_lower = any(ch.islower() for ch in candidate)
    return has_digit or (has_upper and has_lower)


def _extract_from_urls(text: str) -> tuple[str, QueryType] | None:
    """Extract Solana token or pool address from shared DEX/explorer URLs."""
    for match in SOLANA_PATH_URL_RE.finditer(text):
        candidate = match.group(1)
        if is_likely_solana_address(candidate):
            return candidate, "mint"

    for match in JUP_SWAP_URL_RE.finditer(text):
        pair_slug = match.group(1)
        parts = [p for p in pair_slug.split("-") if p]
        # Prefer explicit non-quote mint address, then any mint address, then non-quote ticker
        mint_candidates = [p for p in parts if is_likely_solana_address(p)]
        non_quote_mints = [m for m in mint_candidates if m not in COMMON_QUOTE_MINTS]
        if non_quote_mints:
            return non_quote_mints[0], "mint"
        if mint_candidates:
            return mint_candidates[-1], "mint"
        non_quote_tickers = [
            p.upper()
            for p in parts
            if p.upper() not in COMMON_QUOTE_MINTS and PLAIN_TICKER_RE.fullmatch(p)
        ]
        if non_quote_tickers:
            return non_quote_tickers[0], "ticker"

    return None


def _extract_ocr_ticker_fallback(text: str) -> str | None:
    """Extract likely ticker from noisy multi-line OCR text (e.g. chart screenshots)."""
    pair_match = PAIR_HEADER_RE.search(text)
    if pair_match:
        sym = pair_match.group(1).upper()
        if sym not in OCR_NOISE_WORDS:
            return sym

    # Prefer uppercase or mixed-case xStock-like tokens that are not UI noise words
    for match in STANDALONE_TOKEN_RE.finditer(text):
        raw_tok = match.group(1)
        upper = raw_tok.upper()
        if upper in OCR_NOISE_WORDS:
            continue
        # Require all-caps (like BONK, WIF) or xStock suffix (like TSLAx) to avoid English prose words
        is_all_caps = raw_tok.isupper() and len(raw_tok) >= 2
        is_xstock = raw_tok.endswith("x") and raw_tok[:-1].isupper() and len(raw_tok) >= 3
        if is_all_caps or is_xstock:
            return upper

    return None


def extract_query(raw_text: str) -> tuple[str, QueryType]:
    """Extract a Solana address or $TICKER from user text, URLs, or OCR screenshots.

    Priority order:
    1. Known Solana DEX / explorer URLs (DexScreener, Birdeye, Solscan, Pump.fun, Jupiter)
    2. Explicit Solana Base58 addresses
    3. Explicit $TICKER cashtags (deprioritizing $USD noise)
    4. Plain single-word ticker or OCR pair-header / uppercase ticker fallback
    """
    text = raw_text.strip()
    if not text:
        raise ExtractionError("Input text is empty. Paste a $TICKER, tweet, or Solana mint address.")

    url_hit = _extract_from_urls(text)
    if url_hit is not None:
        return url_hit

    for match in BASE58_RE.finditer(text):
        candidate = match.group(1)
        if is_likely_solana_address(candidate):
            return candidate, "mint"

    cashtags = [m.group(1).upper() for m in CASHTAG_RE.finditer(text)]
    if cashtags:
        non_noise = [tag for tag in cashtags if tag not in OCR_NOISE_WORDS]
        return (non_noise[0] if non_noise else cashtags[0]), "ticker"

    if PLAIN_TICKER_RE.fullmatch(text) and text.upper() not in OCR_NOISE_WORDS:
        return text.upper(), "ticker"

    ocr_ticker = _extract_ocr_ticker_fallback(text)
    if ocr_ticker:
        return ocr_ticker, "ticker"

    raise ExtractionError(
        "No $TICKER or Solana mint address found. Try pasting e.g. $BONK or a 32-44 char mint address."
    )
