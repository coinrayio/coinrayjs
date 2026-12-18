import {describe, it, expect, vi} from "vitest"
import Coinray from "../lib"

// Charts stopped at 1 January 2018: getHistoryCandles answered [] for any older
// year without asking the backend, which has history back to 2013 on some markets.
describe("getHistoryCandles before 2018", () => {
  it("asks the backend for years before 2018", async () => {
    const coinray = new Coinray("token")
    const get = vi.fn().mockResolvedValue({
      result: {candles: [[1388534400, "1", "2", "0.5", "1.5", "10", "15"]]}
    })
    ;(coinray as any).get = get

    const candles = await coinray.getHistoryCandles({
      version: "v2",
      params: {symbol: "BINA_USDT_BTC", resolution: "1D", year: 2014}
    })

    expect(get).toHaveBeenCalledWith("candles/history", expect.objectContaining({params: expect.objectContaining({year: 2014})}))
    expect(candles).toHaveLength(1)
  })
})
