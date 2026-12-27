using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

class Release {
    public string version { get; set; }
    public string notes { get; set; }
    public int databaseVersion { get; set; }
}

class Bundle {
    public const int Limit = 32 * 1024 * 1024;
    public readonly Dictionary<string, byte[]> Files = new Dictionary<string, byte[]>();
    public readonly Release Info;
    public readonly byte[] Bytes;
    public readonly Version Order;
    public readonly string Id = Guid.NewGuid().ToString("N");

    public static Version Parse(string name) {
        var m = Regex.Match(name ?? "", @"^(\d+\.\d+\.\d+)(?:-beta\.(\d+))?$");
        if (!m.Success) throw new InvalidDataException("Versão inválida.");
        return Version.Parse(m.Groups[1].Value + "." + (m.Groups[2].Success ? m.Groups[2].Value : "2147483647"));
    }

    public static byte[] Read(Stream input, int limit) {
        using (var output = new MemoryStream()) {
            var block = new byte[65536];
            int n;
            while ((n = input.Read(block, 0, block.Length)) > 0) {
                if (output.Length + n > limit) throw new InvalidDataException("Pacote muito grande.");
                output.Write(block, 0, n);
            }
            return output.ToArray();
        }
    }

    public static Bundle Load(string file) {
        using (var input = File.OpenRead(file)) return new Bundle(Read(input, Limit));
    }

    public Bundle(byte[] bytes) {
        Bytes = bytes;
        using (var key = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("release.pub")))
        using (var rsa = new RSACryptoServiceProvider(new CspParameters(24))) {
            rsa.PersistKeyInCsp = false;
            rsa.FromXmlString(key.ReadToEnd());
            var sig = new byte[rsa.KeySize / 8];
            if (bytes.Length <= sig.Length) throw new InvalidDataException("Pacote incompleto.");
            Buffer.BlockCopy(bytes, 0, sig, 0, sig.Length);
            using (var zip = new MemoryStream(bytes, sig.Length, bytes.Length - sig.Length)) {
                if (!rsa.VerifyData(zip.ToArray(), CryptoConfig.MapNameToOID("SHA256"), sig))
                    throw new InvalidDataException("Assinatura inválida. Baixe o pacote oficial novamente.");
                zip.Position = 0;
                using (var archive = new ZipArchive(zip, ZipArchiveMode.Read)) {
                    int remaining = 64 * 1024 * 1024;
                    foreach (var entry in archive.Entries) {
                        using (var input = entry.Open()) {
                            var data = Read(input, remaining);
                            remaining -= data.Length;
                            Files.Add("/" + entry.FullName, data);
                        }
                    }
                }
            }
        }
        var json = new JavaScriptSerializer();
        Info = json.Deserialize<Release>(Encoding.UTF8.GetString(Files["/release.json"]));
        var build = json.Deserialize<Release>(Encoding.UTF8.GetString(Files["/nexora-build.json"]));
        Order = Parse(Info.version);
        if (Info.version != build.version || Info.databaseVersion != build.databaseVersion ||
            !Files.ContainsKey("/index.html")) throw new InvalidDataException("Build incompatível.");
    }
}

class Publication {
    public string tag_name { get; set; }
    public bool draft { get; set; }
    public Asset[] assets { get; set; }
    public class Asset { public string name { get; set; } }
}

class Launcher {
    const string Current = "Nexora.nxupdate";
    const string Previous = "Anterior.nxupdate";
    const string Repo = "theVyke/Nexora";
    const string Origin = "http://127.0.0.1:4174";
    static readonly object Gate = new object();
    static readonly string Token = Guid.NewGuid().ToString("N");
    static Bundle active, staged;
    static HttpListener server = new HttpListener();

    static void Install(Bundle next) {
        var temp = Path.GetRandomFileName();
        try {
            using (var f = new FileStream(temp, FileMode.CreateNew, FileAccess.Write)) {
                f.Write(next.Bytes, 0, next.Bytes.Length);
                f.Flush(true);
            }
            Bundle.Load(temp);
            if (File.Exists(Current)) File.Replace(temp, Current, Previous);
            else File.Move(temp, Current);
            active = next;
            staged = null;
        } finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    static byte[] Download(string uri, int max) {
        var request = (HttpWebRequest)WebRequest.Create(uri);
        request.UserAgent = "Nexora-Launcher";
        request.Timeout = 15000;
        request.ReadWriteTimeout = 15000;
        using (var response = request.GetResponse())
        using (var input = response.GetResponseStream()) return Bundle.Read(input, max);
    }

    static Bundle Latest(Version installed) {
        var bytes = Download("https://api.github.com/repos/" + Repo + "/releases?per_page=30", 2000000);
        var list = new JavaScriptSerializer().Deserialize<Publication[]>(Encoding.UTF8.GetString(bytes));
        string tag = null, file = null;
        foreach (var r in list) {
            var name = r.tag_name;
            if (r.draft || !Regex.IsMatch(name, @"^v\d+\.\d+\.\d+(-beta\.\d+)?$")) continue;
            var version = Bundle.Parse(name.Substring(1));
            if (version <= installed) continue;
            string expected = "Nexora-" + name.Substring(1) + ".nxupdate";
            foreach (var asset in r.assets) {
                if (asset.name == expected) {
                    installed = version;
                    file = expected;
                    tag = name;
                }
            }
        }
        if (tag == null) return null;
        var next = new Bundle(Download("https://github.com/" + Repo + "/releases/download/" + tag + "/" + file, Bundle.Limit));
        if (!next.Order.Equals(installed)) throw new InvalidDataException("A versão não corresponde à publicação.");
        return next;
    }

    static void Send(HttpListenerResponse res, byte[] bytes, string type) {
        res.ContentType = type;
        res.ContentLength64 = bytes.Length;
        res.OutputStream.Write(bytes, 0, bytes.Length);
    }
    static void Json(HttpListenerResponse res, object value) {
        Send(res, Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(value)), "application/json");
    }

    static void Update(HttpListenerContext c, string path) {
        var req = c.Request;
        var res = c.Response;
        if (req.HttpMethod != "POST" || req.Headers["Origin"] != Origin || req.Headers["X-Nexora"] != Token) {
            res.StatusCode = 403;
            return;
        }
        Bundle current;
        lock (Gate) current = active;
        if (req.Headers["X-Build"] != current.Info.version)
            throw new InvalidDataException("A versão mudou. Salve e reabra o Nexora.");
        if (path == "/_nx/activate") {
            lock (Gate) {
                if (current != active || staged == null || staged.Id != req.Headers["X-Candidate"])
                    throw new InvalidDataException("A seleção mudou. Verifique a atualização novamente.");
                Install(staged);
                Json(res, active.Info);
            }
            return;
        }
        Bundle next;
        if (path == "/_nx/check") next = Latest(current.Order);
        else if (path == "/_nx/upload") {
            if (req.ContentLength64 <= 0 || req.ContentLength64 > Bundle.Limit)
                throw new InvalidDataException("Escolha um arquivo .nxupdate de até 32 MiB.");
            next = new Bundle(Bundle.Read(req.InputStream, Bundle.Limit));
        } else { res.StatusCode = 404; return; }
        if (next == null) { Json(res, new { available = false }); return; }
        lock (Gate) {
            if (current != active || next.Order <= active.Order)
                throw new InvalidDataException("Este pacote não é mais recente que a versão instalada.");
            if (next.Info.databaseVersion != active.Info.databaseVersion)
                throw new InvalidDataException("Esta versão exige migração do banco. Faça backup e consulte as instruções da versão.");
            staged = next;
            Json(res, new { available = true, id = next.Id, info = next.Info });
        }
    }

    static string Mime(string path) {
        switch (Path.GetExtension(path)) {
            case ".js": return "text/javascript";
            case ".css": return "text/css";
            case ".svg": return "image/svg+xml";
            case ".jpg": return "image/jpeg";
            case ".png": return "image/png";
            case ".ico": return "image/x-icon";
            case ".woff2": return "font/woff2";
            case ".woff": return "font/woff";
            case ".json": return "application/json";
            case ".webmanifest": return "application/manifest+json";
            default: return "application/octet-stream";
        }
    }

    static void Serve(HttpListenerContext c) {
        var req = c.Request;
        var res = c.Response;
        try {
            res.Headers["Cache-Control"] = "no-store";
            res.Headers["X-Content-Type-Options"] = "nosniff";
            res.Headers["X-Frame-Options"] = "SAMEORIGIN";
            if (req.UserHostName != "127.0.0.1:4174") { res.StatusCode = 403; return; }
            string path = req.Url.AbsolutePath;
            if (path.StartsWith("/_nx/")) { Update(c, path); return; }
            if (req.HttpMethod != "GET") { res.StatusCode = 405; return; }
            Bundle app;
            bool trial = path.StartsWith("/_trial/");
            string prefix = "";
            lock (Gate) {
                app = trial ? staged : active;
                if (trial) {
                    if (app == null || !path.StartsWith("/_trial/" + app.Id + "/")) { res.StatusCode = 404; return; }
                    prefix = "/_trial/" + app.Id;
                    path = path.Substring(prefix.Length);
                }
            }
            byte[] data;
            if (path != "/index.html" && app.Files.TryGetValue(path, out data)) {
                Send(res, data, Mime(path));
                return;
            }
            if (path != "/" && path != "/demo" && path != "/editor" && path != "/index.html" &&
                !path.StartsWith("/workspaces/")) { res.StatusCode = 404; return; }
            string html = Encoding.UTF8.GetString(app.Files["/index.html"]);
            if (trial) html = html.Replace("\"/assets/", "\"" + prefix + "/assets/");
            html = html.Replace("<head>", "<head><meta name=\"nexora-" + (trial ? "trial" : "launcher") +
                "\" content=\"" + (trial ? app.Id : Token) + "\">");
            Send(res, Encoding.UTF8.GetBytes(html), "text/html; charset=utf-8");
        } catch (Exception error) {
            try {
                res.StatusCode = 400;
                var message = error is InvalidDataException ? error.Message :
                    error is WebException ? "Não foi possível consultar o GitHub. Continue offline ou selecione um pacote local." :
                    "Não foi possível validar ou instalar o pacote. Confira o arquivo e a permissão de gravação.";
                Json(res, new { error = message });
            } catch (Exception) { /* cliente desconectado */ }
        } finally { res.Close(); }
    }

    static void Listen() {
        while (server.IsListening) {
            try {
                var request = server.GetContext();
                Task.Run(() => Serve(request));
            } catch (HttpListenerException) { break; }
              catch (ObjectDisposedException) { break; }
        }
    }

    static void Open() {
        Process.Start(new ProcessStartInfo(Origin + "/") { UseShellExecute = true });
    }

    [STAThread]
    static int Main(string[] args) {
        bool headless = Array.IndexOf(args, "--serve") >= 0;
        Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
        Application.EnableVisualStyles();
        try {
            try { active = Bundle.Load(Current); }
            catch (Exception) {
                if (!File.Exists(Previous) || headless || MessageBox.Show(
                    "O pacote atual não abriu. Recuperar a versão anterior?", "Nexora",
                    MessageBoxButtons.YesNo) != DialogResult.Yes) throw;
                Install(Bundle.Load(Previous));
            }
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            server.Prefixes.Add(Origin + "/");
            server.Start();
            if (headless) { Listen(); return 0; }
            Task.Run((Action)Listen);
            var form = new Form { Text = "Nexora", ClientSize = new Size(465, 144),
                StartPosition = FormStartPosition.CenterScreen, MaximizeBox = false,
                FormBorderStyle = FormBorderStyle.FixedDialog, Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) };
            var title = new Label { Left = 18, Top = 18, Width = 430 };
            var hint = new Label { Left = 18, Top = 46, Width = 430, Height = 38,
                Text = "Mantenha esta janela aberta. Use o mesmo navegador e perfil para acessar seus projetos." };
            var open = new Button { Left = 18, Top = 90, Width = 128, Height = 34, Text = "Abrir Nexora" };
            var restore = new Button { Left = 154, Top = 90, Width = 170, Height = 34, Text = "Restaurar versão anterior" };
            var quit = new Button { Left = 332, Top = 90, Width = 110, Height = 34, Text = "Encerrar" };
            var timer = new System.Windows.Forms.Timer { Interval = 700 };
            EventHandler refresh = delegate {
                lock (Gate) title.Text = "Nexora " + active.Info.version + "     " + Origin;
                restore.Enabled = File.Exists(Previous);
            };
            timer.Tick += refresh;
            timer.Start();
            refresh(null, EventArgs.Empty);
            open.Click += delegate { Open(); };
            quit.Click += delegate { form.Close(); };
            restore.Click += delegate {
                if (MessageBox.Show("Salve e feche todas as abas do Nexora primeiro. Restaurar a versão anterior?",
                    "Nexora", MessageBoxButtons.YesNo) != DialogResult.Yes) return;
                try {
                    lock (Gate) {
                        var older = Bundle.Load(Previous);
                        if (older.Info.databaseVersion != active.Info.databaseVersion) throw new InvalidDataException();
                        Install(older);
                    }
                    Open();
                } catch { MessageBox.Show("Não foi possível restaurar a versão anterior.", "Nexora"); }
            };
            form.Controls.AddRange(new Control[] { title, hint, open, restore, quit });
            form.Shown += delegate { Open(); };
            Application.Run(form);
            return 0;
        } catch (Exception e) {
            if (!headless) MessageBox.Show(e is HttpListenerException ?
                "O endereço " + Origin + " está ocupado ou indisponível. Feche o outro servidor e tente de novo. A porta não será alterada." :
                "Não foi possível abrir o Nexora. Extraia o ZIP completo numa pasta gravável e confira o pacote.", "Nexora");
            return e is HttpListenerException ? 2 : 1;
        } finally { server.Close(); }
    }
}
