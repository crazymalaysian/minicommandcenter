// Windows media controls and master volume for the hub, as a small compiled program (built by
// scripts/build-bridge.js together with volume.cs). It speaks the same protocol as media.ps1, which
// stays as the fallback: JSON state lines on stdout, one command per line on stdin
// (toggle|play|pause|next|prev|shuffle|repeat|mute|volume N).
using System;
using System.Collections.Concurrent;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage.Streams;

static class Bridge {
  static readonly BlockingCollection<string> Commands = new BlockingCollection<string>();

  // WinRT calls can hang when a player misbehaves, so never wait more than 3 seconds for one.
  static T Await<T>(Windows.Foundation.IAsyncOperation<T> op) {
    var done = new ManualResetEventSlim();
    op.Completed = (o, status) => done.Set();
    if (!done.Wait(3000)) { try { op.Cancel(); } catch { } return default(T); }
    return op.GetResults();
  }

  static string Quote(string s) {
    var b = new StringBuilder("\"");
    foreach (char c in s ?? "") {
      if (c == '"') b.Append("\\\""); else if (c == '\\') b.Append("\\\\");
      else if (c < 32) b.Append("\\u" + ((int)c).ToString("x4")); else b.Append(c);
    }
    return b.Append('"').ToString();
  }
  static string Num(double v) { return v.ToString("0.###", CultureInfo.InvariantCulture); }

  static string GetArt(GlobalSystemMediaTransportControlsSessionMediaProperties props) {
    try {
      if (props.Thumbnail == null) return "";
      var ras = Await(props.Thumbnail.OpenReadAsync());
      if (ras == null) return "";
      using (var reader = new DataReader(ras.GetInputStreamAt(0))) {
        uint n = Await(reader.LoadAsync((uint)ras.Size));
        var bytes = new byte[n];
        reader.ReadBytes(bytes);
        if (bytes.Length == 0) return "";
        string type = bytes.Length > 1 && bytes[0] == 0xFF && bytes[1] == 0xD8 ? "image/jpeg" : "image/png";
        return "data:" + type + ";base64," + Convert.ToBase64String(bytes);
      }
    } catch { return ""; }
  }

  static void Run(GlobalSystemMediaTransportControlsSessionManager mgr, string c) {
    Match(c);
    var s = mgr.GetCurrentSession();
    if (s == null) return;
    switch (c) {
      case "toggle": Await(s.TryTogglePlayPauseAsync()); break;
      case "play": Await(s.TryPlayAsync()); break;
      case "pause": Await(s.TryPauseAsync()); break;
      case "next": Await(s.TrySkipNextAsync()); break;
      case "prev": Await(s.TrySkipPreviousAsync()); break;
      case "shuffle": Await(s.TryChangeShuffleActiveAsync(!(s.GetPlaybackInfo().IsShuffleActive ?? false))); break;
      case "repeat": { // off -> all -> one -> off, like most players
        var mode = s.GetPlaybackInfo().AutoRepeatMode;
        var next = mode == MediaPlaybackAutoRepeatMode.List ? MediaPlaybackAutoRepeatMode.Track
          : mode == MediaPlaybackAutoRepeatMode.Track ? MediaPlaybackAutoRepeatMode.None : MediaPlaybackAutoRepeatMode.List;
        Await(s.TryChangeAutoRepeatModeAsync(next));
        break;
      }
    }
  }

  // Volume works with or without a player.
  static void Match(string c) {
    try {
      if (c.StartsWith("volume ")) { // like Windows' own slider, moving it also unmutes
        int level; if (int.TryParse(c.Substring(7), out level)) { HubVolume.SetLevel(level); if (HubVolume.GetMute()) HubVolume.SetMute(false); }
      } else if (c == "mute") HubVolume.SetMute(!HubVolume.GetMute());
    } catch { }
  }

  static void Main() {
    var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
    var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    new Thread(() => {
      string line;
      while ((line = stdin.ReadLine()) != null) Commands.Add(line.Trim());
      Environment.Exit(0); // parent closed stdin
    }) { IsBackground = true }.Start();

    GlobalSystemMediaTransportControlsSessionManager mgr = Await(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
    string lastKey = null, lastLine = null, art = ""; int artTries = 0, polls = 0;

    while (true) {
      string cmd;
      // Wake at once for a command, otherwise poll once a second.
      bool got = Commands.TryTake(out cmd, 1000);
      if (got) {
        try { Run(mgr, cmd); } catch { }
        Thread.Sleep(150); // let the player update before we read it back
      }

      // Each poll creates Windows objects that hold native memory (the cover art among it). .NET only frees them
      // when it collects, which a program this small rarely does on its own, so ask every few seconds.
      if (++polls % 10 == 0) { GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect(); }

      string app = "", title = "", artist = "", status = "None", error = null, artOut = null;
      double pos = 0, end = 0; long updated = 0;
      string shuffle = "null", repeat = "null";
      try {
        var s = mgr.GetCurrentSession();
        if (s != null) {
          var p = Await(s.TryGetMediaPropertiesAsync());
          var t = s.GetTimelineProperties();
          var info = s.GetPlaybackInfo();
          app = s.SourceAppUserModelId; status = info.PlaybackStatus.ToString();
          // null when the player doesn't support it, so the hub can hide the button
          if (info.Controls.IsShuffleEnabled) shuffle = (info.IsShuffleActive ?? false) ? "true" : "false";
          if (info.Controls.IsRepeatEnabled) repeat = Quote(info.AutoRepeatMode.ToString());
          pos = Math.Round(t.Position.TotalSeconds, 1); end = Math.Round(t.EndTime.TotalSeconds, 1);
          updated = t.LastUpdatedTime.ToUnixTimeMilliseconds();
          if (p != null) {
            title = p.Title; artist = p.Artist;
            string key = app + "|" + title + "|" + artist;
            if (key != lastKey) { art = GetArt(p); lastKey = key; artOut = art; artTries = 0; }
            else if (art.Length == 0 && artTries < 10) { // players often publish the title before the cover
              artTries++; art = GetArt(p); if (art.Length > 0) artOut = art;
            }
          }
        } else if (lastKey != null) { lastKey = null; artOut = ""; art = ""; }
      } catch (Exception e) { error = e.Message; }

      string volume = "null"; bool muted = false;
      try { volume = HubVolume.GetLevel().ToString(CultureInfo.InvariantCulture); muted = HubVolume.GetMute(); } catch { }

      var body = "\"app\":" + Quote(app) + ",\"title\":" + Quote(title) + ",\"artist\":" + Quote(artist) + ",\"status\":" + Quote(status)
        + ",\"pos\":" + Num(pos) + ",\"end\":" + Num(end) + ",\"updated\":" + updated.ToString(CultureInfo.InvariantCulture)
        + ",\"shuffle\":" + shuffle + ",\"repeat\":" + repeat + ",\"volume\":" + volume + ",\"muted\":" + (muted ? "true" : "false")
        + (error != null ? ",\"error\":" + Quote(error) : "");
      if (body != lastLine || artOut != null) { // only when something changed
        lastLine = body;
        stdout.WriteLine("{" + body + (artOut != null ? ",\"art\":" + Quote(artOut) : "") + "}");
      }
    }
  }
}
