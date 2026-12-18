# Version 2.2.4
- Charts load history before 2018: `getHistoryCandles` no longer returns no candles for years before 2018 without asking the server, so markets with older history (the Altrady Aggregate index has daily candles from April 2013) scroll back to their first candle

# Version 2.2.3
- A request refused because of its token (key rotation: 403 `invalid_vault_key` / `Unknown signing key` / `Invalid token`, or the gateway's 401) fetches a new token through `onTokenExpired` once and retries, instead of failing until the token reaches its own exp. Concurrent refused requests share one refresh; permission errors and broker `session_ended` do not refresh

# Version 2.2.2
- `wrapApiKey` seals the API key together with the owning account (`sub`, the token subject), so Coinray only re-wraps it for that account

# Version 2.2.1
- `subscribeBigTrades` / `unsubscribeBigTrades` (client and cache): live big taker orders (prints grouped into whole orders) on the `big_trades` channel, as `BigTrade` rows (time, VWAP price, amount, quote, side, fills, price range); resubscribed after a reconnect. Needs a token with the `volume_footprint` feature

# Version 2.2.0
- Altrady Data (formerly Coinray): the library is also published as `@altrady/data` (same code and version as `coinrayjs`, which stays published and unchanged for existing installs)
- New `AltradyData` and `AltradyDataCache` classes: the same client and cache, defaulting to the Altrady Data gateway (`data-gateway.altrady.com`); endpoints can still be overridden. `ALTRADY_DATA_ENDPOINTS` exported
- `Coinray` is now also a named export (the README's `import { Coinray }` didn't work before); the default export is unchanged
- Docs rebranded to Altrady Data, with the market symbol format corrected to `EXCHANGE_QUOTE_BASE` (e.g. `BINA_USDT_BTC`)
- `npm run publish:altrady-data` publishes the built library as `@altrady/data`

# Version 2.1.1
- Republish of 2.1.0, which went out from a stale dist without the broker client: same code as 2.1.0
- prepublishOnly builds dist, so a publish always ships the current source

# Version 2.1.0
- Broker (TradFi) accounts, first IBKR: CoinrayCache.setBrokerAccount(code, encryptedApiKey) (null removes it), hasBrokerAccount, getBroker
- IBKR_ symbols: getMarket loads the market on demand from /broker/IBKR/instruments/{name} (marketsUpdated fires when it is in, loadMarket resolves it), precision from minTick, market.broker holds description, type, listing exchange and delayed
- subscribeTickers polls /broker/IBKR/quotes (5 s, 100 per call) into broker markets and fires tickersUpdated; fetchCandles pages /broker/IBKR/history; subscribeCandles folds polled prices into the live bar; order book and trades are no-ops
- searchBrokerInstruments(query, {code, type}) for instrument search; brokerError event on session_ended, broker_not_available (polling stops until the account is set again), rate_limited (30 s backoff) and other broker errors
- Broker market data is never stored: not in apiCache / onStoreCache, not in the candle cache
- Coinray._request URL-encodes query values (commas and colons stay literal) and reads broker errors {s, errmsg, code} into CoinrayError errorCode/errorMessage; Coinray.brokerGet

# Version 2.0.27
- Static market refresh (every 10 min) no longer rejects every row for a missing id: updates and new markets are applied, and the "Expected number at id" console errors are gone

# Version 2.0.26
- subscribeCandles: a listener added to a symbol+resolution that is already streaming gets the buffered snapshot (current candle and previousCandles), instead of waiting for the next trade
- fetchCandles for seconds resolutions waits up to 3s for the websocket snapshot instead of returning []
- The new-candle timer notifies the listeners present when it fires, not when it was armed

# Version 2.0.25
- CurrentMarket.getMarket returns undefined instead of crashing when the symbol is not in the cache yet

# Version 2.0.24
- Formulas: a "(...)" straight after a symbol is part of it, so MEXC_USDT_GOLD(XAUT) is a market, not a formula

# Version 2.0.23
- Formula candles from the proxy, FormulaMarket for watchlists

# Version 2.0.21
- Exchange.virtual: true for calculated exchanges (CRAY, CRAYF) that are never tradable, read from the exchange JSON `virtual` field (default false)

# Version 2.0.20
- CoinrayCache: ticker refreshes reuse the BigNumbers of fields that did not change, and Market.applySnapshot only recomputes change when the last or 24h open price changed

# Version 2.0.19
- Formula (synthetic) markets: a coinraySymbol like "BINA_USDT_XYZ / BINA_USDT_BTC" (+ - * / parentheses, numbers) is accepted by CoinrayCache fetchCandles, fetchFirstCandleTime, subscribeCandles and unsubscribeCandles; legs are combined bar by bar, also across exchanges
- CoinrayCache.formulaSymbolInfo(formula) returns {name, legs, pricePrecision} for the chart
- Formula candles have zero volume; binary minus needs spaces ("A - B")

# Version 2.0.18
- CoinrayCache: only exchanges in use are refreshed every 30s via the batched GET /api/v1/tickers endpoint; others are loaded once at startup and refreshed on demand
- CoinrayCache: new setActiveExchanges, touchExchange, ensureFresh and getActiveExchanges; marketsUpdated now carries {exchangeCodes}
- CoinrayCache: static market data revalidated every 10 minutes via GET /api/v1/markets/static with ETag/304; markets updated in place instead of recreated
- Falls back to the old /markets reload when the new endpoints are unavailable
- Market.applySnapshot and Market.assignStatic; Exchange.update and Exchange.mergeStatic
- Fix websocket ticker volumes: baseVolume/quoteVolume now hold 24h volume (BV/QV), 1s values moved to baseVolume1s/quoteVolume1s; updateTicker applies volumes
- Fix TickerSubscriptions.unsubscribeAll clearing other listeners' pending additions

# Version 2.0.11
- Add FuturesSettings type and parsing on Market (tenor, margin, expiresAt, fundingIntervalSeconds, maxLeverage, groupName)
- Add Market.groupName convenience getter
- filterMarkets: skip markets where the queried property is null/undefined instead of throwing (enables filtering on optional fields like groupName)

# Version 1.5.1
- Remove the last candle fetch on fetch candles
- Added getCurrencyPrice
- Added getUsdPrice

# Version 1.1.0
- Change times to Date objects
- Change OrderBook, Trade number to BigNumbers
- rename Orderbook to OrderBook
- Added CoinrayCache - Caches results where possible. Limits to 30 symbols and resolutions and 2000 candles per symbol
- Added CurrentMarket - Allows to subscribe to a CurrentMarket view. On symbol changes, new snapshots will be broadcasted.
 

# Version 1.0.18
- Initial version of the change log
