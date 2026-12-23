// Compiled only by desktop/build.ps1 -Test. The release executable has no
// automation commands, test fixture handling or script evaluation bridge.
using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

internal sealed partial class EditorWindow {
    void InstallTests(CoreWebView2 core) {
        string run = Guid.NewGuid().ToString("N");
        string result = Path.Combine(Rift.Work, "host-"+run+".json");
        string audit = Path.Combine(Rift.Work, "events-"+run+".txt");
        File.WriteAllText(Path.Combine(Rift.Work, "latest-test.txt"),run);
        core.WebMessageReceived += delegate(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
            if (e.Source != entry.AbsoluteUri) return;
            var raw = e.WebMessageAsJson;
            if (raw.StartsWith("{\"qa\":")) File.AppendAllText(audit, raw+"\n");
        };
        core.NavigationCompleted += async delegate(object sender, CoreWebView2NavigationCompletedEventArgs e) {
            try {
                if (!e.IsSuccess) throw new Exception(e.WebErrorStatus.ToString());
                var probe = await core.ExecuteScriptAsync("JSON.stringify({local:window.riftLocal,app:!!document.getElementById('app'),view:typeof chrome.webview,video:typeof VideoDecoder,encode:typeof VideoEncoder,worker:typeof Worker,media:typeof Mediabunny,fs:typeof showSaveFilePicker,title:document.title})");
                File.WriteAllText(Path.Combine(Rift.Work,"probe-"+run+".txt"),probe);
                string script = Path.Combine(Rift.Root, "tests", "host-workflow.js");
                if (!File.Exists(script)) {
                    File.WriteAllText(result, probe);
                    Close();
                    return;
                }
                await core.ExecuteScriptAsync(File.ReadAllText(script, Encoding.UTF8));
                string path = Environment.GetEnvironmentVariable("RIFT_HOST_TEST_MEDIA");
                if (!String.IsNullOrEmpty(path)) {
                    using (var stream = File.OpenRead(path)) {
                        var buf = new byte[768*1024];
                        int n;
                        while ((n = stream.Read(buf,0,buf.Length)) > 0) {
                            await core.ExecuteScriptAsync("window.testChunk('" + Convert.ToBase64String(buf,0,n) + "')");
                        }
                    }
                }
                var cfg = Environment.GetEnvironmentVariable("RIFT_HOST_TEST_CONFIG") ?? "{}";
                await core.ExecuteScriptAsync("window.testStart("+json.Serialize(cfg)+");void 0");
                for (int i=0;i<3600;i++) {
                    await Task.Delay(500);
                    var reply = await core.ExecuteScriptAsync("window.testResult || null");
                    if (reply == "null") continue;
                    foreach (var ext in new[] { "rift", "mp4" }) {
                        var size = await core.ExecuteScriptAsync("window.testSize('"+ext+"')");
                        if (size == "0") continue;
                        using (var output = File.Create(Path.Combine(Rift.Work,"test-"+run+"."+ext))) {
                            int bytes = int.Parse(size);
                            for (int k=0;k<bytes;k+=512*1024) {
                                await core.ExecuteScriptAsync("window.testRead("+k+",'"+ext+"');void 0");
                                string chunk = "null";
                                for (int p=0;p<200;p++) {
                                    chunk = await core.ExecuteScriptAsync("window.testBlock");
                                    if (chunk!="null") break;
                                    await Task.Delay(20);
                                }
                                var arr = Convert.FromBase64String(json.Deserialize<string>(chunk));
                                output.Write(arr,0,arr.Length);
                            }
                            if (output.Length!=bytes) throw new Exception("Test output incomplete");
                        }
                    }
                    File.WriteAllText(result,reply);
                    Close();
                    return;
                }
                throw new TimeoutException("Timed out waiting for the local workflow");
            } catch (Exception ex) { Rift.Fail(ex); Close(); }
        };
    }
}
