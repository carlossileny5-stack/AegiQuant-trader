# AegisQuant Windows MetaTrader 5 Bridge

The official `MetaTrader5` Python package only runs natively on **Windows** with the **MetaTrader 5 Desktop** terminal installed and logged in. This cloud web container cannot execute Windows MT5 binaries directly — instead, run this real bridge on your Windows PC (or Windows VPS) and connect straight from **AegisQuant Trader → Settings → Local MT5 Bridge**.

## Quick Start (Windows PowerShell)

1. Install Python 3.10+ (64-bit) and open **MetaTrader 5 Desktop**.
2. In MT5 Desktop, click **Algo Trading** in the top toolbar so it turns green.
3. Install dependencies:
   ```powershell
   cd mt5_bridge
   pip install -r requirements.txt
   ```
4. (Recommended) Set a bridge token and allow your AegisQuant URL:
   ```powershell
   $env:MT5_BRIDGE_TOKEN="choose-a-strong-random-token"
   $env:MT5_ALLOWED_ORIGINS="http://localhost:3000,https://ais-dev-ksitftaeodm3cwcdisbw7w-413854698398.europe-west2.run.app,https://ais-pre-ksitftaeodm3cwcdisbw7w-413854698398.europe-west2.run.app"
   ```
5. Start the bridge server:
   ```powershell
   uvicorn mt5_bridge:app --host 127.0.0.1 --port 8000
   ```
   *(If connecting from an HTTPS web URL on another device or browser blocking mixed HTTP/HTTPS requests, expose port `8000` over HTTPS using Cloudflare Tunnel or ngrok, and keep `MT5_BRIDGE_TOKEN` enabled.)*

## What Was Fixed Compared to the Raw Snippet
- Fixed line breaks, indentation, and missing `result is None` / `tick is None` / `account_info() is None` checks.
- Added automatic broker `filling_mode` detection (`FOK`, `IOC`, or `RETURN`) to prevent error `10030 Unsupported filling mode`.
- Added lot-size normalization (`volume_min`, `volume_max`, `volume_step`) and price/SL/TP rounding to `symbol_info.digits`.
- Added automatic symbol normalization (`EUR/USD` → `EURUSD`) and strict `BUY`/`SELL` validation.
- Added `GET /api/mt5-status` and `POST /api/disconnect-mt5` endpoints.
- Added `MT5_ALLOWED_ORIGINS` CORS allowlist and optional `MT5_BRIDGE_TOKEN` (`X-Bridge-Token` header) verification.
- Rebuilt `mt5_connect.html` using safe DOM text bindings (`textContent` instead of `innerHTML`).

## Security Notes
- Never paste MT5 passwords into cloud databases, screenshots, or chat.
- Always test on a **Demo** account before enabling live execution.
