// Small, self-contained Windows update. Existing clients verify this executable
// against the signed manifest before starting it. Only a byte-identical copy of
// the full NSIS installer may run, whether reconstructed or downloaded.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Update {
#if LUCID_ADMIN
    internal const string Product = "Lucid Admin";
    internal const string Prefix = "LucidAdmin";
    internal const string Cache = "lucid-admin-updater";
    internal const string Badge = "ADMIN";
    internal const string AppId = "app.lucid.admin";
    internal const string ExeName = "Lucid Admin.exe";
    internal const string ProcessName = "Lucid Admin";
    internal const string PackageDir = "lucid-admin";
#else
    internal const string Product = "Lucid";
    internal const string Prefix = "Driftcall";
    internal const string Cache = "driftcall-updater";
    internal const string Badge = "BETA";
    internal const string AppId = "app.driftcall.desktop";
    internal const string ExeName = "Lucid.exe";
    internal const string ProcessName = "Lucid";
    internal const string PackageDir = "driftcall";
#endif

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    static void TryEnableDpiAwareness() {
        try {
            SetProcessDPIAware();
        } catch {}
    }

    static string Hash(byte[] bytes) {
        return BitConverter.ToString(bytes).Replace("-", ":");
    }

    static string Hash(Stream stream) {
        stream.Position = 0;
        using (var sha = SHA256.Create()) return Hash(sha.ComputeHash(stream));
    }

    static void Copy(Stream source, Stream output, int length, byte[] buffer) {
        while (length > 0) {
            int n = source.Read(buffer, 0, Math.Min(buffer.Length, length));
            if (n == 0) throw new EndOfStreamException();
            output.Write(buffer, 0, n);
            length -= n;
        }
    }

    // One piece of the new installer. From is the place in the older one, or -1 for bytes that travel
    // inside this program.
    sealed class Piece {
        public int At, From, Size;
    }

    // The delta written by delta.cjs.
    sealed class Delta {
        public string Expected, Version, Host, Pin;
        public int Size;
        public List<KeyValuePair<string, List<Piece>>> Bases = new List<KeyValuePair<string, List<Piece>>>();
        public List<Piece> Literals;
        Stream stream;

        public static Delta Open() {
            var delta = new Delta();
            delta.stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("delta");
            var reader = new BinaryReader(delta.stream);
            // The marker lets the update host find this block inside the program.
            while (reader.ReadByte() != 10) {}
            delta.Expected = Hash(reader.ReadBytes(32));
            delta.Size = reader.ReadInt32();
            delta.Version = reader.ReadString();
            delta.Host = reader.ReadString();
            delta.Pin = reader.ReadString();
            reader.ReadString();
            int count = reader.ReadInt32();
            for (int i = 0; i < count; i++) {
                string hash = Hash(reader.ReadBytes(32));
                delta.Bases.Add(new KeyValuePair<string, List<Piece>>(hash, delta.Read(reader, true)));
            }
            delta.Literals = delta.Read(reader, false);
            return delta;
        }

        List<Piece> Read(BinaryReader reader, bool copies) {
            int count = reader.ReadInt32();
            var list = new List<Piece>();
            for (int i = 0; i < count; i++) {
                var piece = new Piece();
                piece.At = reader.ReadInt32();
                piece.From = copies ? reader.ReadInt32() : -1;
                piece.Size = reader.ReadInt32();
                if (piece.At < 0 || piece.Size <= 0 || piece.At > Size - piece.Size)
                    throw new InvalidDataException("Invalid update block.");
                list.Add(piece);
            }
            return list;
        }

        public Stream Data() {
            return new DeflateStream(stream, CompressionMode.Decompress, true);
        }
    }

    // Copies what the installed version already has and adds the bytes inside this program. Returns the
    // parts still missing, or null when the cached installer belongs to no known version.
    static List<Piece> Rebuild(Delta delta, string cache, Stream output, Action<long> onProgress) {
        if (!File.Exists(cache)) return null;
        using (var source = File.OpenRead(cache)) {
            string hash = Hash(source);
            List<Piece> have = null;
            foreach (var item in delta.Bases) if (item.Key == hash) have = item.Value;
            if (have == null) return null;
            var buffer = new byte[65536];
            long done = 0;
            output.SetLength(delta.Size);
            foreach (var piece in have) {
                source.Position = piece.From;
                output.Position = piece.At;
                Copy(source, output, piece.Size, buffer);
                if (onProgress != null) onProgress(done += piece.Size);
            }
            using (var data = delta.Data())
                foreach (var piece in delta.Literals) {
                    output.Position = piece.At;
                    Copy(data, output, piece.Size, buffer);
                }

            var filled = new List<Piece>(have);
            filled.AddRange(delta.Literals);
            filled.Sort(delegate(Piece a, Piece b) { return a.At.CompareTo(b.At); });
            filled.Add(new Piece { At = delta.Size });
            var missing = new List<Piece>();
            int end = 0;
            foreach (var piece in filled) {
                if (piece.At > end) {
                    // One request for two close parts is quicker than two on a slow connection.
                    var last = missing.Count > 0 ? missing[missing.Count - 1] : null;
                    if (last != null && end - last.At - last.Size < 131072) last.Size = piece.At - last.At;
                    else missing.Add(new Piece { At = end, Size = piece.At - end });
                }
                end = Math.Max(end, piece.At + piece.Size);
            }
            return missing;
        }
    }

    static void Fill(List<Piece> missing, Stream source, Stream output) {
        var buffer = new byte[65536];
        foreach (var piece in missing) {
            source.Position = output.Position = piece.At;
            Copy(source, output, piece.Size, buffer);
        }
    }

    static bool Matches(Delta delta, Stream output) {
        return output.Length == delta.Size && Hash(output) == delta.Expected;
    }

    sealed class DownloadOrigin {
        public string Authority;
        public string Pin;
    }

    static List<DownloadOrigin> LoadOrigins(string primaryHost, string primaryPin) {
        var origins = new List<DownloadOrigin>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        Action<string, string> add = delegate(string authority, string pinValue) {
            if (string.IsNullOrEmpty(authority) || string.IsNullOrEmpty(pinValue)) return;
            string key = authority + "|" + pinValue;
            if (seen.Add(key)) origins.Add(new DownloadOrigin { Authority = authority, Pin = pinValue });
        };
        try {
            string selfPath = Assembly.GetExecutingAssembly().Location;
            if (!string.IsNullOrEmpty(selfPath)) {
                string sidecar = selfPath + ".origins.json";
                if (File.Exists(sidecar)) {
                    string raw = File.ReadAllText(sidecar);
                    if (raw.Length <= 65536) {
                        var objMatches = Regex.Matches(raw, @"\{[^{}]*\}");
                        foreach (Match m in objMatches) {
                            string entry = m.Value;
                            var hm = Regex.Match(entry, "\"host\"\\s*:\\s*\"([a-z0-9][a-z0-9.-]{0,252})\"", RegexOptions.IgnoreCase);
                            var pm = Regex.Match(entry, "\"pin\"\\s*:\\s*\"([A-F0-9]{2}(?::[A-F0-9]{2}){31})\"", RegexOptions.IgnoreCase);
                            if (!hm.Success || !pm.Success) continue;
                            string h = hm.Groups[1].Value;
                            string p = pm.Groups[1].Value.ToUpperInvariant();
                            int port = 443;
                            var portMatch = Regex.Match(entry, "\"port\"\\s*:\\s*(\\d+)");
                            if (portMatch.Success) {
                                int parsedPort;
                                if (int.TryParse(portMatch.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedPort)
                                    && parsedPort >= 1 && parsedPort <= 65535) {
                                    port = parsedPort;
                                }
                            }
                            string authority = port == 443 ? h : h + ":" + port;
                            add(authority, p);
                        }
                    }
                }
            }
        } catch {}
        add(primaryHost, primaryPin);
        return origins;
    }

    static HttpWebRequest Request(string authority, string version, string pin) {
        var request = WebRequest.CreateHttp("https://" + authority + "/updates/" + Prefix + "-Full-" + version + ".exe");
        request.AllowAutoRedirect = false;
        request.Proxy = null;
        request.Timeout = request.ReadWriteTimeout = 30000;
        request.ServerCertificateValidationCallback = (sender, cert, chain, errors) => {
            using (var sha = SHA256.Create()) return cert != null && Hash(sha.ComputeHash(cert.GetRawCertData())) == pin;
        };
        return request;
    }

    static void DownloadPart(DownloadOrigin origin, Delta delta, Piece piece, Stream output, ref int done, Action<int> onBytes) {
        for (int attempt = 0; done < piece.Size; attempt++) {
            int before = done;
            try {
                int from = piece.At + done, to = piece.At + piece.Size - 1;
                var request = Request(origin.Authority, delta.Version, origin.Pin);
                request.AddRange(from, to);
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var source = response.GetResponseStream()) {
                    if (response.StatusCode != HttpStatusCode.PartialContent ||
                        response.Headers["Content-Range"] != "bytes " + from + "-" + to + "/" + delta.Size)
                        throw new InvalidDataException("Unexpected installer response.");
                    output.Position = from;
                    var buffer = new byte[65536];
                    while (done < piece.Size) {
                        int n = source.Read(buffer, 0, Math.Min(buffer.Length, piece.Size - done));
                        if (n == 0) throw new EndOfStreamException();
                        output.Write(buffer, 0, n);
                        done += n;
                        if (onBytes != null) onBytes(n);
                    }
                }
            } catch (IOException) {
                if (attempt >= 2 && done == before) throw;
            } catch (WebException) {
                if (attempt >= 2 && done == before) throw;
            }
        }
    }

    static void DownloadMissing(Delta delta, List<Piece> missing, Stream output, Action<int> onBytes) {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        var origins = LoadOrigins(delta.Host, delta.Pin);
        int current = 0;
        foreach (var piece in missing) {
            int done = 0;
            while (done < piece.Size)
                try {
                    DownloadPart(origins[current], delta, piece, output, ref done, onBytes);
                } catch (Exception) {
                    if (++current >= origins.Count) throw;
                }
        }
    }

    static void DownloadFromOrigin(string authority, string version, string pin, int size, Stream output, Action<long> onProgress) {
        for (int attempt = 0; ; attempt++) {
            try {
                int offset = (int)output.Position;
                var request = Request(authority, version, pin);
                if (offset > 0) request.AddRange(offset);
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var source = response.GetResponseStream()) {
                    if (response.StatusCode == HttpStatusCode.OK) {
                        output.SetLength(0);
                        output.Position = 0;
                    } else if (offset == 0 || response.StatusCode != HttpStatusCode.PartialContent ||
                        response.Headers["Content-Range"] != "bytes " + offset + "-" + (size - 1) + "/" + size)
                        throw new InvalidDataException("Unexpected installer response.");
                    if (response.ContentLength != size - output.Position)
                        throw new InvalidDataException("Unexpected installer length.");
                    var buffer = new byte[65536];
                    while (output.Position < size) {
                        Copy(source, output, (int)Math.Min(buffer.Length, size - output.Position), buffer);
                        if (onProgress != null) onProgress(output.Position);
                    }
                }
                break;
            } catch (IOException) {
                if (attempt >= 2 || output.Position == 0 || output.Position >= size) throw;
            } catch (WebException) {
                if (attempt >= 2 || output.Position == 0 || output.Position >= size) throw;
            }
        }
    }

    static void Download(string host, string version, string pin, int size, Stream output, Action<long> onProgress) {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        var origins = LoadOrigins(host, pin);
        Exception lastError = null;
        for (int i = 0; i < origins.Count; i++) {
            try {
                if (i > 0) {
                    output.SetLength(0);
                    output.Position = 0;
                }
                DownloadFromOrigin(origins[i].Authority, version, origins[i].Pin, size, output, onProgress);
                return;
            } catch (Exception ex) {
                lastError = ex;
                if (i + 1 >= origins.Count) throw;
            }
        }
        if (lastError != null) throw lastError;
    }

    static void WaitForProcessExit(int pid, int timeoutMs) {
        if (pid <= 0) return;
        try {
            using (Process proc = Process.GetProcessById(pid)) {
                if (!proc.HasExited) proc.WaitForExit(timeoutMs);
            }
        } catch (ArgumentException) {
        } catch (InvalidOperationException) {
        } catch (Win32Exception) {
        }
    }

    static bool IsProductRunning() {
        try {
            Process[] list = Process.GetProcessesByName(ProcessName);
            bool running = list.Length > 0;
            for (int i = 0; i < list.Length; i++) {
                try { list[i].Dispose(); } catch {}
            }
            return running;
        } catch {
            return false;
        }
    }

    static string ExtractExecutableFromDisplayIcon(string raw) {
        if (string.IsNullOrEmpty(raw)) return null;
        string cleaned = raw.Trim();
        int comma = cleaned.LastIndexOf(',');
        if (comma > 0) cleaned = cleaned.Substring(0, comma).Trim();
        cleaned = cleaned.Trim('"');
        if (cleaned.EndsWith("\\" + ExeName, StringComparison.OrdinalIgnoreCase) && File.Exists(cleaned))
            return cleaned;
        return null;
    }

    static string ExtractExecutableFromUninstallString(string raw) {
        if (string.IsNullOrEmpty(raw)) return null;
        string cleaned = raw.Trim();
        string pathPart = null;
        if (cleaned.StartsWith("\"")) {
            int endQuote = cleaned.IndexOf('"', 1);
            if (endQuote > 1) pathPart = cleaned.Substring(1, endQuote - 1);
        } else {
            int space = cleaned.IndexOf(" /", StringComparison.Ordinal);
            pathPart = space > 0 ? cleaned.Substring(0, space) : cleaned;
        }
        if (string.IsNullOrEmpty(pathPart)) return null;
        try {
            string dir = Path.GetDirectoryName(pathPart);
            if (!string.IsNullOrEmpty(dir)) {
                string candidate = Path.Combine(dir, ExeName);
                if (File.Exists(candidate)) return candidate;
            }
        } catch {}
        return null;
    }

    static string SearchUninstallHive(RegistryKey hive) {
        try {
            using (RegistryKey uninstall = hive.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall")) {
                if (uninstall == null) return null;
                string[] names = uninstall.GetSubKeyNames();
                for (int i = 0; i < names.Length; i++) {
                    string keyName = names[i];
                    try {
                        using (RegistryKey sub = uninstall.OpenSubKey(keyName)) {
                            if (sub == null) continue;
                            string displayName = sub.GetValue("DisplayName") as string;
                            string displayIcon = sub.GetValue("DisplayIcon") as string;
                            string installLoc = sub.GetValue("InstallLocation") as string;
                            string uninstallStr = sub.GetValue("UninstallString") as string;

                            bool keyMatch = keyName.IndexOf(AppId, StringComparison.OrdinalIgnoreCase) >= 0;
                            bool iconMatch = !string.IsNullOrEmpty(displayIcon) &&
                                displayIcon.IndexOf(ExeName, StringComparison.OrdinalIgnoreCase) >= 0;
                            bool nameMatch = false;
                            if (!string.IsNullOrEmpty(displayName)) {
                                bool matchesProduct = string.Equals(displayName, Product, StringComparison.OrdinalIgnoreCase) ||
                                    displayName.StartsWith(Product + " ", StringComparison.OrdinalIgnoreCase);
#if !LUCID_ADMIN
                                if (displayName.StartsWith("Lucid Admin", StringComparison.OrdinalIgnoreCase))
                                    matchesProduct = false;
#endif
                                nameMatch = matchesProduct;
                            }
                            if (!keyMatch && !iconMatch && !nameMatch) continue;

                            string fromIcon = ExtractExecutableFromDisplayIcon(displayIcon);
                            if (fromIcon != null) return fromIcon;

                            if (!string.IsNullOrEmpty(installLoc)) {
                                string fromLoc = Path.Combine(installLoc.Trim('"'), ExeName);
                                if (File.Exists(fromLoc)) return fromLoc;
                            }

                            string fromUninstall = ExtractExecutableFromUninstallString(uninstallStr);
                            if (fromUninstall != null) return fromUninstall;
                        }
                    } catch {}
                }
            }
        } catch {}
        return null;
    }

    static string FindInstalledExecutable() {
        string found = SearchUninstallHive(Registry.CurrentUser);
        if (found != null) return found;
        found = SearchUninstallHive(Registry.LocalMachine);
        if (found != null) return found;

        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (!string.IsNullOrEmpty(localAppData)) {
            string[] candidates = new string[] {
                Path.Combine(Path.Combine(Path.Combine(localAppData, "Programs"), Product), ExeName),
                Path.Combine(Path.Combine(Path.Combine(localAppData, "Programs"), PackageDir), ExeName),
            };
            for (int i = 0; i < candidates.Length; i++) {
                if (File.Exists(candidates[i])) return candidates[i];
            }
        }
        return null;
    }

    static void EnsureProductLaunched() {
        for (int i = 0; i < 7; i++) {
            if (IsProductRunning()) return;
            Thread.Sleep(100);
        }
        string exe = FindInstalledExecutable();
        if (string.IsNullOrEmpty(exe) || !File.Exists(exe)) return;
        try {
            var psi = new ProcessStartInfo(exe);
            psi.UseShellExecute = false;
            psi.WorkingDirectory = Path.GetDirectoryName(exe);
            Process.Start(psi);
        } catch {}
    }

    // --verify <old installer> [<new installer>] takes missing parts from the second file, or else from the
    // update host. --verify-full downloads everything. Neither installs.
    static int RunHeadless(string verifyBase, string verifySource) {
        string file = Path.Combine(Path.GetTempPath(), Prefix + "-Setup-" + Guid.NewGuid() + ".exe");
        bool created = false;
        try {
            Delta delta = Delta.Open();
            using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None)) {
                created = true;
                if (verifyBase != null) {
                    var missing = Rebuild(delta, verifyBase, output, null);
                    if (missing == null) return 3;
                    if (verifySource == null) DownloadMissing(delta, missing, output, null);
                    else using (var source = File.OpenRead(verifySource)) Fill(missing, source, output);
                } else Download(delta.Host, delta.Version, delta.Pin, delta.Size, output, null);
                if (!Matches(delta, output)) throw new InvalidDataException("Installer verification failed.");
            }
            return 0;
        } catch (Exception) {
            return 1;
        } finally {
            if (created) try { File.Delete(file); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }

    static void RunGuiWorker(LucidUpdateForm form, bool autoMode, int waitPid) {
        string file = Path.Combine(Path.GetTempPath(), Prefix + "-Setup-" + Guid.NewGuid() + ".exe");
        bool created = false;
        try {
            bool usedProgressBar = false;
            Delta delta = Delta.Open();
            int size = delta.Size;
            using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None)) {
                created = true;
                string cache = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    Cache, "installer.exe");

                Action<long, long> onDownload = delegate(long pos, long total) {
                    double frac = total > 0 ? (double)pos / total : 1.0;
                    int pct = (int)Math.Min(100, Math.Max(0, Math.Floor(frac * 100.0)));
                    form.SetDownloading(pct, frac);
                };
                bool complete = false;
                try {
                    Action<long> onRebuild = null;
                    if (!autoMode) {
                        form.SetPreparing(0.0);
                        usedProgressBar = true;
                        onRebuild = delegate(long pos) {
                            form.SetPreparing(size > 0 ? (double)pos / size : 1.0);
                        };
                    }
                    var missing = Rebuild(delta, cache, output, onRebuild);
                    if (missing != null) {
                        long total = 0, received = 0;
                        foreach (var piece in missing) total += piece.Size;
                        if (total > 0) {
                            usedProgressBar = true;
                            onDownload(0, total);
                            DownloadMissing(delta, missing, output, delegate(int n) {
                                onDownload(received += n, total);
                            });
                        }
                        complete = Matches(delta, output);
                    }
                // Anything wrong with the older installer or the parts leaves the complete download.
                } catch (IOException) {
                } catch (InvalidDataException) {
                } catch (WebException) {
                } catch (UnauthorizedAccessException) {}

                if (!complete) {
                    output.SetLength(0);
                    output.Position = 0;
                    if (!autoMode) {
                        bool confirmed = form.AskDownloadConfirmation(size);
                        if (!confirmed) {
                            form.FinishAndClose(4);
                            return;
                        }
                    }
                    usedProgressBar = true;
                    onDownload(0, size);
                    Download(delta.Host, delta.Version, delta.Pin, size, output, delegate(long pos) {
                        onDownload(pos, size);
                    });
                    form.SetDownloading(100, 1.0);
                    if (!Matches(delta, output)) throw new InvalidDataException("Installer verification failed.");
                }
            }

            if (usedProgressBar) {
                form.RewindProgressAndWait(340);
            }
            form.SetInstalling();
            WaitForProcessExit(waitPid, 8000);

            var psi = new ProcessStartInfo(file, "/S --updated --force-run");
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            using (Process setup = Process.Start(psi)) {
                if (setup == null) throw new Exception("Unable to start the installer.");
                setup.WaitForExit();
                if (setup.ExitCode != 0) throw new Exception("Installer exited with code " + setup.ExitCode + ".");
            }

            EnsureProductLaunched();
            form.FinishAndClose(0);
        } catch (Exception e) {
            form.ShowError(e.Message + " Reopen " + Product + " and retry.");
        } finally {
            if (created) try { File.Delete(file); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }

    [STAThread]
    static int Main(string[] args) {
        if ((args.Length == 2 || args.Length == 3) && args[0] == "--verify")
            return RunHeadless(args[1], args.Length == 3 ? args[2] : null);
        if (args.Length == 1 && args[0] == "--verify-full") return RunHeadless(null, null);

        bool autoMode = false;
        bool hasX = false;
        bool hasY = false;
        int startX = 0;
        int startY = 0;
        int waitPid = 0;

        for (int i = 0; i < args.Length; i++) {
            string arg = args[i];
            if (arg == "--auto") {
                autoMode = true;
            } else if (arg.StartsWith("--x=", StringComparison.Ordinal)) {
                if (!int.TryParse(arg.Substring(4), NumberStyles.Integer, CultureInfo.InvariantCulture, out startX))
                    return 2;
                hasX = true;
            } else if (arg.StartsWith("--y=", StringComparison.Ordinal)) {
                if (!int.TryParse(arg.Substring(4), NumberStyles.Integer, CultureInfo.InvariantCulture, out startY))
                    return 2;
                hasY = true;
            } else if (arg.StartsWith("--wait-pid=", StringComparison.Ordinal)) {
                if (!int.TryParse(arg.Substring(11), NumberStyles.Integer, CultureInfo.InvariantCulture, out waitPid) || waitPid <= 0)
                    return 2;
            } else {
                return 2;
            }
        }

        TryEnableDpiAwareness();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        using (var form = new LucidUpdateForm(autoMode, hasX && hasY, startX, startY)) {
            form.SetWorker(delegate { RunGuiWorker(form, autoMode, waitPid); });
            Application.Run(form);
            return form.ExitCode;
        }
    }
}

internal enum UiStage {
    Preparing,
    Prompt,
    Downloading,
    Resetting,
    Installing,
    Error
}

internal sealed class LucidUpdateForm : Form {
    const float CardWidth = 420.0f;
    const float CardHeight = 310.0f;
    const float CornerRadius = 14.0f;

    const int WM_NCLBUTTONDOWN = 0xA1;
    const int HTCAPTION = 0x2;

    static readonly float[] IdleBars = new float[] { 58.0f, 34.0f, 48.0f, 24.0f };
    static readonly float[] WaveOffsets = new float[] { 0.0f, 530.0f, 290.0f, 110.0f };

    static readonly RectangleF MinButtonRect = new RectangleF(383.0f, 5.0f, 32.0f, 28.0f);
    static readonly RectangleF DownloadButtonRect = new RectangleF(108.0f, 244.0f, 108.0f, 32.0f);
    static readonly RectangleF CancelButtonRect = new RectangleF(224.0f, 244.0f, 88.0f, 32.0f);
    static readonly RectangleF CloseButtonRect = new RectangleF(162.0f, 252.0f, 96.0f, 30.0f);

    [DllImport("user32.dll")]
    static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    readonly object _sync = new object();
    readonly Stopwatch _clock = Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer _timer;
    readonly float _scale;

    readonly Font _wordFont;
    readonly Font _badgeFont;
    readonly Font _statusFont;
    readonly Font _errorFont;
    readonly Font _buttonBoldFont;
    readonly Font _buttonFont;

    UiStage _stage;
    string _statusText;
    double _targetProgress;
    double _displayProgress;
    double _resetFromProgress;
    long _resetStartMs;
    long _resetDurationMs;
    int _exitCode;
    bool _closing;

    ManualResetEvent _promptWait;
    bool _promptApproved;
    Action _workerAction;

    bool _hoverMin;
    bool _hoverDownload;
    bool _hoverCancel;
    bool _hoverClose;

    public int ExitCode {
        get {
            lock (_sync) return _exitCode;
        }
    }

    public LucidUpdateForm(bool autoMode, bool hasCoords, int startX, int startY) {
        this.FormBorderStyle = FormBorderStyle.None;
        this.AutoScaleMode = AutoScaleMode.None;
        this.ShowInTaskbar = true;
        this.Text = global::Update.Product + " update";
        this.BackColor = Color.FromArgb(16, 17, 20);
        this.KeyPreview = true;
        this.SetStyle(
            ControlStyles.AllPaintingInWmPaint |
            ControlStyles.UserPaint |
            ControlStyles.OptimizedDoubleBuffer |
            ControlStyles.ResizeRedraw,
            true);

        using (Graphics g = this.CreateGraphics()) {
            _scale = g.DpiX > 0 ? g.DpiX / 96.0f : 1.0f;
        }

        this.ClientSize = new Size(
            (int)Math.Round(CardWidth * _scale),
            (int)Math.Round(CardHeight * _scale));

        try {
            string selfPath = Assembly.GetExecutingAssembly().Location;
            if (!string.IsNullOrEmpty(selfPath)) {
                Icon associated = Icon.ExtractAssociatedIcon(selfPath);
                if (associated != null) this.Icon = associated;
            }
        } catch {}

        if (hasCoords) {
            int px = (int)Math.Round(startX * _scale);
            int py = (int)Math.Round(startY * _scale);
            Rectangle target = new Rectangle(px, py, this.ClientSize.Width, this.ClientSize.Height);
            Rectangle visible = Rectangle.Intersect(SystemInformation.VirtualScreen, target);
            if (visible.Width >= (int)(120 * _scale) && visible.Height >= (int)(120 * _scale)) {
                this.StartPosition = FormStartPosition.Manual;
                this.Location = new Point(px, py);
            } else {
                this.StartPosition = FormStartPosition.CenterScreen;
            }
        } else {
            this.StartPosition = FormStartPosition.CenterScreen;
        }

        _wordFont = new Font("Segoe UI", 30.0f, FontStyle.Bold, GraphicsUnit.Point);
        _badgeFont = new Font("Segoe UI", 7.5f, FontStyle.Bold, GraphicsUnit.Point);
        _statusFont = new Font("Segoe UI", 10.5f, FontStyle.Regular, GraphicsUnit.Point);
        _errorFont = new Font("Segoe UI", 9.5f, FontStyle.Regular, GraphicsUnit.Point);
        _buttonBoldFont = new Font("Segoe UI", 9.5f, FontStyle.Bold, GraphicsUnit.Point);
        _buttonFont = new Font("Segoe UI", 9.5f, FontStyle.Regular, GraphicsUnit.Point);

        _stage = autoMode ? UiStage.Installing : UiStage.Preparing;
        _statusText = autoMode
            ? "Installing " + global::Update.Product + " update\u2026"
            : "Preparing " + global::Update.Product + " update\u2026";
        _resetDurationMs = 340;

        ApplyRoundedRegion();

        _timer = new System.Windows.Forms.Timer();
        _timer.Interval = 16;
        _timer.Tick += OnTick;
    }

    public void SetWorker(Action worker) {
        _workerAction = worker;
    }

    public void SetPreparing(double fraction) {
        lock (_sync) {
            _stage = UiStage.Preparing;
            _statusText = "Preparing " + global::Update.Product + " update\u2026";
            _targetProgress = Clamp01(fraction);
        }
    }

    public void SetDownloading(int percent, double fraction) {
        lock (_sync) {
            _stage = UiStage.Downloading;
            _statusText = "Downloading " + global::Update.Product + " update\u2026  " + percent + "%";
            _targetProgress = Clamp01(fraction);
        }
    }

    public void RewindProgressAndWait(int durationMs) {
        bool shouldWait = false;
        lock (_sync) {
            double current = Math.Max(_displayProgress, _targetProgress);
            if (current > 0.01) {
                _stage = UiStage.Resetting;
                _statusText = "Download complete";
                _resetFromProgress = current;
                _displayProgress = current;
                _targetProgress = 0.0;
                _resetStartMs = _clock.ElapsedMilliseconds;
                _resetDurationMs = Math.Max(120, durationMs);
                shouldWait = true;
            }
        }
        if (shouldWait) Thread.Sleep(durationMs + 20);
    }

    public void SetInstalling() {
        lock (_sync) {
            _stage = UiStage.Installing;
            _statusText = "Installing " + global::Update.Product + " update\u2026";
            _targetProgress = 0.0;
            _displayProgress = 0.0;
        }
    }

    public bool AskDownloadConfirmation(int sizeBytes) {
        ManualResetEvent gate = new ManualResetEvent(false);
        string mb = (sizeBytes / 1000000.0).ToString("F1", CultureInfo.InvariantCulture);
        lock (_sync) {
            _promptWait = gate;
            _promptApproved = false;
            _stage = UiStage.Prompt;
            _statusText = "Download full " + mb + " MB update?";
            _targetProgress = 0.0;
            _displayProgress = 0.0;
        }
        gate.WaitOne();
        bool result;
        lock (_sync) {
            result = _promptApproved;
            _promptWait = null;
        }
        gate.Dispose();
        return result;
    }

    public void ShowError(string message) {
        lock (_sync) {
            _stage = UiStage.Error;
            _statusText = message;
            _exitCode = 1;
        }
    }

    public void FinishAndClose(int code) {
        lock (_sync) {
            _exitCode = code;
            _closing = true;
        }
        if (this.IsHandleCreated && !this.IsDisposed) {
            try {
                this.BeginInvoke(new MethodInvoker(delegate {
                    if (!this.IsDisposed) this.Close();
                }));
            } catch {}
        }
    }

    void ResolvePrompt(bool approved) {
        ManualResetEvent gate;
        lock (_sync) {
            if (_stage != UiStage.Prompt) return;
            _promptApproved = approved;
            if (!approved) {
                _exitCode = 4;
                _closing = true;
            }
            gate = _promptWait;
        }
        if (gate != null) gate.Set();
    }

    protected override void OnShown(EventArgs e) {
        base.OnShown(e);
        _timer.Start();
        if (_workerAction != null) {
            Thread worker = new Thread(new ThreadStart(_workerAction));
            worker.IsBackground = true;
            worker.Start();
        }
    }

    protected override void OnResize(EventArgs e) {
        base.OnResize(e);
        ApplyRoundedRegion();
    }

    protected override void OnFormClosing(FormClosingEventArgs e) {
        UiStage stage;
        bool closing;
        lock (_sync) {
            stage = _stage;
            closing = _closing;
        }
        if (!closing && e.CloseReason == CloseReason.UserClosing) {
            if (stage == UiStage.Prompt) {
                ResolvePrompt(false);
            } else if (stage == UiStage.Error) {
                lock (_sync) { _exitCode = 1; _closing = true; }
            } else {
                e.Cancel = true;
                return;
            }
        }
        base.OnFormClosing(e);
    }

    protected override void OnKeyDown(KeyEventArgs e) {
        base.OnKeyDown(e);
        UiStage stage;
        lock (_sync) stage = _stage;
        if (stage == UiStage.Prompt) {
            if (e.KeyCode == Keys.Enter) {
                ResolvePrompt(true);
                e.Handled = true;
            } else if (e.KeyCode == Keys.Escape) {
                ResolvePrompt(false);
                e.Handled = true;
            }
        } else if (stage == UiStage.Error) {
            if (e.KeyCode == Keys.Escape || e.KeyCode == Keys.Enter) {
                FinishAndClose(1);
                e.Handled = true;
            }
        }
    }

    PointF ToLogical(Point p) {
        return new PointF(p.X / _scale, p.Y / _scale);
    }

    protected override void OnMouseMove(MouseEventArgs e) {
        base.OnMouseMove(e);
        PointF pt = ToLogical(e.Location);
        UiStage stage;
        lock (_sync) stage = _stage;

        bool min = MinButtonRect.Contains(pt);
        bool dl = stage == UiStage.Prompt && DownloadButtonRect.Contains(pt);
        bool cancel = stage == UiStage.Prompt && CancelButtonRect.Contains(pt);
        bool close = stage == UiStage.Error && CloseButtonRect.Contains(pt);

        bool changed = min != _hoverMin || dl != _hoverDownload || cancel != _hoverCancel || close != _hoverClose;
        _hoverMin = min;
        _hoverDownload = dl;
        _hoverCancel = cancel;
        _hoverClose = close;

        this.Cursor = (min || dl || cancel || close) ? Cursors.Hand : Cursors.Default;
        if (changed) this.Invalidate();
    }

    protected override void OnMouseLeave(EventArgs e) {
        base.OnMouseLeave(e);
        if (_hoverMin || _hoverDownload || _hoverCancel || _hoverClose) {
            _hoverMin = _hoverDownload = _hoverCancel = _hoverClose = false;
            this.Cursor = Cursors.Default;
            this.Invalidate();
        }
    }

    protected override void OnMouseDown(MouseEventArgs e) {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        PointF pt = ToLogical(e.Location);

        if (MinButtonRect.Contains(pt)) {
            this.WindowState = FormWindowState.Minimized;
            return;
        }

        UiStage stage;
        lock (_sync) stage = _stage;

        if (stage == UiStage.Prompt) {
            if (DownloadButtonRect.Contains(pt)) {
                ResolvePrompt(true);
                return;
            }
            if (CancelButtonRect.Contains(pt)) {
                ResolvePrompt(false);
                return;
            }
        } else if (stage == UiStage.Error) {
            if (CloseButtonRect.Contains(pt)) {
                FinishAndClose(1);
                return;
            }
        }

        ReleaseCapture();
        SendMessage(this.Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
    }

    void OnTick(object sender, EventArgs e) {
        lock (_sync) {
            if (_stage == UiStage.Resetting) {
                double elapsed = _clock.ElapsedMilliseconds - _resetStartMs;
                double t = Clamp01(elapsed / Math.Max(1.0, _resetDurationMs));
                double eased = EaseInOutCubic(t);
                _displayProgress = _resetFromProgress * (1.0 - eased);
            } else if (_stage == UiStage.Downloading || _stage == UiStage.Preparing) {
                double diff = _targetProgress - _displayProgress;
                if (Math.Abs(diff) < 0.002) _displayProgress = _targetProgress;
                else _displayProgress += diff * 0.24;
            }
        }
        this.Invalidate();
    }

    void ApplyRoundedRegion() {
        if (this.ClientSize.Width <= 0 || this.ClientSize.Height <= 0) return;
        using (GraphicsPath path = RoundedRect(
            new RectangleF(0.0f, 0.0f, this.ClientSize.Width, this.ClientSize.Height),
            CornerRadius * _scale)) {
            Region old = this.Region;
            this.Region = new Region(path);
            if (old != null) old.Dispose();
        }
    }

    protected override void OnPaint(PaintEventArgs e) {
        UiStage stage;
        string statusText;
        double displayProgress;
        lock (_sync) {
            stage = _stage;
            statusText = _statusText;
            displayProgress = _displayProgress;
        }

        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        g.ScaleTransform(_scale, _scale);

        // Dark card base (#101114)
        g.Clear(Color.FromArgb(16, 17, 20));

        // Subtle radial lime glow behind the icon
        using (GraphicsPath glowPath = new GraphicsPath()) {
            glowPath.AddEllipse(30.0f, -50.0f, 360.0f, 290.0f);
            using (PathGradientBrush glow = new PathGradientBrush(glowPath)) {
                glow.CenterPoint = new PointF(210.0f, 95.0f);
                glow.CenterColor = Color.FromArgb(18, 181, 243, 105);
                glow.SurroundColors = new Color[] { Color.FromArgb(0, 181, 243, 105) };
                g.FillPath(glow, glowPath);
            }
        }
        using (GraphicsPath haloPath = new GraphicsPath()) {
            haloPath.AddEllipse(124.0f, 26.0f, 172.0f, 172.0f);
            using (PathGradientBrush halo = new PathGradientBrush(haloPath)) {
                halo.CenterPoint = new PointF(210.0f, 104.0f);
                halo.CenterColor = Color.FromArgb(20, 165, 249, 75);
                halo.SurroundColors = new Color[] { Color.FromArgb(0, 165, 249, 75) };
                g.FillPath(halo, haloPath);
            }
        }

        // Top-right minimize button (-)
        if (_hoverMin) {
            using (GraphicsPath minBg = RoundedRect(MinButtonRect, 6.0f))
            using (SolidBrush b = new SolidBrush(Color.FromArgb(18, 255, 255, 255))) {
                g.FillPath(b, minBg);
            }
        }
        using (Pen minPen = new Pen(_hoverMin ? Color.White : Color.FromArgb(141, 146, 156), 1.6f)) {
            minPen.StartCap = LineCap.Round;
            minPen.EndCap = LineCap.Round;
            g.DrawLine(minPen, 393.5f, 19.0f, 404.5f, 19.0f);
        }

        // 80x80 rounded lime Clearwave mark
        RectangleF markRect = new RectangleF(170.0f, 63.0f, 80.0f, 80.0f);
        using (GraphicsPath markPath = RoundedRect(markRect, 19.0f)) {
            using (SolidBrush lime = new SolidBrush(Color.FromArgb(181, 243, 105))) {
                g.FillPath(lime, markPath);
            }
            GraphicsState saved = g.Save();
            g.SetClip(markPath);
            using (Pen highlight = new Pen(Color.FromArgb(96, 255, 255, 255), 1.5f)) {
                g.DrawLine(highlight, 170.0f, 63.75f, 250.0f, 63.75f);
            }
            g.Restore(saved);
        }

        // 4 vertical dark #101114 rounded pill bars matching Clearwave.tsx
        bool animateWave = stage != UiStage.Error && stage != UiStage.Prompt;
        long nowMs = _clock.ElapsedMilliseconds;
        using (SolidBrush barBrush = new SolidBrush(Color.FromArgb(16, 17, 20))) {
            for (int i = 0; i < 4; i++) {
                float hGrid = animateWave ? SampleWaveHeight(nowMs + WaveOffsets[i]) : IdleBars[i];
                float cx = 170.0f + (27.0f + 15.0f * i) * 0.8f;
                float bw = 8.0f;
                float bh = hGrid * 0.8f;
                float bx = cx - bw * 0.5f;
                float by = 63.0f + (50.0f - hGrid * 0.5f) * 0.8f;
                using (GraphicsPath pill = RoundedRect(new RectangleF(bx, by, bw, bh), bw * 0.5f)) {
                    g.FillPath(barBrush, pill);
                }
            }
        }

        // Bold "lucid" wordmark + BETA/ADMIN pill badge
        using (StringFormat typo = new StringFormat(StringFormat.GenericTypographic)) {
            typo.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
            SizeF wordSize = g.MeasureString("lucid", _wordFont, PointF.Empty, typo);
            SizeF badgeTextSize = g.MeasureString(global::Update.Badge, _badgeFont, PointF.Empty, typo);

            float pillW = badgeTextSize.Width + 13.0f;
            float pillH = badgeTextSize.Height + 6.0f;
            float gap = 8.0f;
            float totalW = wordSize.Width + gap + pillW;
            float startX = (CardWidth - totalW) * 0.5f;
            float wordY = 148.0f;
            float emPx = _wordFont.SizeInPoints * (96.0f / 72.0f);
            float ascentPx = emPx * _wordFont.FontFamily.GetCellAscent(FontStyle.Bold) /
                _wordFont.FontFamily.GetEmHeight(FontStyle.Bold);
            float baselineY = wordY + ascentPx;

            using (SolidBrush white = new SolidBrush(Color.FromArgb(245, 246, 247))) {
                g.DrawString("lucid", _wordFont, white, startX, wordY, typo);
            }

            float pillX = startX + wordSize.Width + gap;
            float pillY = baselineY - pillH + 1.0f;
            RectangleF pillRect = new RectangleF(pillX, pillY, pillW, pillH);
            using (GraphicsPath pillPath = RoundedRect(pillRect, 6.0f)) {
                using (SolidBrush pillFill = new SolidBrush(Color.FromArgb(28, 38, 23))) {
                    g.FillPath(pillFill, pillPath);
                }
                using (Pen pillBorder = new Pen(Color.FromArgb(61, 84, 40), 1.0f)) {
                    g.DrawPath(pillBorder, pillPath);
                }
            }
            using (SolidBrush limeText = new SolidBrush(Color.FromArgb(181, 243, 105))) {
                float tx = pillX + (pillW - badgeTextSize.Width) * 0.5f;
                float ty = pillY + (pillH - badgeTextSize.Height) * 0.5f - 0.5f;
                g.DrawString(global::Update.Badge, _badgeFont, limeText, tx, ty, typo);
            }
        }

        // Status subtitle + progress bar / prompt / error actions
        using (StringFormat centered = new StringFormat()) {
            centered.Alignment = StringAlignment.Center;
            centered.LineAlignment = StringAlignment.Center;
            centered.Trimming = StringTrimming.EllipsisWord;

            if (stage == UiStage.Error) {
                using (SolidBrush errBrush = new SolidBrush(Color.FromArgb(240, 154, 159))) {
                    g.DrawString(statusText, _errorFont, errBrush, new RectangleF(28.0f, 202.0f, 364.0f, 42.0f), centered);
                }
                DrawButton(g, CloseButtonRect, "Close", false, _hoverClose);
            } else if (stage == UiStage.Prompt) {
                using (SolidBrush promptBrush = new SolidBrush(Color.FromArgb(208, 211, 220))) {
                    g.DrawString(statusText, _statusFont, promptBrush, new RectangleF(24.0f, 206.0f, 372.0f, 24.0f), centered);
                }
                DrawButton(g, DownloadButtonRect, "Download", true, _hoverDownload);
                DrawButton(g, CancelButtonRect, "Cancel", false, _hoverCancel);
            } else {
                using (SolidBrush subBrush = new SolidBrush(Color.FromArgb(179, 183, 193))) {
                    g.DrawString(statusText, _statusFont, subBrush, new RectangleF(24.0f, 208.0f, 372.0f, 24.0f), centered);
                }

                // Sleek horizontal lime progress bar (136x3.5 matching src/launch.css)
                RectangleF trackRect = new RectangleF(142.0f, 256.0f, 136.0f, 3.5f);
                using (GraphicsPath trackPath = RoundedRect(trackRect, 1.75f)) {
                    using (SolidBrush trackBrush = new SolidBrush(Color.FromArgb(43, 46, 51))) {
                        g.FillPath(trackBrush, trackPath);
                    }
                    GraphicsState saved = g.Save();
                    g.SetClip(trackPath);
                    using (SolidBrush limeBar = new SolidBrush(Color.FromArgb(181, 243, 105))) {
                        if (stage == UiStage.Installing) {
                            double cycle = (nowMs % 1150L) / 1150.0;
                            double eased = EaseInOutCubic(cycle);
                            float segW = trackRect.Width * 0.38f;
                            float segX = trackRect.X + (float)((-1.10 + 3.85 * eased) * segW);
                            using (GraphicsPath segPath = RoundedRect(new RectangleF(segX, trackRect.Y, segW, trackRect.Height), 1.75f)) {
                                g.FillPath(limeBar, segPath);
                            }
                        } else {
                            float fillW = (float)(trackRect.Width * Clamp01(displayProgress));
                            if (fillW > 0.6f) {
                                float w = Math.Max(trackRect.Height, fillW);
                                using (GraphicsPath fillPath = RoundedRect(new RectangleF(trackRect.X, trackRect.Y, w, trackRect.Height), 1.75f)) {
                                    g.FillPath(limeBar, fillPath);
                                }
                            }
                        }
                    }
                    g.Restore(saved);
                }
            }
        }

        // Crisp 1px #26282e rounded card border
        using (GraphicsPath borderPath = RoundedRect(new RectangleF(0.5f, 0.5f, CardWidth - 1.0f, CardHeight - 1.0f), CornerRadius - 0.5f))
        using (Pen borderPen = new Pen(Color.FromArgb(38, 40, 46), 1.0f)) {
            g.DrawPath(borderPen, borderPath);
        }
    }

    void DrawButton(Graphics g, RectangleF rect, string label, bool primary, bool hovered) {
        using (GraphicsPath path = RoundedRect(rect, 8.0f)) {
            Color fill = primary
                ? (hovered ? Color.FromArgb(197, 248, 130) : Color.FromArgb(181, 243, 105))
                : (hovered ? Color.FromArgb(42, 45, 55) : Color.FromArgb(30, 32, 39));
            using (SolidBrush b = new SolidBrush(fill)) {
                g.FillPath(b, path);
            }
            if (!primary) {
                using (Pen p = new Pen(hovered ? Color.FromArgb(72, 76, 92) : Color.FromArgb(53, 56, 68), 1.0f)) {
                    g.DrawPath(p, path);
                }
            }
        }
        using (StringFormat fmt = new StringFormat()) {
            fmt.Alignment = StringAlignment.Center;
            fmt.LineAlignment = StringAlignment.Center;
            Color textColor = primary ? Color.FromArgb(16, 17, 20) : Color.FromArgb(245, 246, 247);
            using (SolidBrush tb = new SolidBrush(textColor)) {
                g.DrawString(label, primary ? _buttonBoldFont : _buttonFont, tb, rect, fmt);
            }
        }
    }

    static float SampleWaveHeight(double ms) {
        double p = (ms % 760.0) / 760.0;
        if (p < 0.0) p += 1.0;
        if (p < 0.30) return LerpSmooth(20.0f, 64.0f, p / 0.30);
        if (p < 0.65) return LerpSmooth(64.0f, 34.0f, (p - 0.30) / 0.35);
        if (p < 0.82) return LerpSmooth(34.0f, 46.0f, (p - 0.65) / 0.17);
        return LerpSmooth(46.0f, 20.0f, (p - 0.82) / 0.18);
    }

    static float LerpSmooth(float a, float b, double t) {
        double u = Clamp01(t);
        double s = u * u * (3.0 - 2.0 * u);
        return (float)(a + (b - a) * s);
    }

    static double EaseInOutCubic(double t) {
        double u = Clamp01(t);
        if (u < 0.5) return 4.0 * u * u * u;
        double f = -2.0 * u + 2.0;
        return 1.0 - (f * f * f) * 0.5;
    }

    static double Clamp01(double v) {
        if (v < 0.0) return 0.0;
        if (v > 1.0) return 1.0;
        return v;
    }

    static GraphicsPath RoundedRect(RectangleF bounds, float radius) {
        float r = Math.Max(0.1f, Math.Min(radius, Math.Min(bounds.Width, bounds.Height) * 0.5f));
        float d = r * 2.0f;
        GraphicsPath path = new GraphicsPath();
        path.AddArc(bounds.X, bounds.Y, d, d, 180.0f, 90.0f);
        path.AddArc(bounds.Right - d, bounds.Y, d, d, 270.0f, 90.0f);
        path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0.0f, 90.0f);
        path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90.0f, 90.0f);
        path.CloseFigure();
        return path;
    }

    protected override void Dispose(bool disposing) {
        if (disposing) {
            _timer.Stop();
            _timer.Dispose();
            _wordFont.Dispose();
            _badgeFont.Dispose();
            _statusFont.Dispose();
            _errorFont.Dispose();
            _buttonBoldFont.Dispose();
            _buttonFont.Dispose();
        }
        base.Dispose(disposing);
    }
}
