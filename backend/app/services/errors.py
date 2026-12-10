"""Domain error types for SecondLook services."""


class ExtractionError(ValueError):
    """Raised when no ticker or Solana address can be extracted from input."""


class UpstreamAPIError(RuntimeError):
    """Raised when CoinGecko or Solana RPC fails or is misconfigured."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code
