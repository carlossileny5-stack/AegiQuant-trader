from __future__ import annotations

import hmac
import math
import os
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

try:
    import MetaTrader5 as mt5  # type: ignore[import-not-found]
except ImportError as exc:
    raise RuntimeError(
        "MetaTrader5 package is not installed. Run on Windows with MT5 Desktop installed: "
        "pip install -r requirements.txt"
    ) from exc

app = FastAPI(title="AegisQuant MT5 Bridge", version="1.1.0")

# Allowed browser origins (override with comma-separated MT5_ALLOWED_ORIGINS env var)
_raw_origins = os.getenv(
    "MT5_ALLOWED_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:8000,http://127.0.0.1:8000",
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]

# Optional shared token to protect order execution (set MT5_BRIDGE_TOKEN in your Windows shell)
BRIDGE_TOKEN = os.getenv("MT5_BRIDGE_TOKEN", "").strip()

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Bridge-Token"],
)


def verify_bridge_token(x_bridge_token: Optional[str] = Header(default=None)) -> None:
    """Verify optional X-Bridge-Token when MT5_BRIDGE_TOKEN is configured."""
    if not BRIDGE_TOKEN:
        return
    provided = (x_bridge_token or "").strip()
    if not hmac.compare_digest(provided, BRIDGE_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid or missing X-Bridge-Token header.")


class MT5LoginRequest(BaseModel):
    login: int = Field(..., gt=0, description="MT5 account login ID")
    password: str = Field(..., min_length=1, description="MT5 Master or Investor password")
    server: str = Field(..., min_length=1, max_length=128, description="Broker MT5 server name")
    terminal_path: Optional[str] = Field(default=None, description="Optional path to terminal64.exe")


class TradeSignalRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=32, description="Broker symbol, e.g. EURUSD or XAUUSD")
    action: str = Field(..., description="BUY or SELL")
    lot: float = Field(default=0.01, gt=0, le=100.0, description="Order volume in lots")
    sl: float = Field(default=0.0, ge=0.0, description="Stop Loss price (0 to omit)")
    tp: float = Field(default=0.0, ge=0.0, description="Take Profit price (0 to omit)")
    deviation: int = Field(default=20, ge=0, le=200, description="Max slippage in points")
    comment: str = Field(default="AegisQuant AI", max_length=31)


class ModifySLTPRequest(BaseModel):
    ticket: int = Field(..., gt=0, description="Open MT5 position ticket")
    symbol: str = Field(..., min_length=1, max_length=32)
    sl: float = Field(default=0.0, ge=0.0)
    tp: float = Field(default=0.0, ge=0.0)


def _normalize_symbol(raw: str) -> str:
    """Convert slash format like EUR/USD -> EURUSD if exact match is unavailable."""
    cleaned = raw.strip()
    if mt5.symbol_info(cleaned) is not None:
        return cleaned
    compact = cleaned.replace("/", "").replace("-", "")
    if mt5.symbol_info(compact) is not None:
        return compact
    return cleaned


def _pick_filling_mode(symbol_info) -> int:
    """Select a filling mode supported by this broker/symbol instead of hardcoding IOC."""
    filling = getattr(symbol_info, "filling_mode", 0)
    if filling & getattr(mt5, "SYMBOL_FILLING_FOK", 1):
        return mt5.ORDER_FILLING_FOK
    if filling & getattr(mt5, "SYMBOL_FILLING_IOC", 2):
        return mt5.ORDER_FILLING_IOC
    return mt5.ORDER_FILLING_RETURN


def _normalize_volume(symbol_info, requested_lot: float) -> float:
    vol_min = float(symbol_info.volume_min or 0.01)
    vol_max = float(symbol_info.volume_max or 100.0)
    vol_step = float(symbol_info.volume_step or 0.01)
    clamped = max(vol_min, min(vol_max, requested_lot))
    steps = math.floor((clamped - vol_min) / vol_step + 1e-9)
    rounded = vol_min + steps * vol_step
    decimals = max(0, len(f"{vol_step:.8f}".rstrip("0").split(".")[-1]))
    return round(max(vol_min, min(vol_max, rounded)), decimals)


def _serialize_account(info, terminal_info) -> dict:
    auto_trade_terminal = bool(terminal_info.trade_allowed) if terminal_info is not None else False
    account_trade_allowed = bool(info.trade_allowed)
    return {
        "status": "connected",
        "account": int(info.login),
        "broker": str(info.company),
        "server": str(info.server),
        "balance": float(info.balance),
        "equity": float(info.equity),
        "margin_free": float(info.margin_free),
        "currency": str(info.currency),
        "leverage": int(info.leverage),
        "trade_allowed": account_trade_allowed and auto_trade_terminal,
        "account_trade_allowed": account_trade_allowed,
        "terminal_algo_trading_enabled": auto_trade_terminal,
    }


@app.get("/api/mt5-status")
def mt5_status(_: None = Depends(verify_bridge_token)):
    info = mt5.account_info()
    if info is None:
        return {"status": "disconnected", "trade_allowed": False}
    return _serialize_account(info, mt5.terminal_info())


@app.post("/api/connect-mt5")
def connect_mt5(creds: MT5LoginRequest, _: None = Depends(verify_bridge_token)):
    init_kwargs = {}
    if creds.terminal_path:
        init_kwargs["path"] = creds.terminal_path.strip()

    if not mt5.initialize(**init_kwargs):
        raise HTTPException(
            status_code=500,
            detail=f"MT5 initialization failed: {mt5.last_error()}. Make sure MetaTrader 5 Desktop is installed and open on Windows.",
        )

    authorized = mt5.login(
        login=creds.login,
        password=creds.password,
        server=creds.server.strip(),
    )
    if not authorized:
        error = mt5.last_error()
        mt5.shutdown()
        raise HTTPException(status_code=401, detail=f"Broker login failed: {error}")

    info = mt5.account_info()
    if info is None:
        error = mt5.last_error()
        mt5.shutdown()
        raise HTTPException(status_code=500, detail=f"Connected, but failed to read account info: {error}")

    return _serialize_account(info, mt5.terminal_info())


@app.post("/api/disconnect-mt5")
def disconnect_mt5(_: None = Depends(verify_bridge_token)):
    mt5.shutdown()
    return {"status": "disconnected"}


@app.post("/api/execute-ai-trade")
def execute_ai_trade(signal: TradeSignalRequest, _: None = Depends(verify_bridge_token)):
    action = signal.action.strip().upper()
    if action not in ("BUY", "SELL"):
        raise HTTPException(status_code=400, detail="Action must be strictly 'BUY' or 'SELL'.")

    info = mt5.account_info()
    if info is None:
        raise HTTPException(status_code=403, detail="MT5 account is not connected. Call /api/connect-mt5 first.")
    if not info.trade_allowed:
        raise HTTPException(
            status_code=403,
            detail="Trading is disabled on this account (Investor / read-only password or broker restriction).",
        )

    term = mt5.terminal_info()
    if term is not None and not term.trade_allowed:
        raise HTTPException(
            status_code=403,
            detail="Algo Trading is turned OFF in MetaTrader 5 Desktop. Click the 'Algo Trading' button in MT5 toolbar.",
        )

    resolved_symbol = _normalize_symbol(signal.symbol)
    symbol_info = mt5.symbol_info(resolved_symbol)
    if symbol_info is None:
        raise HTTPException(
            status_code=404,
            detail=f"Symbol '{signal.symbol}' not found on {info.company}. Check your broker suffix (e.g. EURUSDm, XAUUSD.pro).",
        )

    if not symbol_info.visible and not mt5.symbol_select(resolved_symbol, True):
        raise HTTPException(status_code=500, detail=f"Failed to enable symbol '{resolved_symbol}' in Market Watch.")

    tick = mt5.symbol_info_tick(resolved_symbol)
    if tick is None:
        raise HTTPException(
            status_code=503,
            detail=f"No live tick price available for '{resolved_symbol}'. Market may be closed or Market Watch needs refresh.",
        )

    order_type = mt5.ORDER_TYPE_BUY if action == "BUY" else mt5.ORDER_TYPE_SELL
    raw_price = float(tick.ask if order_type == mt5.ORDER_TYPE_BUY else tick.bid)
    if raw_price <= 0:
        raise HTTPException(status_code=503, detail=f"Invalid live quote ({raw_price}) for '{resolved_symbol}'.")

    digits = int(symbol_info.digits)
    price = round(raw_price, digits)
    sl = round(float(signal.sl), digits) if signal.sl > 0 else 0.0
    tp = round(float(signal.tp), digits) if signal.tp > 0 else 0.0
    volume = _normalize_volume(symbol_info, signal.lot)
    filling_mode = _pick_filling_mode(symbol_info)

    # Real pre-trade margin check (crucial for small / $1 micro accounts)
    required_margin = mt5.order_calc_margin(order_type, resolved_symbol, volume, price)
    if required_margin is not None and float(info.margin_free) < float(required_margin):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Insufficient free margin for {volume} lot {resolved_symbol}: "
                f"need {required_margin:.2f} {info.currency}, have {info.margin_free:.2f} {info.currency}."
            ),
        )

    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": resolved_symbol,
        "volume": volume,
        "type": order_type,
        "price": price,
        "sl": sl,
        "tp": tp,
        "deviation": int(signal.deviation),
        "magic": 202612,
        "comment": signal.comment.strip()[:31],
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": filling_mode,
    }

    result = mt5.order_send(request)
    if result is None:
        raise HTTPException(
            status_code=502,
            detail=f"MT5 order_send returned no response: {mt5.last_error()}",
        )
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        raise HTTPException(
            status_code=400,
            detail=f"Order rejected: {result.comment} (code {result.retcode})",
        )

    return {
        "status": "executed",
        "ticket": int(result.order),
        "symbol": resolved_symbol,
        "action": action,
        "volume": volume,
        "price": float(result.price),
        "sl": sl,
        "tp": tp,
    }


@app.get("/api/mt5-positions")
def mt5_positions(_: None = Depends(verify_bridge_token)):
    info = mt5.account_info()
    if info is None:
        return {"positions": []}
    raw = mt5.positions_get()
    if raw is None:
        return {"positions": []}
    positions = [
        {
            "ticket": int(p.ticket),
            "symbol": str(p.symbol),
            "type": "BUY" if p.type == mt5.POSITION_TYPE_BUY else "SELL",
            "volume": float(p.volume),
            "price_open": float(p.price_open),
            "price_current": float(p.price_current),
            "sl": float(p.sl),
            "tp": float(p.tp),
            "profit": float(p.profit),
            "comment": str(p.comment or ""),
        }
        for p in raw
    ]
    return {"positions": positions, "balance": float(info.balance), "equity": float(info.equity)}


@app.post("/api/mt5-modify-sltp")
def mt5_modify_sltp(req: ModifySLTPRequest, _: None = Depends(verify_bridge_token)):
    resolved_symbol = _normalize_symbol(req.symbol)
    symbol_info = mt5.symbol_info(resolved_symbol)
    if symbol_info is None:
        raise HTTPException(status_code=404, detail=f"Symbol '{req.symbol}' not found.")
    digits = int(symbol_info.digits)
    modify_req = {
        "action": mt5.TRADE_ACTION_SLTP,
        "position": int(req.ticket),
        "symbol": resolved_symbol,
        "sl": round(float(req.sl), digits) if req.sl > 0 else 0.0,
        "tp": round(float(req.tp), digits) if req.tp > 0 else 0.0,
    }
    result = mt5.order_send(modify_req)
    if result is None:
        raise HTTPException(status_code=502, detail=f"MT5 SL/TP modify failed: {mt5.last_error()}")
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        raise HTTPException(status_code=400, detail=f"SL/TP rejected: {result.comment} (code {result.retcode})")
    return {"status": "updated", "ticket": int(req.ticket), "sl": modify_req["sl"], "tp": modify_req["tp"]}
