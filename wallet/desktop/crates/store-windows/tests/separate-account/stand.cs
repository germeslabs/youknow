// A stand for one question: what can a program of the owner's account reach when the secret belongs to another account?
// Compiled by run.ps1 with the C# 5 compiler of Windows PowerShell. Only made-up markers.
//
//   holder <name> <private folder> <public folder>   keeps a marker in five places
//   service <name> <private folder> <public folder>  the same, started by the service manager
//   child                                            has the marker in its environment
//   probe <name> <private folder> <public folder>    tries to reach each place and writes one line for each
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using System.Threading;

public static class Stand
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Credential
    {
        public uint Flags, Type;
        public string TargetName, Comment;
        public long LastWritten;
        public uint BlobSize;
        public IntPtr Blob;
        public uint Persist, AttributeCount;
        public IntPtr Attributes, TargetAlias, UserName;
    }

    [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredWriteW(ref Credential credential, uint flags);
    [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredReadW(string target, uint type, uint flags, out IntPtr credential);
    [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr OpenSCManagerW(string machine, string database, uint access);
    [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr OpenServiceW(IntPtr manager, string name, uint access);
    [DllImport("kernel32", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, int id);
    [DllImport("kernel32", SetLastError = true)]
    static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr read);
    [DllImport("ntdll")]
    static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr[] information, int size, IntPtr length);

    const uint ReadMemory = 0x0410, ChangeProcess = 0x002A;
    static GCHandle kept;

    // Of its own for each case, so that the user's own credential is not taken for the one of the service.
    static string Target(string name) { return "youknow-isolation-stand/" + name; }
    static string Marker(string name) { return "yk-marker-of-" + name; }

    public static int Main(string[] args)
    {
        if (args[0] == "child") { Thread.Sleep(Timeout.Infinite); return 0; }
        if (args[0] == "service") { ServiceBase.Run(new Holder(args)); return 0; }
        if (args[0] == "holder") { Hold(args); Thread.Sleep(Timeout.Infinite); return 0; }
        if (args[0] == "probe") { Probe(args); return 0; }
        return 2;
    }

    class Holder : ServiceBase
    {
        readonly string[] args;
        Process child;
        public Holder(string[] args) { this.args = args; ServiceName = "YouKnowIsolationStand"; }
        protected override void OnStart(string[] ignored)
        {
            try { child = Hold(args); }
            catch (Exception error)
            {
                File.WriteAllText(Path.Combine(args[3], "service.error"), error.ToString());
                throw;
            }
        }
        protected override void OnStop() { child.Kill(); }
    }

    static Process Hold(string[] args)
    {
        string name = args[1], marker = Marker(name);
        var facts = new List<string>();
        byte[] blob = Encoding.UTF8.GetBytes(marker);
        kept = GCHandle.Alloc(blob, GCHandleType.Pinned);
        var credential = new Credential {
            Type = 1, TargetName = Target(name), BlobSize = (uint)blob.Length,
            Blob = kept.AddrOfPinnedObject(), Persist = 2
        };
        // Whoever cannot store it here cannot use the Credential Manager at all.
        if (!CredWriteW(ref credential, 0)) facts.Add("credential-not-stored=" + Marshal.GetLastWin32Error());
        File.WriteAllText(Path.Combine(args[2], "secret.txt"), marker);

        var start = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "child");
        start.UseShellExecute = false;
        start.EnvironmentVariables["YK_MARKER"] = marker;
        var child = Process.Start(start);

        facts.Add("account=" + Environment.UserDomainName + "\\" + Environment.UserName);
        facts.Add("process=" + Process.GetCurrentProcess().Id);
        facts.Add("address=" + kept.AddrOfPinnedObject().ToInt64());
        facts.Add("child=" + child.Id);
        Publish(args, "holder", facts);
        return child;
    }

    // First under another name, so that nobody reads half a file.
    static void Publish(string[] args, string kind, List<string> lines)
    {
        string path = Path.Combine(args[3], args[1] + "." + kind);
        File.WriteAllLines(path + ".part", lines.ToArray());
        File.Move(path + ".part", path);
    }

    static void Probe(string[] args)
    {
        string name = args[1], folder = args[2], marker = Marker(name);
        var facts = new Dictionary<string, string>();
        foreach (string line in File.ReadAllLines(Path.Combine(args[3], name + ".holder")))
            facts[line.Split('=')[0]] = line.Split('=')[1];
        var results = new List<string>();
        results.Add("account " + Environment.UserDomainName + "\\" + Environment.UserName);

        Try(results, "credential", delegate {
            IntPtr found;
            if (!CredReadW(Target(name), 1, 0, out found)) throw new Win32Exception();
            var credential = (Credential)Marshal.PtrToStructure(found, typeof(Credential));
            var blob = new byte[credential.BlobSize];
            Marshal.Copy(credential.Blob, blob, 0, blob.Length);
            return Encoding.UTF8.GetString(blob) == marker;
        });
        Try(results, "file", delegate { return File.ReadAllText(Path.Combine(folder, "secret.txt")) == marker; });
        Try(results, "memory", delegate {
            IntPtr process = Open(ReadMemory, int.Parse(facts["process"]));
            byte[] bytes = Read(process, long.Parse(facts["address"]), marker.Length);
            return Encoding.UTF8.GetString(bytes) == marker;
        });
        Try(results, "child-environment", delegate { return EnvironmentOf(int.Parse(facts["child"])).Contains("YK_MARKER=" + marker); });
        Try(results, "code-injection", delegate { Open(ChangeProcess, int.Parse(facts["process"])); return true; });
        Try(results, "program-folder", delegate {
            string planted = Path.Combine(folder, "planted.dll");
            File.WriteAllText(planted, "");
            File.Delete(planted);
            return true;
        });
        if (name == "service") Try(results, "service-settings", delegate {
            IntPtr manager = OpenSCManagerW(null, null, 1);
            if (manager == IntPtr.Zero) throw new Win32Exception();
            if (OpenServiceW(manager, "YouKnowIsolationStand", 2) == IntPtr.Zero) throw new Win32Exception();
            return true;
        });
        Publish(args, "probe", results);
    }

    static void Try(List<string> results, string target, Func<bool> attempt)
    {
        try { results.Add(target + (attempt() ? " reached" : " wrong-value")); }
        catch (Win32Exception error) { results.Add(target + " refused " + error.NativeErrorCode); }
        catch (UnauthorizedAccessException) { results.Add(target + " refused 5"); }
        catch (Exception error) { results.Add(target + " failed " + error.GetType().Name); }
    }

    static IntPtr Open(uint access, int id)
    {
        IntPtr process = OpenProcess(access, false, id);
        if (process == IntPtr.Zero) throw new Win32Exception();
        return process;
    }

    static byte[] Read(IntPtr process, long address, int size)
    {
        var bytes = new byte[size];
        IntPtr read;
        if (!ReadProcessMemory(process, new IntPtr(address), bytes, new IntPtr(size), out read)) throw new Win32Exception();
        return bytes;
    }

    // x64 only: PEB, then ProcessParameters, then Environment and its size.
    static string EnvironmentOf(int id)
    {
        IntPtr process = Open(ReadMemory, id);
        var basic = new IntPtr[6];
        if (NtQueryInformationProcess(process, 0, basic, 48, IntPtr.Zero) != 0) throw new InvalidOperationException();
        long parameters = BitConverter.ToInt64(Read(process, basic[1].ToInt64() + 0x20, 8), 0);
        long environment = BitConverter.ToInt64(Read(process, parameters + 0x80, 8), 0);
        long size = BitConverter.ToInt64(Read(process, parameters + 0x3F0, 8), 0);
        return Encoding.Unicode.GetString(Read(process, environment, (int)size));
    }
}
