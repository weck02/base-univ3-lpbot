# base-univ3-lpbot

Automata, egyoldalu USDC likviditasbot Uniswap v3-ra, Base lancon. A CryptoGnome/dlmmbot (Meteora DLMM, Solana) logikajabol inspiralodott atirat, TypeScript + viem.

## Mukodes

1. **Scanner**: GeckoTerminal trending/new poolok Base-en, csak Uniswap v3 es USDC parok.
2. **Vetting**: likviditas, forgalom, forgalom/likviditas arany, kor, dijszint + GoPlus token-biztonsagi ellenorzes (honeypot, adok, mintable, hidden owner).
3. **Ranges**: USDC-vel egyoldalu tartomany az aktualis ar alatt (a USDC token0/token1 pozicioja szerint kezelve). Ha az ar a tartomanyba er, a pozicio fokozatosan tokenre valt (limit vetel + dij).
4. **Executor**: mint / decreaseLiquidity / collect / burn a NonfungiblePositionManageren, kilepeskor swap USDC-re (SwapRouter02).
5. **Risk**: stop-loss, take-profit, max tartasi ido, ujracentralas ha a pozicio nem toltodott ki, napi vesztesegplafon.

## Hasznalat

```
npm install
cp .env.example .env
npm start
```

Alapertelmezetten **paper mod** fut (LIVE=false): nincs eles tranzakcio, az allapot a `data/state.json` fajlban van. A paper ertekeles a pozicio-matematikara epul, a dijbevetelt nem becsli (konzervativ).

## Eles mod

- `LIVE=true` es `PRIVATE_KEY` (kizarolag burner tarca, kis osszeggel).
- Eloszor paper modban futtasd napokig.
- A GoPlus ellenorzes nem tokeletes; memecoin LP-nel a teljes tokeosszeg elveszhet.

## Cimek (Base)

NonfungiblePositionManager `0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1`, Factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD`, QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, SwapRouter02 `0x2626664c2603336E57B271c5C0b26F421741e481`, USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.

Nem penzugyi tanacs. Sajat felelossegre hasznald.
