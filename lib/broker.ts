import BigNumber from "bignumber.js";
import _ from "lodash";
import Coinray, {CoinrayError} from "./coinray";
import Exchange from "./exchange";
import {isFormula} from "./formula";
import Market from "./market";
import {BrokerInstrument, BrokerQuote, Candle, CandleParam, CandlesParam} from "./types";
import {resolutionToDuration, safeBigNumber} from "./util";

// TradFi broker account (first one: IBKR) behind /api/v2/broker/{code}, see coinray_rest docs/broker-api.md.
// Market data is licensed per user: nothing here is persisted or shared (no apiCache, no candle cache).

export const BROKER_CODES = ["IBKR"]
export const isBrokerSymbol = (coinraySymbol: string) => !isFormula(coinraySymbol) && BROKER_CODES.includes(`${coinraySymbol}`.split("_")[0])

export enum BrokerErrorCode {
  SESSION_ENDED = "session_ended", // 401: broker login gone, ask the user to reconnect
  BROKER_NOT_AVAILABLE = "broker_not_available", // 403: broker not enabled for this user
  RATE_LIMITED = "rate_limited", // 429
  BROKER_UNREACHABLE = "broker_unreachable", // 503
  NOT_FOUND = "not_found", // 404
  UNSUPPORTED = "unsupported",
  INVALID_PARAMS = "invalid_params",
}

const BROKER_NAMES = {IBKR: "Interactive Brokers"}
const QUOTES_PER_CALL = 100
const MAX_HISTORY_PAGES = 20
const BROKER_RESOLUTIONS = ["1", "2", "3", "5", "10", "15", "30", "60", "120", "180", "240", "480", "1D", "1W", "1M"]
const RESOLUTION_ALIASES = {D: "1D", W: "1W", M: "1M"}
// /history has no start-time route; history is paged until the broker says no_data
const FIRST_CANDLE_TIME = new Date(Date.UTC(1990, 0, 1))
const RATE_LIMIT_BACKOFF_MS = 30 * 1000

export const brokerResolution = (resolution: string): string | undefined => {
  const r = RESOLUTION_ALIASES[resolution] || resolution
  return BROKER_RESOLUTIONS.includes(r) ? r : undefined
}

const decimals = (value: number | undefined): number => {
  if (!value || value <= 0) return 0
  const [mantissa, exponent] = value.toExponential().split("e")
  const fraction = (mantissa.split(".")[1] || "").length
  return Math.max(0, fraction - parseInt(exponent))
}

const instrumentRow = (code: string, i: BrokerInstrument) => {
  const id = parseInt(i.brokerSymbol)
  return {
    id: isNaN(id) ? -1 : id,
    coinraySymbol: i.name,
    symbol: i.ticker,
    symbolAlt: i.ticker,
    quoteCurrency: i.currency,
    underlyingQuoteCurrency: i.currency,
    baseLogoUrl: null,
    baseCurrency: i.ticker,
    exchangeCode: code,
    status: "ACTIVE",
    note: "",
    websocket: false,
    precisionBase: decimals(i.lotSize),
    precisionPrice: decimals(i.minTick),
    precisionQuote: 2,
    minBase: i.minQty || 0,
    minQuote: 0,
    maxBase: "0",
    maxBaseMarket: "0",
    maxQuote: "0",
    minTrade: "0",
    maxTrade: null,
    makerFee: 0,
    takerFee: 0,
    delistedOn: null,
    exchangeUrl: "",
    supportedOrderTypes: [],
    tradingSessions: null,
  }
}

type CandleListener = {
  coinraySymbol: string,
  resolution: string,
  callback: (payload: any) => void,
  candle?: Candle,
  dayVolume?: number,
}

export default class Broker {
  public readonly code: string
  public readonly exchange: Exchange
  private readonly api: Coinray
  private readonly dispatch: (event: string, payload: any) => void
  private encryptedApiKey?: string
  private marketLoads = new Map<string, Promise<Market | undefined>>()
  // symbol -> listener ids (ticker subscriptions and candle listeners)
  private quoteSubscriptions = new Map<string, Set<string>>()
  private candleListeners = new Map<string, CandleListener>()
  private nextCandleListenerId = 0
  private pollTimer: any
  private pollPausedUntil = 0
  private paused = false
  private destroyed = false
  public pollInterval: number

  constructor(code: string, encryptedApiKey: string | undefined, api: Coinray, dispatch: (event: string, payload: any) => void, pollInterval = 5000) {
    this.code = code
    this.api = api
    this.dispatch = dispatch
    this.encryptedApiKey = encryptedApiKey
    this.pollInterval = pollInterval
    this.exchange = Exchange.Create({
      id: -1,
      name: BROKER_NAMES[code] || code,
      code,
      websocket: false,
      active: true,
      tradingEnabled: false,
      tradingEnabledFrom: "",
      isFutures: false,
      isDex: false,
      logo: "",
      btcVolume: "0",
      usdVolume: "0",
      totalMarkets: 0,
      quoteCurrencies: [],
      supportedResolutions: BROKER_RESOLUTIONS,
      supportedFeatures: [],
      supportedOrderTypes: [],
    }, api)
  }

  get hasAccount() {
    return !!this.encryptedApiKey
  }

  // A new key (reconnected account) resumes polling that stopped on session_ended / broker_not_available.
  // Without a key (account removed) nothing is fetched and the loaded markets are dropped.
  setEncryptedApiKey(encryptedApiKey: string | undefined) {
    this.encryptedApiKey = encryptedApiKey || undefined
    this.paused = false
    this.pollPausedUntil = 0
    if (!this.encryptedApiKey) {
      clearTimeout(this.pollTimer)
      for (const market of Object.values(this.exchange.markets)) market.removeAllListeners()
      this.exchange.markets = {}
      this.exchange.exchangeSymbols = {}
    }
    this.dispatch("marketsUpdated", {exchangeCodes: [this.code]})
    this.schedulePoll(0)
  }

  destroy() {
    this.destroyed = true
    clearTimeout(this.pollTimer)
    for (const market of Object.values(this.exchange.markets)) market.removeAllListeners()
    this.exchange.markets = {}
    this.quoteSubscriptions.clear()
    this.candleListeners.clear()
  }

  // --- requests ---

  private async request(path: string, params = {}): Promise<any> {
    if (!this.encryptedApiKey) throw new CoinrayError({code: "no_broker_account", message: `No ${this.code} account`, exchange: this.code})
    const result = await this.api.brokerGet(this.code, path, {encryptedApiKey: this.encryptedApiKey, params})
    if (result?.s === "error") {
      throw Object.assign(new CoinrayError({code: result.code, message: result.errmsg, exchange: this.code}), {status: 200})
    }
    return result
  }

  async fetchConfig(): Promise<any> {
    return (await this.request("config")).d
  }

  async searchInstruments(query: string, type?: string): Promise<BrokerInstrument[]> {
    return (await this.request("instruments", {query, type})).d || []
  }

  async fetchInstrument(name: string): Promise<BrokerInstrument> {
    return (await this.request(`instruments/${encodeURIComponent(name)}`)).d
  }

  async fetchQuotes(symbols: string[]): Promise<BrokerQuote[]> {
    const chunks = _.chunk(_.uniq(symbols), QUOTES_PER_CALL)
    const results = await Promise.all(chunks.map(async (chunk) => (await this.request("quotes", {symbols: chunk.join(",")})).d || []))
    return results.flat()
  }

  // --- markets ---

  getMarket(coinraySymbol: string): Market | undefined {
    const market = this.exchange.markets[coinraySymbol]
    if (!market && this.hasAccount) this.loadMarket(coinraySymbol).catch(() => undefined) // logged and dispatched in reportError
    return market
  }

  // Resolves undefined for an unknown instrument; other errors reject (and the next call retries).
  loadMarket(coinraySymbol: string): Promise<Market | undefined> {
    const existing = this.exchange.markets[coinraySymbol]
    if (existing) return Promise.resolve(existing)
    if (!this.hasAccount) return Promise.resolve(undefined)
    let load = this.marketLoads.get(coinraySymbol)
    if (!load) {
      load = (async () => {
        try {
          const instrument = await this.fetchInstrument(coinraySymbol)
          if (this.destroyed || !instrument) return undefined
          const market = new Market(instrumentRow(this.code, instrument), this.api, this.exchange)
          market.broker = {
            description: instrument.description,
            type: instrument.type,
            listingExchange: instrument.exchange,
            minTick: instrument.minTick,
            lotSize: instrument.lotSize,
            delayed: undefined,
          }
          this.exchange.markets[coinraySymbol] = market
          this.exchange.exchangeSymbols[market.symbol] = market
          this.dispatch("marketsUpdated", {exchangeCodes: [this.code]})
          this.refreshQuotes([coinraySymbol]).catch(() => undefined) // a first price; failures logged in reportError
          return market
        } catch (e) {
          if (e?.status === 404 || e?.errorCode === BrokerErrorCode.NOT_FOUND) return undefined
          this.reportError(e)
          throw e
        } finally {
          this.marketLoads.delete(coinraySymbol)
        }
      })()
      this.marketLoads.set(coinraySymbol, load)
    }
    return load
  }

  // --- quotes polling ---

  subscribeQuotes(listenerId: string, symbols: string[]) {
    let added = false
    for (const symbol of symbols) {
      if (!this.quoteSubscriptions.has(symbol)) {
        this.quoteSubscriptions.set(symbol, new Set())
        added = true
      }
      this.quoteSubscriptions.get(symbol).add(listenerId)
    }
    if (added) this.schedulePoll(0)
  }

  unsubscribeQuotes(listenerId: string, symbols?: string[]) {
    for (const symbol of symbols || [...this.quoteSubscriptions.keys()]) {
      const listeners = this.quoteSubscriptions.get(symbol)
      if (!listeners) continue
      listeners.delete(listenerId)
      if (listeners.size === 0) this.quoteSubscriptions.delete(symbol)
    }
    if (this.quoteSubscriptions.size === 0) clearTimeout(this.pollTimer)
  }

  hasQuoteSubscription(coinraySymbol: string) {
    return this.quoteSubscriptions.has(coinraySymbol)
  }

  private schedulePoll(delay: number) {
    if (this.destroyed || this.paused || !this.hasAccount) return
    clearTimeout(this.pollTimer)
    if (this.quoteSubscriptions.size === 0) return
    const wait = Math.max(delay, this.pollPausedUntil - Date.now())
    this.pollTimer = setTimeout(this.poll, wait)
  }

  private poll = async () => {
    try {
      await this.refreshQuotes([...this.quoteSubscriptions.keys()])
    } catch (e) {
      // reported in refreshQuotes
    }
    this.schedulePoll(this.pollInterval)
  }

  async refreshQuotes(symbols: string[]) {
    if (this.destroyed || symbols.length === 0) return
    let quotes: BrokerQuote[]
    try {
      quotes = await this.fetchQuotes(symbols)
    } catch (e) {
      this.reportError(e)
      throw e
    }
    if (this.destroyed) return
    const updated: string[] = []
    for (const quote of quotes) {
      if (quote.s !== "ok" || !quote.v) continue
      const market = this.exchange.markets[quote.n]
      if (market) {
        Broker.applyQuote(market, quote.v)
        updated.push(quote.n)
      }
      this.feedCandles(quote)
    }
    if (updated.length) this.dispatch("tickersUpdated", {exchangeCode: this.code, coinraySymbols: updated})
  }

  // Every broker failure passes here: logged once and sent as brokerError, so callers can drop the rejection.
  private reportError(e: any) {
    const status = e?.status
    const code = e?.errorCode
    console.error(`Broker ${this.code}: ${status ?? ""} ${code ?? ""} ${e?.errorMessage || e?.message || e}`.replace(/\s+/g, " "))
    if (status === 401 || status === 403 || code === BrokerErrorCode.SESSION_ENDED || code === BrokerErrorCode.BROKER_NOT_AVAILABLE) {
      // polling would only fail again until the account is reconnected (setBrokerAccount)
      this.paused = true
      clearTimeout(this.pollTimer)
    } else if (status === 429 || code === BrokerErrorCode.RATE_LIMITED) {
      this.pollPausedUntil = Date.now() + RATE_LIMIT_BACKOFF_MS
    }
    this.dispatch("brokerError", {exchangeCode: this.code, status, code, message: e?.errorMessage || e?.message})
  }

  static applyQuote(market: Market, v: BrokerQuote["v"]) {
    const last = v.lp !== undefined ? safeBigNumber(v.lp) : market._lastPrice
    // Stocks show the change against the previous close, as the broker's chp does
    const reference = v.prev_close_price ?? v.open_price
    if (reference !== undefined) market.openPrice = safeBigNumber(reference)
    if (v.high_price !== undefined) market.highPrice = safeBigNumber(v.high_price)
    if (v.low_price !== undefined) market.lowPrice = safeBigNumber(v.low_price)
    if (v.volume !== undefined) {
      market.volume = safeBigNumber(v.volume)
      market.quoteVolume = last ? market.volume.multipliedBy(last) : new BigNumber(0)
      market.usdVolume = market.quoteCurrency === "USD" ? market.quoteVolume : new BigNumber(0)
    }
    if (market.broker) market.broker.delayed = v.delayed
    market.updateBidAsk(v.bid !== undefined ? safeBigNumber(v.bid) : market._bidPrice, v.ask !== undefined ? safeBigNumber(v.ask) : market._askPrice)
    if (last) market.updateLastPrice(last)
    if (v.chp !== undefined) market.change = v.chp
    market.dispatchEvent("ticker")
  }

  // --- candles ---

  // History pages backwards from `end` (the broker returns the newest <= 1000 bars of a range).
  async fetchCandles({coinraySymbol, resolution, start, end}: CandlesParam): Promise<Candle[]> {
    const r = brokerResolution(resolution)
    if (!r) return []
    const from = Math.floor(start ?? 0)
    let to = Math.ceil(end ?? Date.now() / 1000)
    const byTime = new Map<number, Candle>()
    for (let page = 0; page < MAX_HISTORY_PAGES && to > from; page++) {
      const result = await this.request("history", {symbol: coinraySymbol, resolution: r, from, to})
      if (result?.s !== "ok" || !result.t?.length) break
      for (let i = 0; i < result.t.length; i++) {
        const candle = Broker.parseBar(result, i)
        byTime.set(result.t[i], candle)
      }
      const oldest = Math.min(...result.t)
      if (oldest <= from || oldest >= to) break
      to = oldest
    }
    return [...byTime.values()]
      .filter(({time}) => time.getTime() / 1000 >= from && time.getTime() / 1000 <= (end ?? Infinity))
      .sort((a, b) => a.time.getTime() - b.time.getTime())
  }

  fetchFirstCandleTime(): Date {
    return FIRST_CANDLE_TIME
  }

  private static parseBar(h: any, i: number): Candle {
    const close = parseFloat(h.c[i])
    const volume = parseFloat(h.v?.[i] ?? 0) || 0
    return {
      time: new Date(h.t[i] * 1000),
      open: parseFloat(h.o[i]),
      high: parseFloat(h.h[i]),
      low: parseFloat(h.l[i]),
      close,
      baseVolume: volume,
      quoteVolume: volume * close,
      numTrades: 0,
    }
  }

  // No candle stream for brokers yet: the polled last price is folded into the live bar.
  subscribeCandles({coinraySymbol, resolution, lastCandle}: CandleParam, callback: (payload: any) => void) {
    const id = `candles-${this.nextCandleListenerId++}`
    this.candleListeners.set(id, {coinraySymbol, resolution, callback, candle: lastCandle ? {...lastCandle} : undefined})
    this.subscribeQuotes(id, [coinraySymbol])
    return callback
  }

  unsubscribeCandles({coinraySymbol, resolution}: CandleParam, callback?: (payload: any) => void) {
    for (const [id, listener] of this.candleListeners) {
      if (listener.coinraySymbol !== coinraySymbol || listener.resolution !== resolution) continue
      if (callback && listener.callback !== callback) continue
      this.candleListeners.delete(id)
      this.unsubscribeQuotes(id, [coinraySymbol])
    }
  }

  private feedCandles(quote: BrokerQuote) {
    const price = quote.v.lp
    if (price === undefined) return
    for (const listener of this.candleListeners.values()) {
      if (listener.coinraySymbol !== quote.n) continue
      const candle = Broker.foldPrice(listener, price, quote.v.volume, Date.now())
      if (candle) listener.callback({coinraySymbol: quote.n, resolution: listener.resolution, candle: {...candle}, previousCandles: []})
    }
  }

  // Exported for tests. Bar volume grows by the change in the broker's day volume between polls.
  static foldPrice(listener: CandleListener, price: number, dayVolume: number | undefined, nowMs: number): Candle | undefined {
    const barTime = Broker.barTime(listener.resolution, listener.candle?.time, nowMs)
    if (barTime === undefined) return
    const volumeDelta = dayVolume !== undefined && listener.dayVolume !== undefined ? Math.max(0, dayVolume - listener.dayVolume) : 0
    if (dayVolume !== undefined) listener.dayVolume = dayVolume
    const current = listener.candle
    if (current && current.time.getTime() === barTime) {
      current.high = Math.max(current.high, price)
      current.low = Math.min(current.low, price)
      current.close = price
      current.baseVolume += volumeDelta
      current.quoteVolume += volumeDelta * price
    } else if (!current || barTime > current.time.getTime()) {
      listener.candle = {
        time: new Date(barTime), open: price, high: price, low: price, close: price,
        baseVolume: volumeDelta, quoteVolume: volumeDelta * price, numTrades: 0,
      }
    } else {
      return
    }
    return listener.candle
  }

  // Intraday bars follow the grid of the last history bar (IBKR aligns them to the session, not to UTC);
  // day, week and month bars start a new bar on a new UTC day, ISO week or month.
  static barTime(resolution: string, lastTime: Date | undefined, nowMs: number): number | undefined {
    const r = brokerResolution(resolution)
    if (!r) return
    const last = lastTime?.getTime()
    if (r === "1D" || r === "1W" || r === "1M") {
      const unit = r === "1D" ? "day" : r === "1W" ? "isoWeek" : "month"
      const now = new Date(nowMs)
      const start = startOf(now, unit)
      if (last !== undefined && startOf(new Date(last), unit) === start) return last
      return start
    }
    const duration = resolutionToDuration(r) * 1000
    if (last === undefined) return nowMs - (nowMs % duration)
    if (nowMs < last) return last
    return last + Math.floor((nowMs - last) / duration) * duration
  }
}

const startOf = (date: Date, unit: "day" | "isoWeek" | "month"): number => {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), unit === "month" ? 1 : date.getUTCDate()))
  if (unit === "isoWeek") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.getTime()
}
