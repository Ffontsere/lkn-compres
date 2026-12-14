# desplegar.ps1 - Primer desplegament de lkn-compres (compte personal de Cloudflare + GitHub públic)
# Execució: doble clic a desplegar.bat, o bé:  powershell -ExecutionPolicy Bypass -File desplegar.ps1
# Es pot tornar a executar: els passos que ja estan fets se salten.
# Continue: wrangler i npm escriuen avisos a stderr; cada pas es comprova amb $LASTEXITCODE
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Pas($t) { Write-Host "`n=== $t" -ForegroundColor Green }
function Atura($t) { Write-Host "`nATURAT: $t" -ForegroundColor Red; Read-Host 'Prem Retorn per tancar'; exit 1 }
function Cal($c) { if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { Atura "Falta '$c' en aquest PC." } }
function SiNo($q) { (Read-Host "$q (s/n)") -match '^[sS]' }
function LlistaD1 {
  $raw = (npx wrangler d1 list --json | Out-String)
  $i = $raw.IndexOf('[')
  if ($i -lt 0) { Atura "No s'ha pogut llegir la llista de bases D1" }
  return ($raw.Substring($i) | ConvertFrom-Json)
}

Cal node; Cal npm; Cal git

Pas '1/7 Dependències'
npm install
if ($LASTEXITCODE) { Atura 'npm install ha fallat' }

Pas '2/7 Proves'
npm test
if ($LASTEXITCODE) { Atura 'Les proves fallen: no es publica res' }

Pas '3/7 Sessió de Cloudflare'
$who = (npx wrangler whoami 2>&1 | Out-String)
Write-Host $who
if ($who -match 'not authenticated' -or -not (SiNo 'És el compte on vols publicar lkn-compres?')) {
  Write-Host "S'obrirà el navegador per entrar a Cloudflare i autoritzar Wrangler."
  npx wrangler login
  if ($LASTEXITCODE) { Atura 'No s''ha pogut entrar a Cloudflare' }
}

Pas '4/7 Base de dades D1 lkn-compres'
$toml = Get-Content wrangler.toml -Raw -Encoding UTF8
if ($toml -match 'POSAR-AQUI-EL-ID-DE-LA-D1') {
  $db = LlistaD1 | Where-Object { $_.name -eq 'lkn-compres' }
  if (-not $db) {
    'n' | npx wrangler d1 create lkn-compres
    if ($LASTEXITCODE) { Atura 'No s''ha pogut crear la D1' }
    $db = LlistaD1 | Where-Object { $_.name -eq 'lkn-compres' }
  }
  if (-not $db) { Atura 'No trobo la D1 lkn-compres' }
  $toml = $toml.Replace('POSAR-AQUI-EL-ID-DE-LA-D1', $db.uuid)
  [IO.File]::WriteAllText((Join-Path $PWD 'wrangler.toml'), $toml, (New-Object Text.UTF8Encoding $false))
  Write-Host "database_id = $($db.uuid) (desat a wrangler.toml)"
} else { Write-Host 'La D1 ja està configurada a wrangler.toml' }
npx wrangler d1 execute lkn-compres --remote --file=schema.sql --yes
if ($LASTEXITCODE) { Atura 'No s''han pogut crear les taules' }

Pas '5/7 Publicar el Worker'
npm run deploy
if ($LASTEXITCODE) { Atura 'El desplegament ha fallat' }

Pas '6/7 Usuaris (secrets del Worker, no van a GitHub)'
if (SiNo 'Vols posar ara els correus dels usuaris?') {
  $ed = Read-Host 'Correus que CARREGUEN documents (separats per comes)'
  if ($ed) { $ed | npx wrangler secret put EDITORS; if ($LASTEXITCODE) { Atura 'No s''ha pogut desar EDITORS' } }
  $co = Read-Host 'Correus que NOMÉS CONSULTEN (separats per comes, o Retorn si cap)'
  if ($co) { $co | npx wrangler secret put CONSULTA; if ($LASTEXITCODE) { Atura 'No s''ha pogut desar CONSULTA' } }
}

Pas '7/7 Repositori públic a GitHub'
# La prova automàtica de GitHub arriba com a ci\proves.yml (les carpetes .github no es poden escriure en remot)
if (Test-Path ci\proves.yml) {
  New-Item -ItemType Directory -Force .github\workflows | Out-Null
  Move-Item -Force ci\proves.yml .github\workflows\proves.yml
  Remove-Item ci -ErrorAction SilentlyContinue
}
if (-not (Test-Path .git)) {
  git init -b main | Out-Null
  git add -A
  git commit -m 'lkn-compres: control de compres Pettinaroli' | Out-Null
}
$privat = git ls-files | Select-String -Pattern '\.pdf$|privats/|\.dev\.vars'
if ($privat) { Atura "Hi ha fitxers privats al repo: $privat" }
if (git remote) {
  Write-Host 'El repositori ja té remot: només es pugen els canvis.'
  git push
} elseif (Get-Command gh -ErrorAction SilentlyContinue) {
  if (SiNo 'Crear el repositori PÚBLIC lkn-compres al teu GitHub i pujar-hi el codi?') {
    gh repo create lkn-compres --public --source . --push --description 'Control de compres Pettinaroli (LKN)'
    if ($LASTEXITCODE) { Atura 'No s''ha pogut crear el repositori' }
    $repo = gh repo view --json nameWithOwner -q .nameWithOwner
    gh repo edit $repo --enable-auto-merge --delete-branch-on-merge | Out-Null
    $prot = '{"required_status_checks":{"strict":false,"contexts":["proves"]},"enforce_admins":false,"required_pull_request_reviews":null,"restrictions":null}'
    $prot | gh api -X PUT "repos/$repo/branches/main/protection" --input - | Out-Null
    Write-Host "Repositori: https://github.com/$repo (main protegida amb el check «proves»)"
  }
} else {
  Write-Host "No hi ha l'eina gh. Crea el repo públic lkn-compres a GitHub i després:"
  Write-Host '  git remote add origin https://github.com/<usuari>/lkn-compres.git'
  Write-Host '  git push -u origin main'
}

Pas 'Fet'
Write-Host "Falta un sol pas, al tauler de Cloudflare:"
Write-Host "  Workers & Pages > lkn-compres > Access > Protect this Worker behind Access > All traffic"
Write-Host "  i a la política hi poses els correus dels usuaris."
Write-Host "Fins aleshores l'adreça respon «Cal entrar amb Cloudflare Access» i no es veu res."
Read-Host 'Prem Retorn per tancar'
