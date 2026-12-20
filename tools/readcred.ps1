Add-Type @"
using System; using System.Runtime.InteropServices;
public class CredReader {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct CREDENTIAL { public int Flags; public int Type; public string TargetName; public string Comment; public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist; public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
 [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string target, int type, int flags, out IntPtr credential);
 [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr cred);
 public static string Read(string target){ IntPtr p; if(!CredRead(target,1,0,out p)) return ""; var c=(CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL)); string s=Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize/2); CredFree(p); return s; }
}
"@
Write-Output ([CredReader]::Read("git:https://github.com"))
