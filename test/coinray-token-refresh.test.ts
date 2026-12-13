import {describe, test, expect, vi, beforeEach} from "vitest"

const axiosMock = vi.hoisted(() => vi.fn())
vi.mock("axios", () => ({default: axiosMock}))

import Coinray from "../lib/coinray"

const ok = (data: any) => ({status: 200, data, headers: {}})
const b64 = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url")
const jwt = (kid: string) => `${b64({alg: "HS256", kid})}.${b64({sub: "acc", exp: Math.floor(Date.now() / 1000) + 3600})}.sig`
const refused = (status: number, data: any) => ({response: {status, data}})

function coinray(refresh?: () => Promise<string>) {
  const api = new Coinray(jwt("old"), {apiEndpoint: "http://api", orderEndpoint: "http://orders", websocketEndpoint: "ws://ws"})
  if (refresh) (api as any)._onTokenExpired = refresh
  return api
}
const sentToken = (call: any[]) => call[0].headers["Authorization"].replace("Bearer ", "")

// The constructor also asks for the server time: answer that apart, and queue answers for the rest.
let queue: any[] = []
const answer = (...items: any[]) => { queue = items }
const calls = () => axiosMock.mock.calls.filter((c) => !c[0].url.includes("coinray/time"))
beforeEach(() => {
  axiosMock.mockReset()
  queue = []
  axiosMock.mockImplementation(async (options: any) => {
    if (options.url.includes("coinray/time")) return ok({time: Date.now()})
    const next = queue.length > 1 ? queue.shift() : queue[0]
    if (next?.response) throw next
    return next ?? ok({})
  })
})

describe("refresh on a refused token", () => {
  test("403 invalid_vault_key: refreshes once and retries with the new token", async () => {
    const fresh = jwt("new")
    const refresh = vi.fn(async () => fresh)
    answer(refused(403, {error: {code: "-1", message: "invalid_vault_key"}}), ok({result: 1}))
    const {result} = await coinray(refresh).get("account/balances")
    expect(result).toEqual({result: 1})
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(sentToken(calls()[1])).toBe(fresh)
  })

  test("gateway plain 401 and 'Unknown signing key' also refresh", async () => {
    for (const error of [refused(401, "invalid token"), refused(403, {error: {code: "-1", message: "Authentication failed code: 4007, message: Unknown signing key"}})]) {
      axiosMock.mockClear()
      const refresh = vi.fn(async () => jwt("new"))
      answer(error, ok({}))
      await coinray(refresh).get("x", {version: "v1"})
      expect(refresh).toHaveBeenCalledTimes(1)
    }
  })

  test("permission 403s and broker session 401s do not refresh", async () => {
    for (const error of [refused(403, {error: {code: 1, message: "bad signature"}}), refused(401, {s: "error", errmsg: "Broker session ended", code: "session_ended"})]) {
      axiosMock.mockClear()
      const refresh = vi.fn(async () => jwt("new"))
      answer(error)
      await expect(coinray(refresh).get("x")).rejects.toMatchObject({status: error.response.status})
      expect(refresh).not.toHaveBeenCalled()
      expect(calls()).toHaveLength(1)
    }
  })

  test("retries at most once, and not without a callback or when the same token comes back", async () => {
    const error = refused(403, {error: {code: "-1", message: "invalid_vault_key"}})
    answer(error)
    const refresh = vi.fn(async () => jwt("new"))
    await expect(coinray(refresh).get("x")).rejects.toMatchObject({status: 403})
    expect(calls()).toHaveLength(2)

    axiosMock.mockClear()
    await expect(coinray().get("x")).rejects.toMatchObject({status: 403})
    expect(calls()).toHaveLength(1)

    axiosMock.mockClear()
    const api = coinray()
    const same = (api as any)._token
    ;(api as any)._onTokenExpired = vi.fn(async () => same)
    await expect(api.get("x")).rejects.toMatchObject({status: 403})
    expect(calls()).toHaveLength(1)
  })

  test("concurrent refused requests share one refresh", async () => {
    let resolve: (t: string) => void = () => {}
    const refresh = vi.fn(() => new Promise<string>((r) => (resolve = r)))
    const api = coinray(refresh)
    const error = refused(403, {error: {code: "-1", message: "invalid_vault_key"}})
    answer(error, error, ok({}))
    const both = Promise.all([api.get("a"), api.get("b")])
    await new Promise((r) => setTimeout(r, 0))
    resolve(jwt("new"))
    await both
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
