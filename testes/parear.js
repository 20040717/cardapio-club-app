'use strict';
/* PROCURAR E PAREAR A IMPRESSORA BLUETOOTH DENTRO DO SISTEMA (17/12/2026, app 1.2.2)
   Dono: "não quero que o restaurante precise ir em outros lugares fazer o que pode ser feito dentro do sistema".
   procurar() → aparelhos Bluetooth por perto (impressoras primeiro); parear(mac) → pareia, guarda e libera a porta serial.
   - Linux: bluetoothctl (vem com o BlueZ; não pede senha ao usuário da sessão).
   - Windows: funções do próprio Windows (bthprops.cpl) num C# pequeno rodado pelo PowerShell: procura, pareia com a senha
     de fábrica (0000, depois 1234; sem senha = "Just Works") e liga o serviço de porta serial (a impressora vira uma porta COM).
     Se nenhuma senha servir, o Windows mostra a janela dele pedindo a senha (último recurso). */
const { execFile, spawn } = require('child_process');

const MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
const IMPRESSORA = /print|pos|mpt|thermal|t[eé]rmic|receipt|cupom|ticket|rpp|zj-?\d|xp-?\d|gprinter|bixolon|epson|bematech|elgin|knup|leopardo|tanca|daruma|sunmi|goojprt|pt-?\d|mtp|58|80/i;
const rodar = (cmd, args, ms) => new Promise(res => execFile(cmd, args, { timeout: ms || 20000, maxBuffer: 1e6, windowsHide: true }, (e, o) => res(String(o || ''))));
const ordenar = l => l.sort((a, b) => (b.impressora - a.impressora) || (b.pareada - a.pareada) || a.nome.localeCompare(b.nome));

/* ---------------- Linux ---------------- */
async function procurarLinux() {
  await rodar('bluetoothctl', ['power', 'on'], 6000);
  await rodar('bluetoothctl', ['--timeout', '9', 'scan', 'on'], 15000);
  const l = [];
  for (const linha of (await rodar('bluetoothctl', ['devices'], 6000)).split('\n')) {
    const m = /^Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2}) (.+)$/i.exec(linha.trim()); if (!m) continue;
    const info = await rodar('bluetoothctl', ['info', m[1]], 6000);
    const campo = n => ((new RegExp('^\\s*' + n + ': (.*)$', 'mi').exec(info) || [])[1] || '').trim();
    const nome = campo('Name') || campo('Alias') || '';
    if (!nome || nome.replace(/[-:]/g, '').toUpperCase() === m[1].replace(/:/g, '')) continue;      /* sem nome: não é o que a loja procura */
    const icone = campo('Icon'), classe = parseInt(campo('Class'), 16) || 0;
    l.push({ mac: m[1].toUpperCase(), nome, pareada: campo('Paired') === 'yes',
      impressora: icone === 'printer' || ((classe >> 8) & 0x1f) === 6 || /Serial Port/.test(info) || IMPRESSORA.test(nome) });
  }
  return ordenar(l);
}
function parearLinux(mac) {
  return new Promise(res => {
    const p = spawn('bluetoothctl', [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let txt = '', fim = false, pins = ['0000', '1234'];
    const acabar = r => { if (fim) return; fim = true; clearTimeout(t); try { p.stdin.write('scan off\nquit\n'); } catch (e) { /* */ } setTimeout(() => { try { p.kill(); } catch (e) { /* */ } }, 800); res(r); };
    const t = setTimeout(() => acabar({ ok: false, erro: 'A impressora não respondeu. Ligue e deixe perto do computador.' }), 45000);
    const w = s => { try { p.stdin.write(s + '\n'); } catch (e) { /* */ } };
    p.stdout.on('data', d => {
      txt += String(d);
      if (/Enter PIN code:/i.test(txt)) { txt = txt.replace(/Enter PIN code:/ig, ''); w(pins.shift() || '0000'); }
      if (/Request confirmation|Confirm passkey/i.test(txt)) { txt = txt.replace(/Request confirmation|Confirm passkey/ig, ''); w('yes'); }
      if (/Pairing successful|AlreadyExists/i.test(txt)) { txt = ''; w('trust ' + mac); setTimeout(() => acabar({ ok: true }), 1500); }
      else if (/Failed to pair/i.test(txt) && /AuthenticationFailed|AuthenticationRejected/i.test(txt) && pins.length) { txt = ''; w('pair ' + mac); }   /* não era 0000: tenta 1234 */
      else if (/Failed to pair/i.test(txt)) acabar({ ok: false, erro: /AuthenticationFailed|AuthenticationRejected/i.test(txt) ? 'A senha da impressora não é 0000 nem 1234.' : 'Não pareou. Ligue a impressora e tente de novo.' });
    });
    p.on('error', () => acabar({ ok: false, erro: 'Este computador não tem Bluetooth.' }));
    w('power on'); w('agent KeyboardOnly'); w('default-agent'); w('scan on');
    setTimeout(() => w('pair ' + mac), 3000);                                       /* um pouco de busca antes: o BlueZ precisa ter visto o aparelho */
  });
}

/* ---------------- Windows ---------------- */
const CS = `
using System; using System.Runtime.InteropServices; using System.Text;
public static class CCBt {
  [StructLayout(LayoutKind.Sequential)] public struct ST { public ushort a, b, c, d, e, f, g, h; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DI {
    public uint dwSize; public ulong Address; public uint Cod; public bool Connected; public bool Remembered; public bool Authenticated;
    public ST LastSeen; public ST LastUsed; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 248)] public string Name; }
  [StructLayout(LayoutKind.Sequential)] public struct SP {
    public uint dwSize; public bool Auth; public bool Remembered; public bool Unknown; public bool Connected; public bool Inquiry; public byte Timeout; public IntPtr Radio; }
  [StructLayout(LayoutKind.Sequential)] public struct RP { public uint dwSize; }
  [DllImport("bthprops.cpl", SetLastError = true)] static extern IntPtr BluetoothFindFirstRadio(ref RP p, out IntPtr radio);
  [DllImport("bthprops.cpl")] static extern bool BluetoothFindRadioClose(IntPtr h);
  [DllImport("bthprops.cpl", SetLastError = true)] static extern IntPtr BluetoothFindFirstDevice(ref SP p, ref DI i);
  [DllImport("bthprops.cpl", SetLastError = true)] static extern bool BluetoothFindNextDevice(IntPtr h, ref DI i);
  [DllImport("bthprops.cpl")] static extern bool BluetoothFindDeviceClose(IntPtr h);
  [DllImport("bthprops.cpl", SetLastError = true)] static extern uint BluetoothGetDeviceInfo(IntPtr radio, ref DI i);
  [DllImport("bthprops.cpl", SetLastError = true, CharSet = CharSet.Unicode)] static extern uint BluetoothAuthenticateDevice(IntPtr hwnd, IntPtr radio, ref DI i, string pass, uint len);
  [DllImport("bthprops.cpl", SetLastError = true)] static extern uint BluetoothAuthenticateDeviceEx(IntPtr hwnd, IntPtr radio, ref DI i, IntPtr oob, int req);
  [DllImport("bthprops.cpl", SetLastError = true)] static extern uint BluetoothSetServiceState(IntPtr radio, ref DI i, ref Guid svc, uint flags);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static IntPtr Radio() { RP p = new RP(); p.dwSize = (uint)Marshal.SizeOf(typeof(RP)); IntPtr r; IntPtr f = BluetoothFindFirstRadio(ref p, out r); if (f == IntPtr.Zero) return IntPtr.Zero; BluetoothFindRadioClose(f); return r; }
  static string Mac(ulong a) { var s = new StringBuilder(); for (int k = 5; k >= 0; k--) { s.Append(((a >> (k * 8)) & 0xff).ToString("X2")); if (k > 0) s.Append(':'); } return s.ToString(); }
  static string J(string s) { return (s ?? "").Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\""); }
  public static string Procurar() {
    IntPtr r = Radio(); if (r == IntPtr.Zero) return "SEM";
    SP p = new SP(); p.dwSize = (uint)Marshal.SizeOf(typeof(SP)); p.Auth = true; p.Remembered = true; p.Unknown = true; p.Connected = true; p.Inquiry = true; p.Timeout = 7; p.Radio = r;
    DI i = new DI(); i.dwSize = (uint)Marshal.SizeOf(typeof(DI));
    var o = new StringBuilder("["); IntPtr h = BluetoothFindFirstDevice(ref p, ref i);
    if (h != IntPtr.Zero) { do { if (o.Length > 1) o.Append(','); o.Append("{\\"mac\\":\\"" + Mac(i.Address) + "\\",\\"nome\\":\\"" + J(i.Name) + "\\",\\"cod\\":" + i.Cod + ",\\"pareada\\":" + (i.Authenticated ? "true" : "false") + "}"); i.dwSize = (uint)Marshal.SizeOf(typeof(DI)); } while (BluetoothFindNextDevice(h, ref i)); BluetoothFindDeviceClose(h); }
    CloseHandle(r); return o.Append("]").ToString();
  }
  public static string Parear(string mac) {
    IntPtr r = Radio(); if (r == IntPtr.Zero) return "SEM";
    DI i = new DI(); i.dwSize = (uint)Marshal.SizeOf(typeof(DI)); i.Address = Convert.ToUInt64(mac.Replace(":", ""), 16);
    BluetoothGetDeviceInfo(r, ref i);
    uint e = 0;
    if (!i.Authenticated) {
      e = BluetoothAuthenticateDevice(IntPtr.Zero, r, ref i, "0000", 4);
      if (e != 0 && e != 259) e = BluetoothAuthenticateDevice(IntPtr.Zero, r, ref i, "1234", 4);
      if (e != 0 && e != 259 && e != 1223) e = BluetoothAuthenticateDeviceEx(IntPtr.Zero, r, ref i, IntPtr.Zero, 0);   /* a janela do Windows pede a senha */
    }
    if (e == 259) e = 0;
    if (e == 0) { Guid spp = new Guid("00001101-0000-1000-8000-00805F9B34FB"); BluetoothSetServiceState(r, ref i, ref spp, 1); }
    CloseHandle(r); return e == 0 ? "OK" : "ERRO " + e;
  }
}`;
const ps = cmd => rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
  `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -TypeDefinition @'\n${CS}\n'@; ${cmd}`], 90000);
async function procurarWindows() {
  const o = (await ps('[CCBt]::Procurar()')).trim();
  if (o === 'SEM') return { erro: 'Este computador não tem Bluetooth ou ele está desligado.' };
  let l = []; try { l = JSON.parse(o.slice(o.indexOf('['))); } catch (e) { return { erro: 'Não deu para procurar agora. Tente de novo.' }; }
  return ordenar(l.filter(x => x.nome && MAC.test(x.mac)).map(x => ({ mac: x.mac, nome: x.nome, pareada: !!x.pareada,
    impressora: ((x.cod >> 8) & 0x1f) === 6 || IMPRESSORA.test(x.nome) })));
}
async function parearWindows(mac) {
  const o = (await ps(`[CCBt]::Parear('${mac}')`)).trim();
  if (/OK$/.test(o)) return { ok: true };
  if (/SEM$/.test(o)) return { ok: false, erro: 'Este computador não tem Bluetooth ou ele está desligado.' };
  if (/ 1223$/.test(o)) return { ok: false, erro: 'Cancelado.' };
  return { ok: false, erro: 'Não pareou. Ligue a impressora, deixe perto e tente de novo.' };
}

/* ---------------- juntar ---------------- */
let andando = null;                                                              /* uma busca/pareamento por vez (o Bluetooth não faz duas) */
const umPorVez = f => (andando = (andando || Promise.resolve()).catch(() => {}).then(f));
async function procurar() {
  return umPorVez(async () => {
    try {
      const l = process.platform === 'win32' ? await procurarWindows() : process.platform === 'linux' ? await procurarLinux() : { erro: 'Ainda não neste sistema.' };
      return Array.isArray(l) ? { aparelhos: l } : l;
    } catch (e) { return { erro: 'Não deu para procurar agora. Tente de novo.' }; }
  });
}
async function parear(mac) {
  mac = String(mac || '').toUpperCase();
  if (!MAC.test(mac)) return { ok: false, erro: 'Aparelho inválido.' };
  return umPorVez(async () => {
    try { return process.platform === 'win32' ? await parearWindows(mac) : process.platform === 'linux' ? await parearLinux(mac) : { ok: false, erro: 'Ainda não neste sistema.' }; }
    catch (e) { return { ok: false, erro: 'Não pareou. Tente de novo.' }; }
  });
}
module.exports = { procurar, parear, CS, IMPRESSORA };
