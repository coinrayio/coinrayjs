import { describe, it, expect } from "vitest";
import Coinray, { AltradyData, AltradyDataCache, ALTRADY_DATA_ENDPOINTS, Coinray as NamedCoinray } from "../lib/index";

describe("Altrady Data names", () => {
  it("defaults AltradyData to the Altrady Data gateway", () => {
    const client = new AltradyData("token");
    expect(client).toBeInstanceOf(Coinray);
    expect(client.config).toEqual(ALTRADY_DATA_ENDPOINTS);
  });

  it("lets endpoints be overridden one at a time", () => {
    const client = new AltradyData("token", { apiEndpoint: "https://api.example" });
    expect(client.config.apiEndpoint).toBe("https://api.example");
    expect(client.config.websocketEndpoint).toBe("wss://data-gateway.altrady.com/v1");
  });

  it("keeps Coinray as default and named export, with its old defaults", () => {
    expect(NamedCoinray).toBe(Coinray);
    expect(new Coinray("token").config.apiEndpoint).toBe("https://api.coinray.eu");
  });

  it("points AltradyDataCache's client at the Altrady Data gateway", () => {
    const cache = new AltradyDataCache("token");
    expect((cache as any).rootApi.config).toEqual(ALTRADY_DATA_ENDPOINTS);
  });
});
