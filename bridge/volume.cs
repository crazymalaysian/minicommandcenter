// Windows master volume for the default output device (Core Audio), loaded by media.ps1 with Add-Type.
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr n); int UnregisterControlChangeNotify(IntPtr n);
  int GetChannelCount(out uint c); int SetMasterVolumeLevel(float db, ref Guid ctx);
  int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
  int GetMasterVolumeLevel(out float db);
  int GetMasterVolumeLevelScalar(out float level);
  int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx); int SetChannelVolumeLevelScalar(uint ch, float l, ref Guid ctx);
  int GetChannelVolumeLevel(uint ch, out float db); int GetChannelVolumeLevelScalar(uint ch, out float l);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
  int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int EnumAudioEndpoints(int f, int s, out IntPtr d); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

public static class HubVolume {
  // Looked up each time so it follows the default device (speakers -> headphones etc.). Every COM object
  // is released straight away: this runs every second, and waiting for the garbage collector lets them pile up.
  static void With(Action<IAudioEndpointVolume> use) {
    object enumerator = null, endpoint = null; IMMDevice device = null;
    try {
      enumerator = new MMDeviceEnumerator();
      Marshal.ThrowExceptionForHR(((IMMDeviceEnumerator)enumerator).GetDefaultAudioEndpoint(0 /* render */, 1 /* multimedia */, out device));
      var iid = typeof(IAudioEndpointVolume).GUID;
      Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23 /* CLSCTX_ALL */, IntPtr.Zero, out endpoint));
      use((IAudioEndpointVolume)endpoint);
    } finally {
      if (endpoint != null) Marshal.ReleaseComObject(endpoint);
      if (device != null) Marshal.ReleaseComObject(device);
      if (enumerator != null) Marshal.ReleaseComObject(enumerator);
    }
  }
  public static int GetLevel() { float v = 0; With(e => Marshal.ThrowExceptionForHR(e.GetMasterVolumeLevelScalar(out v))); return (int)Math.Round(v * 100); }
  public static void SetLevel(int pct) { var g = Guid.Empty; With(e => Marshal.ThrowExceptionForHR(e.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, ref g))); }
  public static bool GetMute() { bool m = false; With(e => Marshal.ThrowExceptionForHR(e.GetMute(out m))); return m; }
  public static void SetMute(bool m) { var g = Guid.Empty; With(e => Marshal.ThrowExceptionForHR(e.SetMute(m, ref g))); }
}
