import Coinray from "./coinray";
import CoinrayCache from "./coinray-cache";

/**
 * Altrady Data endpoints (formerly Coinray). The old coinray.eu hosts keep
 * working as aliases; these are the names to use in new code.
 */
export const ALTRADY_DATA_ENDPOINTS = {
  apiEndpoint: "https://data-gateway.altrady.com",
  orderEndpoint: "https://data-gateway.altrady.com",
  websocketEndpoint: "wss://data-gateway.altrady.com/v1",
};

type Endpoints = Partial<typeof ALTRADY_DATA_ENDPOINTS>;

/**
 * The Altrady Data API client: the same client as `Coinray`, defaulting to the
 * Altrady Data gateway. Pass endpoints to override any of them.
 */
export class AltradyData extends Coinray {
  constructor(token: string, endpoints: Endpoints = {}) {
    super(token, { ...ALTRADY_DATA_ENDPOINTS, ...endpoints });
  }
}

/**
 * `CoinrayCache` (exchanges and markets, kept fresh) for the Altrady Data API,
 * defaulting to the Altrady Data gateway.
 */
export class AltradyDataCache extends CoinrayCache {
  constructor(token: string, endpoints: Endpoints = {}, ...rest: any[]) {
    super(token, { ...ALTRADY_DATA_ENDPOINTS, ...endpoints }, ...(rest as []));
  }
}
