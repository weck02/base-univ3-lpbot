# base-univ3-lpbot

Automata, egyoldalu WETH likviditasbot Uniswap v3-ra, Base lancon. A CryptoGnome/dlmmbot (Meteora DLMM, Solana) logikajabol inspiralodott atirat, TypeScript + viem.

## Mukodes

1. **Scanner**: GeckoTerminal trending, uj es forgalom szerint rendezett Uniswap v3 poolok Base-en (tobb oldal), csak WETH parok. A stabil es blue chip tokenek (USDC, USDbC, DAI, cbBTC, cbETH, wstETH) ki vannak hagyva.
2. **Vetting**: likviditas, forgalom, forgalom/likviditas arany, kor, dijszint + GoPlus token-biztonsagi ellenorzes (honeypot, adok, mintable, hidden owner).
3. **Ranges**: WETH-tel egyoldalu tartomany az aktualis ar alatt (a WETH token0/token1 pozicioja szerint kezelve). Ha az ar a tartomanyba er, a pozicio fokozatosan tokenre valt (limit vetel + dij).
4. **Executor**: mint / decreaseLiquidity / collect / burn a NonfungiblePositionManageren, kilepeskor swap WETH-re (SwapRouter02).
5. **Risk**: stop-loss, take-profit (WETH-ben merve), max tartasi ido, ujracentralas ha a pozicio nem toltodott ki, napi vesztesegplafon (USD).
6. **Ar**: az ETH/USD arfolyamot a GeckoTerminal adja (60 masodperces cache). A `POSITION_USD` nyitaskor WETH-re van atszamolva, a dij es a gas USD-bol.

## Hasznalat

```
npm install
cp .env.example .env
npm start
```

Alapertelmezetten **paper mod** fut (LIVE=false): nincs eles tranzakcio, az allapot a `data/state.json` fajlban van. A paper mod konzervativ dijbecslest, kilepesi csuszast es gas-koltseget szamol.

Figyelem: ha a regi USDC-s verzio `data/state.json` fajljaban nyitott pozicio van, torold a fajlt az atallas elott.

## Eles mod

- `LIVE=true` es `PRIVATE_KEY` (kizarolag burner tarca, kis osszeggel).
- A tarcan WETH kell, a bot nem wrappeli az ETH-t.
- Eloszor paper modban futtasd napokig.
- A GoPlus ellenorzes nem tokeletes; memecoin LP-nel a teljes tokeosszeg elveszhet.

## Cimek (Base)

NonfungiblePositionManager `0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1`, Factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD`, QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, SwapRouter02 `0x2626664c2603336E57B271c5C0b26F421741e481`, WETH `0x4200000000000000000000000000000000000006`.

Nem penzugyi tanacs. Sajat felelossegre hasznald.
