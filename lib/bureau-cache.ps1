param([Parameter(Mandatory)][string]$Demande, [int]$Garder = 20)
# Robots invisibles (demande d'Ewan, 12/11/2026) : lance un programme sur un bureau Windows separe, jamais affiche.
# Aucune fenetre, aucune animation, aucun bouton dans la barre des taches ; le programme se pilote quand meme par CDP.
# $Demande = JSON { exe, args } en base64 (UTF-8), pour ne jamais casser un chemin qui contient des espaces.
# Mesure le 12/11 : si ce bureau se ferme pendant le demarrage, Opera meurt (« crash server failed to launch »).
# On le garde donc ouvert $Garder secondes ; ensuite ce sont les processus lances qui le maintiennent.
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class BureauCache {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
    public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2;
    public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateDesktop(string nom, IntPtr d, IntPtr m, int f, uint acces, IntPtr sa);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcess(string app, string cmd, IntPtr pa, IntPtr ta, bool herite, uint f, IntPtr env, string dir, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static int Lancer(string bureau, string ligne) {
    IntPtr d = CreateDesktop(bureau, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (d == IntPtr.Zero) throw new Exception("CreateDesktop : erreur " + Marshal.GetLastWin32Error());
    var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(si); si.lpDesktop = bureau;
    PROCESS_INFORMATION pi;
    if (!CreateProcess(null, ligne, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi))
      throw new Exception("CreateProcess : erreur " + Marshal.GetLastWin32Error());
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return pi.dwProcessId;
  }
}
"@
$d = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Demande)) | ConvertFrom-Json
function Citer([string]$a) { if ($a -match '[\s"]' -or $a -eq '') { '"' + ($a -replace '"', '\"') + '"' } else { $a } }
$ligne = (@($d.exe) + @($d.args) | ForEach-Object { Citer $_ }) -join ' '
[BureauCache]::Lancer("PontIA-robots", $ligne)
Start-Sleep -Seconds $Garder
