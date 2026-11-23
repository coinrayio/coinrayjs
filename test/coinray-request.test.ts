import {describe, test, expect, vi, beforeEach} from "vitest"

const axiosMock = vi.hoisted(() => vi.fn())
vi.mock("axios", () => ({default: axiosMock}))

import Coinray from "../lib/coinray"

const ok = (data: any) => ({status: 200, data, headers: {}})

function coinray() {
  const api = new Coinray("token", {apiEndpoint: "http://api", orderEndpoint: "http://orders", websocketEndpoint: "ws://ws"})
  api.getToken = async () => "token"
  api.authenticateDevice("cred.jwe", "session-key")
  return api
}

beforeEach(() => {
  axiosMock.mockReset()
  axiosMock.mockResolvedValue(ok({s: "ok", d: []}))
})

describe("Coinray._request", () => {
  test("query values are URL-encoded, commas stay literal", async () => {
    await coinray().get("tickers", {version: "v1", params: {exchanges: "BINA,KUCN"}})
    expect(axiosMock.mock.calls[0][0].url).toBe("http://api/api/v1/tickers?exchanges=BINA,KUCN")

    await coinray().get("candles/open", {params: {symbol: "BINA_USDT_ETH / BINA_USDT_BTC", resolution: "60"}})
    expect(axiosMock.mock.calls[1][0].url).toBe("http://api/api/v2/candles/open?symbol=BINA_USDT_ETH%20%2F%20BINA_USDT_BTC&resolution=60")
  })

  test("empty values are left out, zero is kept", async () => {
    await coinray().get("x", {version: "v1", params: {a: undefined, b: null, c: "", d: 0, e: "y"}})
    expect(axiosMock.mock.calls[0][0].url).toBe("http://api/api/v1/x?d=0&e=y")
  })

  test("brokerGet signs the encoded URI and sends the broker credentials", async () => {
    await coinray().brokerGet("IBKR", "instruments", {encryptedApiKey: "enc", params: {query: "AT&T"}})
    const {url, headers} = axiosMock.mock.calls[0][0]
    expect(url).toBe("http://orders/api/v2/broker/IBKR/instruments?query=AT%26T&credential=cred.jwe&encryptedApiKey=enc")
    expect(headers["Cr-Signature"]).toMatch(/^[0-9a-f]{64}$/)
    expect(headers["Cr-Nonce"]).toBeDefined()
  })

  test("broker errors keep their code and message", async () => {
    axiosMock.mockRejectedValue({response: {status: 401, data: {s: "error", errmsg: "Broker session ended", code: "session_ended"}}})
    const error = await coinray().brokerGet("IBKR", "quotes", {encryptedApiKey: "enc", params: {symbols: "IBKR_USD_AAPL_265598"}}).catch((e) => e)
    expect(error).toMatchObject({status: 401, errorCode: "session_ended", errorMessage: "Broker session ended"})
  })

  test("other errors are read from data.error as before", async () => {
    axiosMock.mockRejectedValue({response: {status: 403, data: {error: {code: 1, message: "bad signature"}}}})
    const error = await coinray().get("account/balances").catch((e) => e)
    expect(error).toMatchObject({status: 403, errorCode: 1, errorMessage: "bad signature"})
  })
})
