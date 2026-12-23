// Windows WebView2 host. Only this local RIFT.html can submit a selected file.
// One worker per job, no HTTP listener, editor-supplied executables or paths.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Rift {
    public static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    public static readonly string Runtime = Path.Combine(Root, "desktop", "runtime");
    public static readonly string Web = Path.Combine(Runtime, "webview");
    public static readonly string Work = Path.Combine(Root, "desktop", ".build");

    [STAThread] static void Main() {
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e) {
            var name = new AssemblyName(e.Name).Name;
            if (name != "Microsoft.Web.WebView2.WinForms" && name != "Microsoft.Web.WebView2.Core")
                return null;
            return Assembly.LoadFrom(Path.Combine(Web, name + ".dll"));
        };
        try {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Start();
        } catch (Exception ex) { Fail(ex); }
    }

    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void Start() {
        if (!Environment.Is64BitOperatingSystem || !File.Exists(Path.Combine(Root, "RIFT.html")))
            throw new InvalidOperationException("请在 RIFT 项目目录中启动 64 位本机版。");
        CoreWebView2Environment.SetLoaderDllFolderPath(Web);
        Application.Run(new EditorWindow());
    }

    public static void Fail(Exception ex) {
#if RIFT_TEST
        Directory.CreateDirectory(Work);
        File.WriteAllText(Path.Combine(Work, "failure.txt"), ex.ToString());
        Environment.ExitCode = 1;
#else
        MessageBox.Show("本机版启动失败，请检查 WebView2 运行时及本机依赖。\n" + ex.Message +
            "\n仍可在浏览器打开 RIFT.html。", "RIFT", MessageBoxButtons.OK, MessageBoxIcon.Error);
#endif
    }
}

internal sealed partial class EditorWindow : Form {
    readonly WebView2 view = new WebView2();
    readonly JavaScriptSerializer json = new JavaScriptSerializer {MaxJsonLength=48*1024*1024, RecursionLimit=20};
    readonly Uri entry = new Uri(Path.Combine(Rift.Root, "RIFT.html"));
    Job job;
    // At most one Blob from the open precision dialog. This name is
    // generated here, never supplied by a project or by a web message.
    string buffer;
    int bufferKey;
    bool complete;
    bool closed;

    public EditorWindow() {
        Text = "RIFT · 本机精细跟踪";
        BackColor = Color.FromArgb(19,20,26);
        ClientSize = new Size(1400,850);
        MinimumSize = new Size(800,600);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        Controls.Add(view);
#if RIFT_TEST
        ShowInTaskbar = false;
        Opacity = 0;
#else
        WindowState = FormWindowState.Maximized;
#endif
        FormClosing += delegate { closed = true; Stop(); DropBuffer(); };
        Load += async delegate {
            try { await OpenEditor(); }
            catch (Exception ex) { Rift.Fail(ex); Close(); }
        };
    }

    async Task OpenEditor() {
        string profile = Path.Combine(Rift.Work, "WebView2");
#if RIFT_TEST
        profile = Path.Combine(Rift.Work, "TestView");
#endif
        var env = await CoreWebView2Environment.CreateAsync(null, profile);
        await view.EnsureCoreWebView2Async(env);
        var core = view.CoreWebView2;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e) {
            if (e.Uri != entry.AbsoluteUri) e.Cancel = true;
            else { Stop(); DropBuffer(); }
        };
        core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
        core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e) {
            e.State = CoreWebView2PermissionState.Deny;
        };
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
            CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs e) {
            Uri uri;
            if (Uri.TryCreate(e.Request.Uri, UriKind.Absolute, out uri) &&
                (uri.Scheme == "http" || uri.Scheme == "https"))
                e.Response = env.CreateWebResourceResponse(null, 403, "Offline", "");
        };
        core.WebMessageReceived += Message;
        await core.AddScriptToExecuteOnDocumentCreatedAsync(
            "Object.defineProperty(window,'riftLocal',{value:1,writable:false});");
#if RIFT_TEST
        InstallTests(core);
#endif
        core.Navigate(entry.AbsoluteUri);
    }

    void Stop() {
        var old = job;
        job = null;
        if (old != null) old.Dispose();
        if (!complete || bufferKey==0) DropBuffer();
    }

    void DropBuffer() {
        if (buffer!=null) {
            try { File.Delete(buffer); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
        buffer = null;
        bufferKey = 0;
        complete = false;
    }

    void Reply(int id, string type, string data) {
        if (!closed) view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {id=id, type=type, data=data}));
    }

    void Message(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        if (closed || e.Source != entry.AbsoluteUri || view.CoreWebView2.Source != entry.AbsoluteUri) return;
        int id = 0;
        try {
            var m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
            if (m == null || !m.ContainsKey("id") || !(m["id"] is int) || !m.ContainsKey("op")) return;
            id = (int)m["id"];
            string op = m["op"] as string;
            if (op=="release" && job==null && id==bufferKey) { DropBuffer(); return; }
            if (op == "begin" || op == "beginAnchor") {
                if (job != null) { Reply(id, "error", "已有分析任务正在进行"); return; }
                int size = (int)m["size"];
                string config = m["config"] as string;
                if (size < 1 || size > 1073741824 || config == null || config.Length > 40*1024*1024)
                    throw new InvalidDataException();
                string path = null;
                if (e.AdditionalObjects != null && e.AdditionalObjects.Count == 1) {
                    var file = e.AdditionalObjects[0] as CoreWebView2File;
                    if (file != null && !String.IsNullOrEmpty(file.Path)) {
                        var info = new FileInfo(file.Path);
                        if (!info.Exists || info.Length != size) throw new InvalidDataException();
                        path = info.FullName;
                    }
                }
                int key = m.ContainsKey("cache") && m["cache"] is int ? (int)m["cache"] : 0;
                bool import = path==null;
                if (import && complete && key>0 && key==bufferKey && buffer!=null &&
                    File.Exists(buffer) && new FileInfo(buffer).Length==size) {
                    import = false;
                    path = buffer;
                } else {
                    DropBuffer();
                    if (import) {
                        bufferKey = key;
                        buffer = Path.Combine(Rift.Work,"jobs",Guid.NewGuid().ToString("N")+".media");
                        path = buffer;
                    }
                }
                job = new Job(id, size, path, config, import, op == "beginAnchor");
                if (import) Reply(id, "more", null);
                else Launch(job);
                return;
            }
            if (job == null || job.Id != id) return;
            if (op == "cancel") { Stop(); return; }
            if (op == "chunk" && job.Import != null) {
                job.Write(m["data"] as string);
                if (job.Import == null) { complete = true; Launch(job); }
                else Reply(id, "more", null);
            }
        } catch (Exception) {
            if (job != null && job.Id == id) Stop();
            if (job == null) DropBuffer();
            Reply(id, "error", "未能读取原片，请检查可用空间、素材和本机组件");
        }
    }

    async void Launch(Job current) {
        int id = current.Id;
        try {
            Reply(id, "running", null);
            var app = await current.Start();
            if (closed || job != current) return;
            // The producer writes a line at a time. Awaiting the UI dispatch
            // before the next read bounds queued native-size alpha payloads.
            string line;
            while ((line = await app.StandardOutput.ReadLineAsync()) != null) {
                if (closed || job != current) return;
                if (line.Length > 40*1024*1024) throw new InvalidDataException();
                if (line.StartsWith("{",StringComparison.Ordinal)) Reply(id, "event", line);
            }
            await Task.Run(delegate { app.WaitForExit(); });
            if (closed || job != current) return;
            if (app.ExitCode != 0) Reply(id, "error", "分析器已停止，原工程未改变。请检查运行库、显存和素材。");
            else Reply(id, "exit", null);
        } catch (Exception) {
            if (!closed && job == current) Reply(id, "error", "无法运行本机分析器，请检查 desktop/runtime。");
        } finally { if (job == current) Stop(); }
    }

    sealed class Job : IDisposable {
        public readonly int Id;
        public FileStream Import;
        readonly string dir, source, config, worker;
        readonly int length;
        Process process;
        public Job(int id, int size, string path, string request, bool import, bool anchor) {
            Id = id;
            length = size;
            config = request;
            worker = anchor ? Path.Combine(Rift.Root, "research", "anchor", "editor.py")
                            : Path.Combine(Rift.Root, "research", "subject", "engine.py");
            dir = Path.Combine(Rift.Work, "jobs", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            source = path;
            if (import) Import = new FileStream(source, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        }
        public void Write(string text) {
            if (String.IsNullOrEmpty(text) || text.Length > 2*1024*1024) throw new InvalidDataException();
            byte[] data = Convert.FromBase64String(text);
            if (data.Length == 0 || data.Length > length - Import.Length) throw new InvalidDataException();
            Import.Write(data, 0, data.Length);
            if (Import.Length == length) { Import.Dispose(); Import = null; }
        }
        public async Task<Process> Start() {
            var info = new ProcessStartInfo {
                FileName=Path.Combine(Rift.Runtime, "python", "python.exe"),
                Arguments="-B -u -X utf8 \"" + worker + "\"",
                WorkingDirectory=dir, UseShellExecute=false, CreateNoWindow=true,
                RedirectStandardInput=true, RedirectStandardOutput=true, RedirectStandardError=true,
                StandardOutputEncoding=Encoding.UTF8, StandardErrorEncoding=Encoding.UTF8
            };
            info.EnvironmentVariables["TEMP"] = dir;
            info.EnvironmentVariables["TMP"] = dir;
            info.EnvironmentVariables["PYTORCH_JIT"] = "0";
            info.EnvironmentVariables["HF_HUB_OFFLINE"] = "1";
            process = Process.Start(info);
            process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
#if RIFT_TEST
                if (e.Data != null) try { File.AppendAllText(Path.Combine(Rift.Work, "worker-test.log"), e.Data+"\n"); } catch { }
#endif
            };
            process.BeginErrorReadLine();
            var json = new JavaScriptSerializer {MaxJsonLength=96*1024*1024};
            string msg = json.Serialize(new {source=source, request=config});
            var input = Encoding.UTF8.GetBytes(msg+"\n");
            await process.StandardInput.BaseStream.WriteAsync(input,0,input.Length);
            process.StandardInput.Close();
            return process;
        }
        public void Dispose() {
            if (Import != null) { Import.Dispose(); Import = null; }
            if (process != null) {
                try { if (!process.HasExited) { process.Kill(); process.WaitForExit(3000); } } catch (InvalidOperationException) {}
                process.Dispose();
            }
            // Only a private directory created for this one job is removed.
            try { Directory.Delete(dir,true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }
}
