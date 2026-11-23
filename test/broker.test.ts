import {describe, test, expect, beforeEach, afterEach, vi} from "vitest"
import CoinrayCache from "../lib/coinray-cache"
import Broker, {brokerResolution, isBrokerSymbol} from "../lib/broker"

const AAPL = "IBKR_USD_AAPL_265598"
const MSFT = "IBKR_USD_MSFT_272093"

const instrument = (name: string, extra = {}) => {
  const [, currency, ticker, conid] = name.split("_")
  return {name, brokerSymbol: conid, ticker, description: `${ticker} INC`, type: "stock", exchange: "NASDAQ", currency, minTick: 0.01, lotSize: 1, minQty: 1, ...extra}
}

const quote = (n: string, lp: number, extra = {}) => ({
  s: "ok", n, v: {lp, bid: lp - 0.01, ask: lp + 0.01, open_price: 189, high_price: 191.2, low_price: 188.7, prev_close_price: 189.5, volume: 1000, ch: lp - 189.5, chp: 0.53, delayed: true, ...extra},
})

const brokerError = (status: number, code: string) => Object.assign(new Error("Request failed"), {status, errorCode: code, errorMessage: code})

async function setup() {
  const cache = new CoinrayCache("token", {apiEndpoint: "http://test"}, 30_000)
  await vi.advanceTimersByTimeAsync(0)
  vi.clearAllTimers()
  const api: any = cache.getRootApi()
  api.destroy = vi.fn()
  api.subscribeTickers = vi.fn()
  api.unsubscribeTickers = vi.fn()
  const server = {price: 190.5, history: [] as any[], quotesError: undefined as any}
  api.brokerGet = vi.fn(async (code: string, path: string, {params = {} as any} = {} as any) => {
    if (path === "instruments") return {s: "ok", d: [instrument(AAPL, {minTick: undefined, lotSize: undefined, minQty: undefined})]}
    if (path.startsWith("instruments/")) {
      const name = decodeURIComponent(path.split("/")[1])
      if (name.endsWith("_0")) throw brokerError(404, "not_found")
      return {s: "ok", d: instrument(name, name === MSFT ? {minTick: 0.0001} : {})}
    }
    if (path === "quotes") {
      if (server.quotesError) throw server.quotesError
      return {s: "ok", d: params.symbols.split(",").map((s) => quote(s, server.price))}
    }
    if (path === "history") return server.history.shift() ?? {s: "no_data"}
    throw new Error(`unexpected ${path}`)
  })
  const calls = (path: string) => api.brokerGet.mock.calls.filter(([, p]) => p === path || (path.endsWith("/") && p.startsWith(path)))
  const events: any[] = []
  for (const name of ["marketsUpdated", "tickersUpdated", "brokerError"]) cache.on(name, ({data}) => events.push({name, ...data}))
  cache.initialized = true
  return {cache, api, server, calls, events}
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("broker symbols", () => {
  test("IBKR symbols are broker symbols, formulas and crypto are not", () => {
    expect(isBrokerSymbol(AAPL)).toBe(true)
    expect(isBrokerSymbol("BINA_USDT_BTC")).toBe(false)
    expect(isBrokerSymbol(`${AAPL} / ${MSFT}`)).toBe(false)
  })

  test("resolutions map to the broker's list", () => {
    expect(brokerResolution("60")).toBe("60")
    expect(brokerResolution("D")).toBe("1D")
    expect(brokerResolution("1W")).toBe("1W")
    expect(brokerResolution("360")).toBeUndefined()
    expect(brokerResolution("1S")).toBeUndefined()
  })
})

describe("CoinrayCache broker account", () => {
  test("getMarket loads an IBKR market on demand, with precision from minTick", async () => {
    const {cache, calls, events} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    expect(cache.getMarket(AAPL)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(0)

    const market = cache.getMarket(AAPL)
    expect(market.coinraySymbol).toBe(AAPL)
    expect(market.baseCurrency).toBe("AAPL")
    expect(market.quoteCurrency).toBe("USD")
    expect(market.precisionPrice).toBe(2)
    expect(market.precisionBase).toBe(0)
    expect(market.broker.description).toBe("AAPL INC")
    expect(market.getExchange().code).toBe("IBKR")
    expect(market.getExchange().tradingEnabled).toBe(false)
    expect(calls("instruments/")).toHaveLength(1)
    expect(events.some((e) => e.name === "marketsUpdated" && e.exchangeCodes.includes("IBKR"))).toBe(true)
    // a first quote comes with the market
    expect(market.lastPrice.toNumber()).toBe(190.5)
    expect(market.broker.delayed).toBe(true)

    expect((await cache.loadMarket(MSFT)).precisionPrice).toBe(4)
    expect(await cache.loadMarket("IBKR_USD_NOPE_0")).toBeUndefined()
    expect(cache.getExchanges()["IBKR"]).toBeUndefined() // not mixed into the crypto exchanges
    cache.destroy()
  })

  test("concurrent getMarket calls share one instruments request", async () => {
    const {cache, calls} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    cache.getMarket(AAPL)
    cache.getMarket(AAPL)
    await cache.loadMarket(AAPL)
    expect(calls("instruments/")).toHaveLength(1)
    cache.destroy()
  })

  test("without an account nothing is requested", async () => {
    const {cache, api} = await setup()
    expect(cache.getMarket(AAPL)).toBeUndefined()
    expect(await cache.loadMarket(AAPL)).toBeUndefined()
    cache.subscribeTickers("list", [AAPL])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(api.brokerGet).not.toHaveBeenCalled()
    cache.destroy()
  })

  test("subscribeTickers polls quotes into the market and leaves the websocket alone", async () => {
    const {cache, api, server, calls, events} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    await cache.loadMarket(AAPL)
    await cache.loadMarket(MSFT)
    const before = calls("quotes").length

    cache.subscribeTickers("list", [AAPL, MSFT, "BINA_USDT_BTC"])
    await vi.advanceTimersByTimeAsync(0)
    expect(calls("quotes").length).toBe(before + 1)
    expect(calls("quotes").at(-1)[2].params.symbols).toBe(`${AAPL},${MSFT}`)

    server.price = 200
    await vi.advanceTimersByTimeAsync(5000)
    const market = cache.getMarket(AAPL)
    expect(market.lastPrice.toNumber()).toBe(200)
    expect(market.bidPrice.toNumber()).toBe(199.99)
    expect(market.openPrice.toNumber()).toBe(189.5) // previous close, like chp
    expect(market.change).toBe(0.53)
    expect(events.filter((e) => e.name === "tickersUpdated" && e.exchangeCode === "IBKR").length).toBeGreaterThan(0)

    await vi.advanceTimersByTimeAsync(1000) // websocket flush
    expect(api.subscribeTickers).toHaveBeenCalledWith(["BINA_USDT_BTC"], false, expect.any(Function))

    cache.unsubscribeAllTickers("list")
    const stopped = calls("quotes").length
    await vi.advanceTimersByTimeAsync(20_000)
    expect(calls("quotes").length).toBe(stopped)
    cache.destroy()
  })

  test("session_ended stops polling until the account is set again", async () => {
    const {cache, server, calls, events} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    server.quotesError = brokerError(401, "session_ended")
    cache.subscribeTickers("list", [AAPL])
    await vi.advanceTimersByTimeAsync(0)
    expect(events.find((e) => e.name === "brokerError")).toMatchObject({exchangeCode: "IBKR", status: 401, code: "session_ended"})

    const failed = calls("quotes").length
    await vi.advanceTimersByTimeAsync(30_000)
    expect(calls("quotes").length).toBe(failed)

    server.quotesError = undefined
    cache.setBrokerAccount("IBKR", "enc-key-2")
    await vi.advanceTimersByTimeAsync(0)
    expect(calls("quotes").length).toBe(failed + 1)
    expect(calls("quotes").at(-1)[2].encryptedApiKey).toBe("enc-key-2")
    cache.destroy()
  })

  test("removing the account drops its markets", async () => {
    const {cache} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    await cache.loadMarket(AAPL)
    cache.setBrokerAccount("IBKR", null)
    expect(cache.hasBrokerAccount("IBKR")).toBe(false)
    expect(cache.getMarket(AAPL)).toBeUndefined()
    cache.destroy()
  })

  test("searchBrokerInstruments hits /instruments", async () => {
    const {cache, api} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    const results = await cache.searchBrokerInstruments("AAPL", {type: "stock"})
    expect(results[0].name).toBe(AAPL)
    expect(api.brokerGet).toHaveBeenCalledWith("IBKR", "instruments", {encryptedApiKey: "enc-key", params: {query: "AAPL", type: "stock"}})
    cache.destroy()
  })

  test("fetchCandles pages /history backwards and sorts the bars", async () => {
    const {cache, server, calls} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    const bars = (ts: number[]) => ({s: "ok", t: ts, o: ts.map(() => 1), h: ts.map(() => 2), l: ts.map(() => 0.5), c: ts.map(() => 1.5), v: ts.map(() => 10)})
    server.history = [bars([3000, 3600, 4200]), bars([1800, 2400, 3000]), {s: "no_data"}]

    const candles = await cache.fetchCandles({coinraySymbol: AAPL, resolution: "10", start: 0, end: 5000})
    expect(candles.map((c) => c.time.getTime() / 1000)).toEqual([1800, 2400, 3000, 3600, 4200])
    expect(candles[0]).toMatchObject({open: 1, high: 2, low: 0.5, close: 1.5, baseVolume: 10, quoteVolume: 15})
    const history = calls("history").map(([, , {params}]) => params)
    expect(history[0]).toMatchObject({symbol: AAPL, resolution: "10", from: 0, to: 5000})
    expect(history[1].to).toBe(3000)
    expect(history[2].to).toBe(1800)

    expect(await cache.fetchCandles({coinraySymbol: AAPL, resolution: "360", start: 0, end: 5000})).toEqual([])
    cache.destroy()
  })

  test("subscribeCandles folds polled prices into the live bar", async () => {
    const {cache, server} = await setup()
    cache.setBrokerAccount("IBKR", "enc-key")
    const now = Date.now()
    const barStart = now - (now % 60_000)
    const lastCandle = {time: new Date(barStart), open: 190, high: 191, low: 189, close: 190, baseVolume: 5, quoteVolume: 950, numTrades: 0}
    const received: any[] = []
    const callback = ({candle}) => received.push(candle)
    await cache.subscribeCandles({coinraySymbol: AAPL, resolution: "1", lastCandle}, callback)
    server.price = 192
    await vi.advanceTimersByTimeAsync(0)
    expect(received.at(-1)).toMatchObject({open: 190, high: 192, low: 189, close: 192})
    expect(received.at(-1).time.getTime()).toBe(barStart)

    await cache.unsubscribeCandles({coinraySymbol: AAPL, resolution: "1"}, callback)
    const count = received.length
    await vi.advanceTimersByTimeAsync(20_000)
    expect(received.length).toBe(count)
    cache.destroy()
  })

  test("order book and trades are no-ops for broker symbols", async () => {
    const {cache} = await setup()
    await expect(cache.subscribeOrderBook({coinraySymbol: AAPL}, () => undefined)).resolves.toBeUndefined()
    await expect(cache.subscribeTrades({coinraySymbol: AAPL}, () => undefined)).resolves.toBeUndefined()
    cache.destroy()
  })
})

describe("Broker.barTime", () => {
  test("intraday bars follow the last bar's grid", () => {
    const last = new Date(Date.UTC(2026, 10, 20, 13, 30)) // 08:30 ET-aligned grid
    expect(Broker.barTime("60", last, Date.UTC(2026, 10, 20, 14, 10))).toBe(last.getTime())
    expect(Broker.barTime("60", last, Date.UTC(2026, 10, 20, 14, 40))).toBe(Date.UTC(2026, 10, 20, 14, 30))
  })

  test("day bars keep the last bar's time on the same UTC day and start a new one on the next", () => {
    const last = new Date(Date.UTC(2026, 10, 20, 5))
    expect(Broker.barTime("1D", last, Date.UTC(2026, 10, 20, 20))).toBe(last.getTime())
    expect(Broker.barTime("1D", last, Date.UTC(2026, 10, 23, 15))).toBe(Date.UTC(2026, 10, 23))
  })

  test("volume grows by the change in day volume between polls", () => {
    const listener: any = {coinraySymbol: AAPL, resolution: "1", callback: () => undefined}
    const t = Date.UTC(2026, 10, 20, 14, 0, 10)
    Broker.foldPrice(listener, 100, 1000, t)
    const candle = Broker.foldPrice(listener, 101, 1040, t + 5000)
    expect(candle).toMatchObject({open: 100, close: 101, high: 101, low: 100, baseVolume: 40})
  })
})
