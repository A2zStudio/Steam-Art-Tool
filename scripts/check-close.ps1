param([string]$Executable)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public class CloseCheck {
[StructLayout(LayoutKind.Sequential)] public struct Rect{public int L,T,R,B;}
[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out Rect r);
[DllImport("user32.dll")]public static extern IntPtr SendMessageW(IntPtr h,uint m,UIntPtr w,IntPtr l);
[DllImport("user32.dll")]public static extern bool PostMessageW(IntPtr h,uint m,UIntPtr w,IntPtr l);
[DllImport("user32.dll")]public static extern bool IsIconic(IntPtr h);
}
'@
$scratch=Join-Path $PSScriptRoot ('../.toolchain/close-check-'+[guid]::NewGuid())
New-Item -ItemType Directory -Path $scratch | Out-Null
foreach($mode in @('caption','system')) {
 $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $scratch $mode
 $child=Start-Process -FilePath $Executable -PassThru -WindowStyle Hidden
 try {
  for($i=0;$i -lt 100;$i++){Start-Sleep -Milliseconds 100;$child.Refresh();if($child.MainWindowHandle -ne 0){break}}
  Start-Sleep -Seconds 1
  $child.Refresh();$handle=$child.MainWindowHandle
  if($mode -eq 'caption'){
   $rect=New-Object CloseCheck+Rect;[CloseCheck]::GetWindowRect($handle,[ref]$rect)|Out-Null;$point=0
   foreach($dy in @(12,18,24,30)){foreach($dx in @(15,25,35)){
    $lp=(($rect.T+$dy)-shl 16)-bor (($rect.R-$dx)-band 65535)
    if([CloseCheck]::SendMessageW($handle,0x84,[UIntPtr]::Zero,[IntPtr]$lp).ToInt64() -eq 20){$point=$lp;break}
   };if($point -ne 0){break}}
   if($point -eq 0){throw 'Caption button not located'}
   [CloseCheck]::PostMessageW($handle,0x112,[UIntPtr]::new([uint64]61536),[IntPtr]$point)|Out-Null
   Start-Sleep -Milliseconds 500
   if(-not [CloseCheck]::IsIconic($handle)){throw 'Caption X failed to minimize'}
   [CloseCheck]::PostMessageW($handle,0x10,[UIntPtr]::Zero,[IntPtr]::Zero)|Out-Null
  } else { [CloseCheck]::PostMessageW($handle,0x112,[UIntPtr]::new([uint64]61536),[IntPtr]::Zero)|Out-Null }
  if(-not $child.WaitForExit(5000)){throw "System close failed: $mode"}
  Write-Output "$mode close behavior passed"
 } finally { if(-not $child.HasExited){$child.Kill()} }
}

