# lkn-compres — Control de compres Pettinaroli

Valida les confirmacions de Pettinaroli contra les comandes de compra de LKN i controla els terminis de sortida de fàbrica amb els albarans.

- **Llegeix sense IA** els 3 PDFs de format fix: comanda de compra LKN (A3), confirmació CE.. i albarà DDT.. (`src/parsers.js`).
- **Creua** comanda ↔ confirmació ↔ albarà per *número de comanda + codi Pettinaroli* (`src/logica.js`).
- **Worker** `lkn-compres` + **D1** `lkn-compres`; la pàgina la serveix el mateix Worker, protegida amb **Cloudflare Access**.

## Estructura

| Fitxer | Què és |
|---|---|
| `src/index.template.html` | Interfície (HTML únic). `build.mjs` hi insereix els lectors i genera `public/index.html`. |
| `src/parsers.js` | Lectors dels PDFs (pdf.js, posicions del text). |
| `src/logica.js` | Creuament, validació, retards, alertes i resum setmanal. |
| `src/worker.js` | API, validació de l'usuari d'Access, rols i cron dels dimecres. |
| `schema.sql` | Taules D1. |
| `tests/` | Proves. `tests/fixtures/*.json` són mostres anonimitzades (preus inventats, noms genèrics). `tests/privats/` és per als PDFs reals i no es puja a GitHub. |

**No editeu `public/index.html` a mà**: es genera amb `npm run build`.

## Proves

```
npm install
npm test
```

**El repo és públic: no hi pugeu mai PDFs reals.** Els PDFs de Pettinaroli porten preus nets, descomptes, clients i agents.

- Un PDF real que es llegeixi malament: deseu-lo a `tests/privats/` (ignorat per git) i afegiu-ne la prova a `tests/privats.test.mjs`. Aquestes proves només passen al vostre PC; a GitHub se salten.
- Les mostres públiques de `tests/fixtures/` es generen a partir dels PDFs privats amb `node tests/anonimitza.mjs`. Les substitucions de noms i condicions són a `tests/privats/anonimitza.json` (privat). Abans de pujar una mostra nova, obriu el JSON i comproveu que no hi queda cap nom, preu ni condició real.

## Provar en local

```
npm run db:local          # crea les taules a la D1 local (només la primera vegada)
npm run dev               # http://127.0.0.1:8787
```

Cal un fitxer `.dev.vars` (no es puja a GitHub):

```
DEV_USER=el-teu-correu@empresa.com
EDITORS=el-teu-correu@empresa.com
```

`DEV_USER` només funciona amb `localhost`/`127.0.0.1`; publicat no fa res.

## Desplegament (provisional: compte personal de Cloudflare)

**La manera ràpida:** doble clic a `desplegar.bat`. Fa tots els passos d'aquesta secció menys el d'Access, i es pot tornar a executar sense perill.


> ⚠️ És una eina de LKN publicada al compte **personal** mentre l'empresa no tingui compte de Cloudflare.
> Quan el tingui, seguiu «Passar al compte de l'empresa» (més avall). Feu servir sempre el prefix `lkn-` i mai el KV `FF_DATA`.

El repo de GitHub és **públic**: no hi ha cap secret ni cap dada real. Els correus dels usuaris són secrets del Worker; les dades viuen a la D1.

1. Al PC, a la carpeta del projecte:
   ```
   npm install
   npx wrangler login
   ```
2. Crear la base i les taules:
   ```
   npx wrangler d1 create lkn-compres
   ```
   Copieu el `database_id` que surt a `wrangler.toml`, i després:
   ```
   npx wrangler d1 execute lkn-compres --remote --file=schema.sql
   ```
3. Els correus dels usuaris, com a secrets (no al `wrangler.toml`):
   ```
   npx wrangler secret put EDITORS      # els qui carreguen documents i canvien dates, separats per comes
   npx wrangler secret put CONSULTA     # els qui només consulten
   ```
   (Si és el primer cop i el Worker encara no existeix, `wrangler` proposa crear-lo: digueu que sí.)
4. Publicar: `npm run deploy` (abans passa les proves). L'adreça serà `https://lkn-compres.<subdomini>.workers.dev`.
   Fins que activeu Access, respondrà «Cal entrar amb Cloudflare Access»: és correcte, no es veu res.
5. **Activar Access sobre el Worker**: *Workers & Pages → lkn-compres → pestanya Access → Protect this Worker behind Access → All traffic*.
   - A la política, autoritzeu els correus dels 4 usuaris. Entraran amb un codi que els arriba al correu.
   - Si el compte encara no té Zero Trust, primer el tauler us farà configurar-lo: trieu el pla **Free** (fins a 50 usuaris, 0 €).
   - Ja està: no cal copiar cap clau. El Worker rep el correu de l'usuari validat per Cloudflare.

Un correu ha d'estar **a la política d'Access** (per poder entrar) **i a `EDITORS` o `CONSULTA`** (per tenir permisos). Si només és a Access, veurà «no té accés a aquesta eina».

### Passar al compte de l'empresa

1. Exportar les dades del compte personal:
   ```
   npx wrangler d1 export lkn-compres --remote --output=lkn-compres.sql
   ```
2. `npx wrangler logout`, `npx wrangler login` amb el compte de l'empresa, `npx wrangler d1 create lkn-compres` i posar el nou `database_id` a `wrangler.toml`.
3. Importar les dades:
   ```
   npx wrangler d1 execute lkn-compres --remote --file=lkn-compres.sql
   ```
   L'exportació ja porta les taules; no cal passar `schema.sql`.
4. Tornar a posar els secrets `EDITORS` i `CONSULTA`, fer `npm run deploy`, activar Access sobre el Worker al compte nou i avisar els usuaris de l'adreça nova.
5. Comprovar que tot hi és, i després esborrar el Worker i la D1 del compte personal.

### Resum dels dimecres per correu (opcional)

El cron (`0 7 * * 3`) calcula el resum cada dimecres. Per enviar-lo per correu cal tenir **Email Routing** actiu en un domini del compte de Cloudflare i verificar-hi l'adreça de destinació. Després, descomenteu `CORREU_DE`, `CORREU_A` i el bloc `[[send_email]]` de `wrangler.toml`.

Si no es configura, el resum es pot copiar o obrir a Outlook des de *Configuració → Resum dels dimecres*.

## Regles de negoci

- **Data prevista** = data de sortida (SPEDIZIONE) de la confirmació. Si Pettinaroli avisa per correu, es canvia a mà a *Pendents → Canviar data prevista*. Es guarda l'historial i es pot aplicar a totes les línies pendents del mateix article.
- **Retard d'un enviament** = data de l'albarà − data confirmada **original**. Els canvis manuals no amaguen el retard als indicadors.
- **Preu**: Pettinaroli posa el preu net arrodonit a 2 decimals; es tolera 0,01 €/u (configurable).
- **Albarans**: les quantitats s'assignen a les línies pendents de la mateixa comanda i codi, per ordre. Les que superen el pendent es marquen com a «Més del pendent».
- **Comandes anteriors** a la data d'inici (1/12/2026): es controlen, però no compten als indicadors. Si un albarà porta material d'una comanda no carregada, es marca «Comanda anterior» si és d'abans de l'inici (per la data o pel número), o «Comanda no carregada» si no ho és.
- **Destinació**: si la confirmació porta DESTINAZIONE i la comanda anava al magatzem (o al revés), es marca com a incidència.
- **Substituir una comanda** ja desada esborra els canvis manuals de data de les seves línies.
