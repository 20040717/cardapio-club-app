# Teste do app Cardápio Club num Windows de verdade (runner do GitHub). Uso: pwsh testes/windows.ps1 -Etapa instalar|subir|noar
param([string]$Etapa = 'instalar')
$ErrorActionPreference = 'Continue'
# o programa troca de versão DE PROPÓSITO de madrugada (2h às 5h, hora do computador): o relógio deste Windows fica no meio do dia
# (18/12/2026: o teste rodou às 4h UTC e acusou "painel ocupado: não troca" à toa)
$alvo = 12 - [DateTime]::UtcNow.Hour; $fz = @(Get-TimeZone -ListAvailable | Where-Object { $_.BaseUtcOffset.TotalHours -eq $alvo } | Sort-Object SupportsDaylightSavingTime)[0]
if ($fz) { Set-TimeZone -Id $fz.Id; Write-Host "relógio do teste: $($fz.Id), $((Get-Date).ToString('HH:mm'))" }
$RES = @(); $FOTOS = "$PWD\fotos"; New-Item -ItemType Directory -Force $FOTOS | Out-Null
function Ok($nome, $cond, $det = '') { $script:RES += [pscustomobject]@{ ok = [bool]$cond; teste = $nome; detalhe = "$det" }; Write-Host ("{0} {1} {2}" -f ($(if ($cond) { 'OK  ' } else { 'ERRO' }), $nome, $det)) }
$INST = "$env:LOCALAPPDATA\Programs\cardapio-club"; $EXE = "$INST\CardapioClub.exe"
$CHAVE = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CardapioClub'
$MESA = [Environment]::GetFolderPath('Desktop'); $MENU = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
function Principais { @(Get-CimInstance Win32_Process -Filter "Name='CardapioClub.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' }) }
function Cdp { $o = node testes/cdp.mjs @args 2>&1 | Out-String; try { $o.Trim() | ConvertFrom-Json } catch { [pscustomobject]@{ erro = $o.Trim() } } }
function Js($x) { $env:CC_JS = $x; Cdp js }
function FotoTela($nome) {
  try { Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size); $bmp.Save("$FOTOS\$nome.png"); $g.Dispose(); $bmp.Dispose() } catch { Write-Host "sem foto da tela: $_" }
}
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);'
function JanelaVisivel { @(Get-Process CardapioClub -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count -gt 0 }
function FecharNoX {   # igual a clicar no X da janela (WM_CLOSE)
  Get-Process CardapioClub -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [W.U]::PostMessage($_.MainWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
  Start-Sleep 4
}
function AbrirComDepuracao {
  Get-Process CardapioClub -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3
  Start-Process $EXE -ArgumentList '--remote-debugging-port=9222'; Start-Sleep 15
}
function Instalar($arq, $nome) {
  # -Wait esperaria também o app que o instalador abre (fica aberto): espera só o instalador
  $t = Measure-Command { $p = Start-Process $arq -PassThru; $null = $p.Handle; $p.WaitForExit() }
  Ok "$nome`: instalador terminou" ($p.ExitCode -eq 0) ("código $($p.ExitCode), {0:N0} s" -f $t.TotalSeconds)
  Start-Sleep 20
}
$os = Get-CimInstance Win32_OperatingSystem
Write-Host "Sistema: $($os.Caption) build $($os.BuildNumber) $env:PROCESSOR_ARCHITECTURE"

# ---------- impressoras de teste (porta = arquivo) ----------
Set-Service Spooler -StartupType Automatic; Start-Service Spooler
New-Item -ItemType Directory -Force C:\cc | Out-Null
$imps = @()
foreach ($i in @(@{ n = 'CC Termica'; d = 'Generic / Text Only'; p = 'C:\cc\termica.prn' }, @{ n = 'CC PDF'; d = 'Microsoft Print To PDF'; p = 'C:\cc\pdf.prn' })) {
  try { Add-PrinterDriver -Name $i.d -ErrorAction SilentlyContinue; Add-PrinterPort -Name $i.p -ErrorAction Stop; Add-Printer -Name $i.n -DriverName $i.d -PortName $i.p -ErrorAction Stop; $imps += $i }
  catch { Write-Host "impressora $($i.n) não criada: $_" }
}
Ok 'impressoras de teste criadas' ($imps.Count -gt 0) (($imps | ForEach-Object { $_.n }) -join ', ')
if ($imps.Count) { (Get-CimInstance Win32_Printer -Filter "Name='$($imps[-1].n)'") | Invoke-CimMethod -MethodName SetDefaultPrinter | Out-Null }

# uma POS-80 "desligada" (Usar impressora offline) e a impressora de cupom da rede
try { Add-PrinterPort -Name 'C:\cc\fora.prn' -ErrorAction Stop; Add-Printer -Name 'POS-80 Desligada' -DriverName 'Generic / Text Only' -PortName 'C:\cc\fora.prn' -ErrorAction Stop
  $rk = 'HKLM:\SYSTEM\CurrentControlSet\Control\Print\Printers\POS-80 Desligada'; Set-ItemProperty $rk -Name Attributes -Value ((Get-ItemProperty $rk).Attributes -bor 0x400); Restart-Service Spooler -Force; Start-Sleep 4 } catch { Write-Host "impressora desligada não criada: $_" }
$env:CC_REDE_TESTE = '1'; $env:CC_PORTA_REDE = '9190'
$falsa = Start-Process node -ArgumentList 'testes/falsa.cjs', 'C:\cc\rede' -PassThru -NoNewWindow
function Rede($c) { $c = "$c $(Get-Random)"; Set-Content C:\cc\rede\cmd.txt $c -NoNewline; for ($k = 0; $k -lt 50 -and "$(Get-Content C:\cc\rede\feito.txt -ErrorAction SilentlyContinue)" -ne $c; $k++) { Start-Sleep -Milliseconds 100 } }
function Papeis { if (Test-Path C:\cc\rede\papeis.json) { @(Get-Content C:\cc\rede\papeis.json | ConvertFrom-Json) } else { @() } }
try { Set-PrintConfiguration -PrinterName 'CC PDF' -PaperSize A5 -ErrorAction Stop } catch { Write-Host "papel A5: $_" }
# 17/12/2026: procurar e parear a impressora Bluetooth (parear.js, app 1.2.2). A máquina do GitHub não tem Bluetooth: aqui confere que o
# C# das funções do Windows compila e roda, e que sem Bluetooth a loja recebe um aviso (não trava nem quebra). Pareamento de verdade: aparelho real.
if ($Etapa -eq 'bluetooth') {
  $o = (node -e "require('./testes/parear.js').procurar().then(r=>console.log(JSON.stringify(r)))" 2>&1 | Out-String).Trim()
  Ok 'bluetooth: procurar compila e roda (sem Bluetooth = aviso)' ($o -match 'tem Bluetooth|"aparelhos"') $o
  $o = (node -e "require('./testes/parear.js').parear('04:7F:0E:25:4E:0F').then(r=>console.log(JSON.stringify(r)))" 2>&1 | Out-String).Trim()
  Ok 'bluetooth: parear compila e roda (sem Bluetooth = aviso)' ($o -match 'tem Bluetooth|"ok":true') $o
}
if ($Etapa -eq 'instalar') {
  # ---------- antivírus do Windows ----------
  foreach ($f in @('baixado\publico\CardapioClub-Setup.exe', 'baixado\candidato\CardapioClub-Setup.exe')) {
    $mp = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe"
    if (Test-Path $mp) { $o = & $mp -Scan -ScanType 3 -File (Resolve-Path $f) -DisableRemediation 2>&1 | Out-String
      $txt = ($o.Trim() -replace '\s+', ' '); if ($txt.Length -gt 160) { $txt = $txt.Substring(0, 160) }
      Ok "Defender não acusa vírus ($f)" ($o -match 'found no threats' -or $o -notmatch 'threat') $txt }
    else { Ok "Defender presente" $false 'MpCmdRun não existe neste Windows' }
  }

  # ---------- 1) instala a versão PÚBLICA (a que as lojas baixam hoje) e depois a CANDIDATA por cima ----------
  Instalar 'baixado\publico\CardapioClub-Setup.exe' 'versão no ar'
  Ok 'versão no ar: app abriu sozinho depois de instalar' ((Principais).Count -ge 1)
  Ok 'versão no ar: versão no Painel de Controle' ((Get-ItemProperty $CHAVE -ErrorAction SilentlyContinue).DisplayVersion) ((Get-ItemProperty $CHAVE -ErrorAction SilentlyContinue).DisplayVersion)
  FotoTela '01-depois-de-instalar-versao-no-ar'
  Instalar 'baixado\candidato\CardapioClub-Setup.exe' 'candidata por cima (app aberto)'
  Ok 'por cima: versão nova no Painel de Controle' ((Get-ItemProperty $CHAVE).DisplayVersion -eq $env:VERSAO_CANDIDATA) ((Get-ItemProperty $CHAVE).DisplayVersion)
  Ok 'por cima: só 1 app aberto' ((Principais).Count -eq 1) "$((Principais).Count) abertos"

  # ---------- arquivos, atalhos e registro ----------
  Ok 'programa instalado na pasta do usuário' (Test-Path $EXE) $EXE
  Ok 'atalho no menu Iniciar' (@(Get-ChildItem $MENU -Filter 'Card*pio Club.lnk').Count -eq 1)
  Ok 'ícone na Área de Trabalho' (@(Get-ChildItem $MESA -Filter 'Card*pio Club.lnk').Count -eq 1)
  $run = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).CardapioClub
  Ok 'abre sozinho quando o computador liga' ($run -match 'CardapioClub\.exe' -and $run -match '--escondido') $run
  Ok 'link "Abrir no app" registrado' (Test-Path 'HKCU:\Software\Classes\cardapioclub\shell\open\command')
  Ok 'sem administrador (instalou na pasta do usuário)' ($EXE -like "$env:LOCALAPPDATA*")

  # ---------- abre e confere o site dentro do app ----------
  AbrirComDepuracao
  $e = Cdp estado
  Ok 'abre o cardapioclub.com' ($e.url -match '^https://cardapioclub\.com/') "$($e.url) | $($e.titulo)"
  Ok 'ponte de impressão do app presente' ($e.ponte -eq 'object') $e.ponte
  Ok 'versão do app' ($e.info.versao -eq $env:VERSAO_CANDIDATA) $e.info.versao
  Ok 'app lista as impressoras do Windows' (@($e.impressoras).Count -ge $imps.Count) ((@($e.impressoras) | ForEach-Object { $_.nome + $(if ($_.padrao) { ' (padrão)' }) }) -join ', ')
  Cdp foto "$FOTOS\02-app-abriu.png" | Out-Null; FotoTela '02-tela-app-abriu'

  # ---------- impressão direta (sem janela) ----------
  foreach ($i in $imps) {
    $antes = if (Test-Path $i.p) { (Get-Item $i.p).Length } else { 0 }
    $r = Cdp imprimir $i.n; Start-Sleep 6
    $depois = if (Test-Path $i.p) { (Get-Item $i.p).Length } else { 0 }
    Ok "imprime direto na '$($i.n)'" ($r.ok -eq $true -and $depois -gt $antes) "ok=$($r.ok) erro=$($r.erro) arquivo=$depois bytes, $($r.segundos) s"
  }
  # nota no papel da bobina, não em folha A4 (12/12/2026)
  if (Test-Path 'C:\cc\pdf.prn') {
    $bin = [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes('C:\cc\pdf.prn')); Copy-Item 'C:\cc\pdf.prn' "$FOTOS\nota.pdf"
    $mb = [regex]::Matches($bin, 'MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)') | Select-Object -Last 1
    $lg = if ($mb) { [double]::Parse($mb.Groups[1].Value, [cultureinfo]::InvariantCulture) } else { 0 }
    Ok 'nota no papel configurado na impressora (A5), não A4 nem Carta' ($lg -ge 410 -and $lg -le 430) "$mb"
  }
  $r = Cdp imprimir ''; Start-Sleep 4
  Ok 'imprime na impressora padrão (sem escolher)' ($r.ok -eq $true) "ok=$($r.ok) erro=$($r.erro)"
  $r = Cdp imprimir 'Impressora Que Nao Existe'
  Ok 'impressora que sumiu: dá erro e não trava' ($null -ne $r.ok -and $r.segundos -lt 40) "ok=$($r.ok) erro=$($r.erro) $($r.segundos) s"
  $e = Cdp estado; Ok 'app continua respondendo depois dos testes de impressão' ($e.ponte -eq 'object')

  # ---------- IMPRESSORA AUTOMÁTICA (1.1.0): achar, saber o estado e imprimir na rede ----------
  $t = Measure-Command { $script:a = Js 'CardapioApp.procurar(true)' }
  Write-Host ($a | ConvertTo-Json -Depth 5)
  $l = @($a.impressoras); $de = { param($n) $l | Where-Object { $_.nome -eq $n } }
  Ok 'procura as impressoras sem travar' ($l.Count -ge 2 -and $t.TotalSeconds -lt 40) ("{0} em {1:N1} s: {2}" -f $l.Count, $t.TotalSeconds, (($l | ForEach-Object { "$($_.nome)[$($_.estado)]" }) -join ', '))
  Ok 'reconhece a impressora de cupom do Windows' ((& $de 'CC Termica').cupom -eq $true -and (& $de 'CC Termica').estado -eq 'ok') ((& $de 'CC Termica') | ConvertTo-Json -Compress)
  Ok 'não confunde PDF com impressora de cupom' (-not (& $de 'CC PDF').cupom)
  Ok 'sabe que a POS-80 está desligada' ((& $de 'POS-80 Desligada').estado -eq 'desligada' -and (& $de 'POS-80 Desligada').largura -eq 80) ((& $de 'POS-80 Desligada') | ConvertTo-Json -Compress)
  $rede = @($l | Where-Object { $_.nome -like 'rede:127.0.0.50*' })[0]
  Ok 'acha a impressora de cupom na rede' ([bool]$rede) ($rede | ConvertTo-Json -Compress)
  $nr = "$($rede.nome)"; $cup = "'<!doctype html><html><head><style>@page{size:80mm auto;margin:3mm}body{font:15px monospace}</style></head><body><h2>Pedido N</h2><p>1x X-Burguer</p><p>Total R$ 25,90</p></body></html>'"
  $r = Js "CardapioApp.imprimir($cup,{impressora:'$nr'})"; Start-Sleep 2; $p = Papeis
  Ok 'imprime na impressora da rede' ($r.ok -eq $true -and $p.Count -eq 1 -and ($p[0].tinta -gt 500 -or "$($p[0].texto)" -match 'X-Burguer'))   # imagem ou cupom em texto (1.2.5+) "ok=$($r.ok) erro=$($r.erro) papel=$($p | ConvertTo-Json -Compress)"
  $r = Js "Promise.all([...Array(12)].map((_,i)=>CardapioApp.imprimir($cup.replace('Pedido N','Pedido '+i),{impressora:'$nr'}))).then(l=>l.filter(x=>x.ok).length)"; Start-Sleep 3
  Ok '12 pedidos de uma vez na rede: saem os 12, 1 vez cada' ($r -eq 12 -and (Papeis).Count -eq 13) "ok=$r papéis=$((Papeis).Count)"
  Rede 'off'; $r = Js "CardapioApp.imprimir($cup,{impressora:'$nr'})"; $e = Js "CardapioApp.estado(['$nr'])"
  Ok 'rede desligada: avisa e não perde' ($r.ok -eq $false -and $r.motivo -eq 'desligada' -and @($e)[0].estado -eq 'desligada') "motivo=$($r.motivo) estado=$(@($e)[0].estado)"
  Rede 'on'; Rede 'papel'; $r = Js "CardapioApp.imprimir($cup,{impressora:'$nr'})"
  Ok 'rede sem papel: avisa e não manda' ($r.ok -eq $false -and $r.motivo -eq 'papel' -and (Papeis).Count -eq 13) "motivo=$($r.motivo)"
  Rede 'ok'; $r = Js "CardapioApp.imprimir($cup,{impressora:'$nr'})"; Start-Sleep 2
  Ok 'voltou: imprime' ($r.ok -eq $true -and (Papeis).Count -eq 14) "ok=$($r.ok) papéis=$((Papeis).Count)"
  $t = Measure-Command { $script:r = Js "(async()=>{const l=[];for(let i=0;i<8;i++)l.push(CardapioApp.imprimir($cup,{impressora:'CC Termica'}));return (await Promise.all(l)).filter(x=>x.ok).length})()" }
  Ok '8 pedidos seguidos na impressora do Windows' ($r -eq 8) ("ok=$r em {0:N0} s" -f $t.TotalSeconds)
  $loja = '11111111-1111-1111-1111-111111111111'; $cod = '22222222-2222-2222-2222-222222222222'
  Js "CardapioApp.estacoes('$loja',{codigos:['$cod'],auto:true})" | Out-Null; Start-Sleep 8; $j = @(Cdp janelas)
  Ok 'PDV: abre a impressora numa janela escondida' (@($j | Where-Object { $_ -match "impressora.*c=$cod" }).Count -eq 1) ($j -join ' ; ')
  Js "CardapioApp.estacoes('$loja',{codigos:[],auto:false})" | Out-Null; Start-Sleep 3; $j = @(Cdp janelas)
  Ok 'PDV: desligou, a janela escondida fecha' (@($j | Where-Object { $_ -match 'app=1' }).Count -eq 0) ($j -join ' ; ')
  Copy-Item C:\cc\rede\papel-1.pbm $FOTOS -ErrorAction SilentlyContinue

  # ---------- tela da impressora do site, dentro do app ----------
  Cdp ir 'https://cardapioclub.com/impressora.html' | Out-Null
  $t = Cdp tela-impressora
  Ok 'impressora.html no app: mostra a escolha de impressora' ($t.app -eq $true) ("app=$($t.app) nav=$($t.nav) opções=" + (@($t.opcoes) -join ' / '))
  Cdp foto "$FOTOS\03-impressora-no-app.png" | Out-Null

  # ---------- fechar = continua na bandeja; 2ª vez = não abre outro ----------
  Ok 'janela aparece na tela' (JanelaVisivel)
  FecharNoX
  Ok 'fechar no X: janela some' (-not (JanelaVisivel))
  Ok 'fechar no X: continua aberto (bandeja)' ((Principais).Count -eq 1)
  $e = Cdp estado; Ok 'fechar no X: página segue rodando (recebe pedidos)' ($e.ponte -eq 'object') $e.url
  Cdp fechar | Out-Null; Start-Sleep 5
  $e = Cdp estado; Ok 'página pediu para fechar: app recria a janela e segue rodando' ($e.ponte -eq 'object') "$($e.url) $($e.erro)"
  Ok 'página pediu para fechar: sem janela de erro' (-not (Get-Process | Where-Object { $_.MainWindowTitle -match 'Error|Erro' -and $_.ProcessName -eq 'CardapioClub' }))
  Start-Process $EXE; Start-Sleep 8
  Ok 'abrir de novo: não abre 2 apps' ((Principais).Count -eq 1) "$((Principais).Count) abertos"
  Start-Process 'cardapioclub://abrir?u=https%3A%2F%2Fcardapioclub.com%2Fadmin.html'; Start-Sleep 6
  $w = Cdp esperar 'admin|login' 20
  Ok 'link "Abrir no app" do site abre a página no app' ("$w" -match 'cardapioclub\.com/(admin|login)') "$w"
  FotoTela '04-depois-do-link'

  # ---------- desinstalar ----------
  $u = Start-Process "$INST\Desinstalar.exe" -ArgumentList '/S' -PassThru; $u.WaitForExit(); for ($k = 0; $k -lt 30 -and (Test-Path $EXE); $k++) { Start-Sleep 2 }
  Ok 'desinstalar: apagou o programa' (-not (Test-Path $INST))
  Ok 'desinstalar: fechou o app' ((Principais).Count -eq 0)
  Ok 'desinstalar: tirou os atalhos' (@(Get-ChildItem $MENU, $MESA -Filter 'Card*pio Club.lnk').Count -eq 0)
  Ok 'desinstalar: não abre mais ao ligar' (-not (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).CardapioClub)
  Ok 'desinstalar: saiu do Painel de Controle' (-not (Test-Path $CHAVE))
  Ok 'desinstalar: tirou o link "Abrir no app"' (-not (Test-Path 'HKCU:\Software\Classes\cardapioclub'))

  # ---------- reinstalar depois de desinstalar ----------
  Instalar 'baixado\candidato\CardapioClub-Setup.exe' 'reinstalar'
  Ok 'reinstalar: abriu' ((Principais).Count -eq 1)
}

if ($Etapa -in 'subir', 'noar') {
  # a versão que as lojas têm hoje (1.0.2) acha a nova, baixa e troca sozinha (janela fechada, ninguém mexendo).
  # subir = a nova vem de um servidor local (antes de publicar); noar = da publicação de verdade.
  $alvo = $env:VERSAO_CANDIDATA
  Instalar 'baixado\publico\CardapioClub-Setup.exe' 'versão das lojas (1.0.2)'
  if ($Etapa -eq 'subir') {
    Get-Process CardapioClub -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3
    Start-Process node -ArgumentList 'testes/servidor.cjs', "$PWD\baixado\candidato" -NoNewWindow | Out-Null
    Set-Content "$INST\resources\app-update.yml" "provider: generic`nurl: http://127.0.0.1:8099`nupdaterCacheDirName: cardapio-club-updater`n" -NoNewline
  }
  AbrirComDepuracao
  Ok 'abriu a 1.0.2' ((Cdp estado).info.versao -eq '1.0.2')
  Js "localStorage.setItem('cc_teste_ajuste','guardado'),1" | Out-Null
  $pend = "$env:LOCALAPPDATA\cardapio-club-updater\pending"; $baixou = $false
  for ($k = 0; $k -lt 40 -and -not $baixou; $k++) { Start-Sleep 15; $baixou = (Cdp estado).info.atualizacao -eq $true }
  Ok 'achou e baixou a versão nova sozinho' $baixou ((Get-ChildItem $pend -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) $($_.Length)" }) -join ', ')
  FecharNoX
  $v = ''; for ($k = 0; $k -lt 60 -and $v -ne $alvo; $k++) { Start-Sleep 20; $v = (Get-ItemProperty $CHAVE -ErrorAction SilentlyContinue).DisplayVersion }
  Ok "trocou sozinho para a $alvo (ninguém mexendo há 10 min)" ($v -eq $alvo) "versão instalada: $v"
  $log = Get-ChildItem "$env:APPDATA" -Directory -Filter 'Card*pio Club' | ForEach-Object { Join-Path $_.FullName 'atualizacao.log' } | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($log) { Write-Host "---- atualizacao.log ----"; Get-Content $log | Select-Object -Last 40 | Write-Host; Copy-Item $log "$FOTOS\atualizacao.log" }
  Start-Sleep 25
  Ok 'depois de atualizar: app aberto de novo, 1 só' ((Principais).Count -eq 1) "$((Principais).Count) abertos"
  AbrirComDepuracao
  $e = Cdp estado; Ok "app atualizado é a $alvo" ($e.info.versao -eq $alvo) $e.info.versao
  Ok 'atualizar não apaga o que estava guardado (login e ajustes)' ((Js "localStorage.getItem('cc_teste_ajuste')") -eq 'guardado')
  Ok 'atualizado: acha impressoras' (@((Js 'CardapioApp.procurar(true)').impressoras).Count -ge 2)
  $r = Cdp imprimir 'CC PDF'; Ok 'atualizado: imprime' ($r.ok -eq $true) "ok=$($r.ok) erro=$($r.erro)"
  FotoTela '05-depois-de-atualizar'
}

if ($Etapa -eq 'aberto') {
  # 14/12/2026: a loja que nunca fecha o painel. A versão nova (9.9.9, de mentira) entra sozinha, sem ninguém clicar em nada.
  function Versao { (Get-ItemProperty $CHAVE -ErrorAction SilentlyContinue).DisplayVersion }
  function Registro { Get-ChildItem "$env:APPDATA" -Directory -Filter 'Card*pio Club' | ForEach-Object { Join-Path $_.FullName 'atualizacao.log' } | Where-Object { Test-Path $_ } | Select-Object -First 1 }
  function Apontar { Get-Process CardapioClub -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3
    Set-Content "$INST\resources\app-update.yml" "provider: generic`nurl: http://127.0.0.1:8099`nupdaterCacheDirName: cardapio-club-updater`n" -NoNewline }
  function Baixou { $b = $false; for ($k = 0; $k -lt 24 -and -not $b; $k++) { Start-Sleep 10; $b = (Cdp estado).info.atualizacao -eq $true }; $b }
  Start-Process node -ArgumentList 'testes/servidor.cjs', "$PWD\baixado\futura" -NoNewWindow | Out-Null
  Instalar 'baixado\candidato\CardapioClub-Setup.exe' 'versão a testar'; Apontar; AbrirComDepuracao

  # 1) desliga o computador toda noite: troca ao abrir no dia seguinte, antes de começar o trabalho
  Ok 'ao abrir: baixou sozinho' (Baixou); Start-Sleep 70
  Ok 'ao abrir: com o painel aberto e sem a página liberar, espera' ((Versao) -eq $env:VERSAO_CANDIDATA) (Versao)
  Get-Process CardapioClub | Stop-Process -Force; Start-Sleep 4; Start-Process $EXE
  for ($k = 0; $k -lt 30 -and (Versao) -ne '9.9.9'; $k++) { Start-Sleep 4 }
  Ok 'ao abrir: trocou sozinho logo no começo' ((Versao) -eq '9.9.9') "$(Versao) em $($k * 4) s"; Start-Sleep 25
  Ok 'ao abrir: programa aberto de novo, 1 só' ((Principais).Count -eq 1) "$((Principais).Count) abertos"; Ok 'ao abrir: com a janela na tela' (JanelaVisivel); FotoTela '06-trocou-ao-abrir'

  # 2) painel aberto o dia inteiro: a página diz que é hora calma
  $u = Start-Process "$INST\Desinstalar.exe" -ArgumentList '/S' -PassThru; $u.WaitForExit(); for ($k = 0; $k -lt 30 -and (Test-Path $EXE); $k++) { Start-Sleep 2 }
  $l = Registro; if ($l) { Copy-Item $l "$FOTOS\atualizacao-1.log"; Remove-Item (Split-Path $l) -Recurse -Force -ErrorAction SilentlyContinue }
  Instalar 'baixado\candidato\CardapioClub-Setup.exe' 'de novo a versão a testar'; Apontar; AbrirComDepuracao
  Js "window.SiteNovo={livre:()=>false,guardar(){localStorage.setItem('cc_teste_guardou','sim')}},1" | Out-Null
  Ok 'painel aberto: baixou sozinho' (Baixou); Start-Sleep 720
  Ok 'painel aberto e ocupado: não troca' ((Versao) -eq $env:VERSAO_CANDIDATA) (Versao)
  Js "window.SiteNovo.livre=()=>true,1" | Out-Null
  for ($k = 0; $k -lt 45 -and (Versao) -ne '9.9.9'; $k++) { Start-Sleep 4 }
  Ok 'painel aberto na hora calma: trocou sozinho' ((Versao) -eq '9.9.9') "$(Versao) em $($k * 4) s"; Start-Sleep 25
  Ok 'painel aberto: reabriu sozinho, 1 só' ((Principais).Count -eq 1) "$((Principais).Count) abertos"; Ok 'painel aberto: com a janela na tela' (JanelaVisivel)
  AbrirComDepuracao; Ok 'painel aberto: guardou os pedidos já vistos antes de trocar' ((Js "localStorage.getItem('cc_teste_guardou')") -eq 'sim'); FotoTela '07-trocou-aberto'
  $l = Registro; if ($l) { Write-Host '---- atualizacao.log ----'; Get-Content $l | Select-Object -Last 40 | Write-Host; Copy-Item $l "$FOTOS\atualizacao-2.log" }
}

if ($Etapa -eq 'limite') {
  # 21/12/2026 (dono, 20/12: o computador ficou sem memória, o painel travou e os pedidos pararam de sair; "isso não pode ocorrer, mesmo com o
  # computador no limite"). A memória fica quase toda ocupada, o painel trava e cai, e a impressão tem que continuar.
  function Registro { Get-ChildItem "$env:APPDATA" -Directory -Filter 'Card*pio Club' | ForEach-Object { Join-Path $_.FullName 'atualizacao.log' } | Where-Object { Test-Path $_ } | Select-Object -First 1 }
  function Volta($seg) { $t0 = Get-Date; do { Start-Sleep 5; $e = Cdp estado } while ($e.ponte -ne 'object' -and ((Get-Date) - $t0).TotalSeconds -lt $seg); [pscustomobject]@{ ok = ($e.ponte -eq 'object'); s = [int]((Get-Date) - $t0).TotalSeconds } }
  Instalar 'baixado\candidato\CardapioClub-Setup.exe' 'versão a testar'; AbrirComDepuracao
  $l = @((Js "CardapioApp.procurar(true)").impressoras); $nr = "$(@($l | Where-Object { $_.nome -like 'rede:127.0.0.50*' })[0].nome)"
  Ok 'limite: acha a impressora da rede' ([bool]$nr) $nr
  $cup = "'<!doctype html><html><head><style>@page{size:80mm auto;margin:3mm}body{font:15px monospace}</style></head><body><h2>Pedido N</h2><p>1x Pizza</p></body></html>'"
  $imprime = { param($n, $pre) $a = (Papeis).Count; $r = Js "(async()=>{let n=0;for(let i=0;i<$n;i++){const x=await CardapioApp.imprimir($cup.replace('Pedido N','Pedido $pre'+i),{impressora:'$nr'});if(x&&x.ok)n++}return n})()"; Start-Sleep 3; [pscustomobject]@{ ok = $r; papeis = (Papeis).Count - $a } }
  $hog = Start-Process node -ArgumentList 'testes/comer.cjs', '500' -PassThru -NoNewWindow
  for ($k = 0; $k -lt 120 -and -not (Test-Path C:\cc\comeu.txt); $k++) { Start-Sleep 2 }
  $livre = [math]::Floor((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)
  Ok 'limite: memória do computador quase toda ocupada' ($livre -lt 1500) "livre $livre MB · $(Get-Content C:\cc\comeu.txt -ErrorAction SilentlyContinue)"
  $r = & $imprime 20 'L'; Ok 'limite: 20 pedidos seguidos saem, 1 vez cada' ($r.ok -eq 20 -and $r.papeis -eq 20) "ok=$($r.ok) papéis=$($r.papeis)"
  # painel travado (laço sem fim), com a janela escondida na bandeja como na loja: ninguém mexe nela
  FecharNoX; Js "setTimeout(()=>{for(;;){}},300),1" | Out-Null; Start-Sleep 2
  $v = Volta 180; Ok 'limite: painel travado e escondido volta sozinho' $v.ok "$($v.s) s"
  $r = & $imprime 5 'T'; Ok 'limite: depois de travar, imprime de novo' ($r.ok -eq 5 -and $r.papeis -eq 5) "ok=$($r.ok) papéis=$($r.papeis)"
  # painel derrubado (o Windows tira a página quando falta memória)
  Cdp cair | Out-Null; $v = Volta 90; Ok 'limite: painel derrubado volta sozinho' $v.ok "$($v.s) s"
  $r = & $imprime 5 'C'; Ok 'limite: depois de cair, imprime de novo' ($r.ok -eq 5 -and $r.papeis -eq 5) "ok=$($r.ok) papéis=$($r.papeis)"
  # as duas coisas juntas, 3 vezes seguidas
  $tudo = $true; foreach ($i in 1..3) { Js "setTimeout(()=>{for(;;){}},300),1" | Out-Null; $v = Volta 180; $r = & $imprime 3 "R$i"; if (-not $v.ok -or $r.papeis -ne 3) { $tudo = $false } }
  Ok 'limite: travou 3 vezes seguidas e voltou todas, imprimindo' $tudo
  Ok 'limite: programa aberto, 1 só' ((Principais).Count -eq 1) "$((Principais).Count) abertos"
  Stop-Process -Id $hog.Id -Force -ErrorAction SilentlyContinue
  $g = Registro; if ($g) { $t = Get-Content $g -Raw; Ok 'limite: o registro conta o que houve' ($t -match 'painel ficou 45 s sem responder|painel seguiu travado' -and $t -match 'o painel caiu') ''; Copy-Item $g "$FOTOS\atualizacao-limite.log"; Write-Host '---- atualizacao.log ----'; Get-Content $g | Select-Object -Last 30 | Write-Host }
  FotoTela '08-limite'
}

# ---------- resumo ----------
$falhas = @($RES | Where-Object { -not $_.ok })
$md = "### $($os.Caption) (build $($os.BuildNumber)) — etapa $Etapa`n`n| | Teste | Detalhe |`n|---|---|---|`n" + (($RES | ForEach-Object { "| $(if ($_.ok) { '✅' } else { '❌' }) | $($_.teste) | $(($_.detalhe -replace '\|', '/')) |" }) -join "`n")
$md | Out-File -Append -Encoding utf8 $env:GITHUB_STEP_SUMMARY
$RES | ConvertTo-Json | Out-File -Encoding utf8 "$FOTOS\resultado-$Etapa.json"
Write-Host "`n$($RES.Count - $falhas.Count)/$($RES.Count) ok"
if ($falhas.Count) { exit 1 }
