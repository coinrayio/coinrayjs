# @altrady/data: the JavaScript SDK for the Altrady Data API

Formerly published as `coinrayjs` (class `Coinray`); both names still work.

## Usage

```js
import { AltradyData } from "@altrady/data"

let client = new AltradyData(token);
```

### Subscribe to trades
```js
const handle = client.subscribeTrades({coinraySymbol: "BINA_BTC_ETH"}, (msg) => console.log("BINA_BTC_ETH:", msg));
client.unsubscribeTrades({coinraySymbol: "BINA_BTC_ETH"}, handle);
```

### Subscribe to candles
```js
const handle = client.subscribeCandles({coinraySymbol: "BINA_BTC_ETH", resolution: "60"}, (msg) => console.log("BINA_BTC_ETH:", msg));
client.unsubscribeCandles({coinraySymbol: "BINA_BTC_ETH", resolution: "60"}, handle);
```

---

## License

[MIT](LICENSE)
