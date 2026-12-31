using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace QuickPhrasesOverlay
{
    internal static class NativeMethods
    {
        public const int WM_HOTKEY = 0x0312;
        public const uint MOD_ALT = 0x0001;
        public const uint MOD_CONTROL = 0x0002;
        public const uint KEYEVENTF_KEYUP = 0x0002;
        public const byte VK_CONTROL = 0x11;
        public const byte VK_V = 0x56;

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")]
        public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
        [DllImport("user32.dll")]
        public static extern uint MapVirtualKey(uint uCode, uint uMapType);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int maxCount);
        [DllImport("user32.dll")]
        public static extern bool GetGUIThreadInfo(uint idThread, ref GUITHREADINFO info);

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct GUITHREADINFO
        {
            public int cbSize;
            public uint flags;
            public IntPtr hwndActive;
            public IntPtr hwndFocus;
            public IntPtr hwndCapture;
            public IntPtr hwndMenuOwner;
            public IntPtr hwndMoveSize;
            public IntPtr hwndCaret;
            public RECT rcCaret;
        }

        public static string ForegroundFocusInfo()
        {
            GUITHREADINFO info = new GUITHREADINFO();
            info.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
            if (!GetGUIThreadInfo(0, ref info)) return "gti-failed";
            StringBuilder caption = new StringBuilder(128);
            GetWindowText(info.hwndFocus, caption, caption.Capacity);
            return "active=" + info.hwndActive.ToInt64() + " focus=" + info.hwndFocus.ToInt64() + " caption=" + caption;
        }

        public static void SendPasteShortcut()
        {
            byte controlScan = (byte)MapVirtualKey(VK_CONTROL, 0);
            byte vScan = (byte)MapVirtualKey(VK_V, 0);
            keybd_event(VK_CONTROL, controlScan, 0, UIntPtr.Zero);
            Thread.Sleep(15);
            keybd_event(VK_V, vScan, 0, UIntPtr.Zero);
            Thread.Sleep(15);
            keybd_event(VK_V, vScan, KEYEVENTF_KEYUP, UIntPtr.Zero);
            Thread.Sleep(15);
            keybd_event(VK_CONTROL, controlScan, KEYEVENTF_KEYUP, UIntPtr.Zero);
        }
    }

    internal static class OverlayDiagnostics
    {
        public static void Record(string message)
        {
            string line = DateTime.Now.ToString("HH:mm:ss.fff") + " " + message + Environment.NewLine;
            try
            {
                string path = Path.Combine(PhrasePaths.StateRoot, "quick-phrases-overlay.log");
                File.AppendAllText(path, line, Encoding.UTF8);
            }
            catch (Exception error)
            {
                try
                {
                    string fallback = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "quick-phrases-overlay-error.log");
                    File.AppendAllText(fallback, line + "ERROR " + error.GetType().Name + ": " + error.Message + Environment.NewLine, Encoding.UTF8);
                }
                catch
                {
                }
            }
        }
    }

    internal static class GraphicsHelpers
    {
        public static GraphicsPath RoundedRectangle(Rectangle bounds, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            int diameter = Math.Min(radius * 2, Math.Min(bounds.Width, bounds.Height));
            if (diameter <= 1)
            {
                path.AddRectangle(bounds);
                return path;
            }
            Rectangle arc = new Rectangle(bounds.Location, new Size(diameter, diameter));
            path.AddArc(arc, 180, 90);
            arc.X = bounds.Right - diameter;
            arc.Y = bounds.Top;
            path.AddArc(arc, 270, 90);
            arc.X = bounds.Right - diameter;
            arc.Y = bounds.Bottom - diameter;
            path.AddArc(arc, 0, 90);
            arc.X = bounds.Left;
            arc.Y = bounds.Bottom - diameter;
            path.AddArc(arc, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    internal static class PhrasePaths
    {
        public static string StateRoot
        {
            get
            {
                string fromEnv = Environment.GetEnvironmentVariable("DSH_HOME");
                if (!string.IsNullOrEmpty(fromEnv)) return fromEnv;
                string profile = Environment.GetEnvironmentVariable("USERPROFILE");
                if (string.IsNullOrEmpty(profile)) profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                return Path.Combine(profile, ".dsh");
            }
        }

        public static string PhraseFile
        {
            get { return Path.Combine(StateRoot, "quick-phrases.json"); }
        }

        public static string SettingsFile
        {
            get { return Path.Combine(StateRoot, "quick-phrases-overlay.txt"); }
        }
    }

    internal sealed class PhraseEntry
    {
        public string id { get; set; }
        public string text { get; set; }
        public object createdAt { get; set; }
    }

    internal sealed class PhraseFileModel
    {
        public int version { get; set; }
        public List<PhraseEntry> phrases { get; set; }
    }

    internal static class PhraseLibrary
    {
        public static List<PhraseEntry> ReadPhrases()
        {
            List<PhraseEntry> result = new List<PhraseEntry>();
            try
            {
                string file = PhrasePaths.PhraseFile;
                if (!File.Exists(file)) return result;
                string json = File.ReadAllText(file, Encoding.UTF8);
                JavaScriptSerializer serializer = new JavaScriptSerializer();
                serializer.MaxJsonLength = int.MaxValue;
                PhraseFileModel model = serializer.Deserialize<PhraseFileModel>(json);
                if (model != null && model.phrases != null)
                {
                    foreach (PhraseEntry entry in model.phrases)
                    {
                        if (entry != null && !string.IsNullOrEmpty(entry.text))
                        {
                            result.Add(entry);
                        }
                    }
                }
            }
            catch
            {
                // A half-written or missing file just means the list is empty for this paint.
            }
            return result;
        }

        public static bool Reorder(IList<string> orderedIds)
        {
            if (orderedIds == null) return false;
            string file = PhrasePaths.PhraseFile;
            string lockPath = file + ".lock";
            string tempPath = null;
            bool lockAcquired = false;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                DateTime started = DateTime.UtcNow;
                while (!lockAcquired)
                {
                    try
                    {
                        using (FileStream lockStream = new FileStream(lockPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                        {
                            byte[] marker = Encoding.UTF8.GetBytes(Process.GetCurrentProcess().Id.ToString());
                            lockStream.Write(marker, 0, marker.Length);
                        }
                        lockAcquired = true;
                    }
                    catch (IOException)
                    {
                        try
                        {
                            DateTime written = File.GetLastWriteTimeUtc(lockPath);
                            if ((DateTime.UtcNow - written).TotalMilliseconds > 15000)
                            {
                                File.Delete(lockPath);
                                continue;
                            }
                        }
                        catch
                        {
                        }
                        if ((DateTime.UtcNow - started).TotalMilliseconds > 3000) return false;
                        Thread.Sleep(25);
                    }
                }

                List<PhraseEntry> current = ReadPhrases();
                Dictionary<string, PhraseEntry> byId = new Dictionary<string, PhraseEntry>();
                foreach (PhraseEntry entry in current)
                {
                    if (!string.IsNullOrEmpty(entry.id) && !byId.ContainsKey(entry.id)) byId.Add(entry.id, entry);
                }
                List<PhraseEntry> ordered = new List<PhraseEntry>();
                foreach (string id in orderedIds)
                {
                    PhraseEntry entry;
                    if (id != null && byId.TryGetValue(id, out entry) && !ordered.Contains(entry)) ordered.Add(entry);
                }
                foreach (PhraseEntry entry in current)
                {
                    if (!ordered.Contains(entry)) ordered.Add(entry);
                }

                bool changed = ordered.Count != current.Count;
                if (!changed)
                {
                    for (int index = 0; index < current.Count; index++)
                    {
                        if (!object.ReferenceEquals(current[index], ordered[index]))
                        {
                            changed = true;
                            break;
                        }
                    }
                }
                if (!changed) return true;

                JavaScriptSerializer serializer = new JavaScriptSerializer();
                serializer.MaxJsonLength = int.MaxValue;
                string json = serializer.Serialize(new PhraseFileModel { version = 1, phrases = ordered });
                tempPath = file + "." + Process.GetCurrentProcess().Id + "." + DateTime.UtcNow.Ticks + ".tmp";
                File.WriteAllText(tempPath, json, new UTF8Encoding(false));
                if (File.Exists(file)) File.Replace(tempPath, file, null);
                else File.Move(tempPath, file);
                tempPath = null;
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (tempPath != null)
                {
                    try { File.Delete(tempPath); } catch { }
                }
                if (lockAcquired)
                {
                    try { File.Delete(lockPath); } catch { }
                }
            }
        }
    }

    internal sealed class ClipboardSnapshot
    {
        private string unicodeText;
        private string text;
        private string rtf;
        private string[] files;
        private Image image;

        public static ClipboardSnapshot Capture()
        {
            ClipboardSnapshot snapshot = new ClipboardSnapshot();
            try
            {
                IDataObject data = Clipboard.GetDataObject();
                if (data == null) return snapshot;
                if (data.GetDataPresent(DataFormats.UnicodeText)) snapshot.unicodeText = data.GetData(DataFormats.UnicodeText) as string;
                if (data.GetDataPresent(DataFormats.Text)) snapshot.text = data.GetData(DataFormats.Text) as string;
                if (data.GetDataPresent(DataFormats.Rtf)) snapshot.rtf = data.GetData(DataFormats.Rtf) as string;
                if (data.GetDataPresent(DataFormats.FileDrop)) snapshot.files = data.GetData(DataFormats.FileDrop) as string[];
                if (data.GetDataPresent(DataFormats.Bitmap))
                {
                    Image originalImage = data.GetData(DataFormats.Bitmap) as Image;
                    if (originalImage != null) snapshot.image = new Bitmap(originalImage);
                }
            }
            catch
            {
                // Unavailable clipboard formats simply stay absent from the snapshot.
            }
            return snapshot;
        }

        public bool Restore()
        {
            try
            {
                bool empty = unicodeText == null && text == null && rtf == null && files == null && image == null;
                if (empty)
                {
                    Clipboard.Clear();
                    return true;
                }
                DataObject data = new DataObject();
                if (unicodeText != null) data.SetData(DataFormats.UnicodeText, false, unicodeText);
                if (text != null) data.SetData(DataFormats.Text, false, text);
                if (rtf != null) data.SetData(DataFormats.Rtf, false, rtf);
                if (files != null) data.SetData(DataFormats.FileDrop, false, files);
                if (image != null) data.SetData(DataFormats.Bitmap, false, image);
                Clipboard.SetDataObject(data, true, 10, 120);
                return true;
            }
            catch (Exception ex)
            {
                OverlayForm.LastClipboardRestoreFailure = ex.GetType().Name + ": " + ex.Message;
                return false;
            }
        }
    }

    internal sealed class PhraseRow : Control
    {
        private const int PadX = 9;
        private const int PadY = 6;
        private readonly string phraseText;
        private bool hover;
        private int dropMarker;

        public event EventHandler Activated;

        public string PhraseId { get; set; }
        public string PhraseText { get { return phraseText; } }

        public PhraseRow(string text)
        {
            phraseText = text;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Color.White;
            ForeColor = Color.FromArgb(34, 38, 45);
            Font = new Font("Microsoft YaHei UI", 9F);
            Cursor = Cursors.Hand;
            TabStop = false;
            Margin = new Padding(0, 0, 0, 4);
        }

        public int GetRequiredHeight(int width)
        {
            int textWidth = Math.Max(30, width - PadX * 2);
            Size measured = TextRenderer.MeasureText(phraseText, Font, new Size(textWidth, 4000),
                TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            int height = measured.Height + PadY * 2 + 4;
            if (height < 32) height = 32;
            return height;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Rectangle box = new Rectangle(0, 1, Width - 1, Height - 2);
            using (GraphicsPath path = GraphicsHelpers.RoundedRectangle(box, 6))
            using (SolidBrush fill = new SolidBrush(hover ? Color.FromArgb(238, 243, 255) : Color.White))
            using (Pen pen = new Pen(Color.FromArgb(224, 228, 236)))
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                e.Graphics.FillPath(fill, path);
                e.Graphics.DrawPath(pen, path);
            }
            Rectangle textRect = new Rectangle(PadX, PadY, Width - PadX * 2, Height - PadY * 2);
            TextRenderer.DrawText(e.Graphics, phraseText, Font, textRect, ForeColor,
                TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            if (dropMarker != 0)
            {
                using (Pen marker = new Pen(Color.FromArgb(37, 99, 235), 2))
                {
                    int y = dropMarker == 1 ? 1 : Height - 1;
                    e.Graphics.DrawLine(marker, 4, y, Width - 4, y);
                }
            }
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            hover = true;
            Invalidate();
            base.OnMouseEnter(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            hover = false;
            Invalidate();
            base.OnMouseLeave(e);
        }

        public void SetDropMarker(bool before, bool after)
        {
            int next = before ? 1 : (after ? 2 : 0);
            if (dropMarker == next) return;
            dropMarker = next;
            Invalidate();
        }

        public void TriggerForTest()
        {
            EventHandler handler = Activated;
            if (handler != null) handler(this, EventArgs.Empty);
        }
    }

    internal sealed class OverlayForm : Form
    {
        private const int CollapsedWidth = 96;
        private const int CollapsedHeight = 36;
        private const int ExpandedWidth = 320;
        private const int ExpandedMaxHeight = 440;
        private const int HeaderHeight = 38;
        private const int ListRowWidth = 284;
        private const int HotKeyId = 0x5150;
        private const uint HotKeyModifiers = NativeMethods.MOD_CONTROL | NativeMethods.MOD_ALT;

        private readonly Button pillButton;
        private readonly Panel contentPanel;
        private readonly Label titleLabel;
        private readonly Button collapseButton;
        private readonly FlowLayoutPanel listPanel;
        private readonly ContextMenuStrip exitMenu;

        private bool expanded;
        private bool dragging;
        private bool dragMoved;
        private Point dragReferenceScreen;
        private Point dragStartScreen;
        private PhraseRow phraseDragRow;
        private Point phraseDragStartScreen;
        private bool phraseDragActive;
        private PhraseRow phraseDropTargetRow;
        private bool phraseDropAfter;
        private int anchorRight;
        private int anchorTop;
        private IntPtr targetWindowBeforeExpand = IntPtr.Zero;
        private bool hotKeyRegistered;

        public bool IsExpanded { get { return expanded; } }
        public bool HotKeyRegistered { get { return hotKeyRegistered; } }
        public bool SuppressShortcutForTest { get; set; }
        public static string LastClipboardRestoreFailure { get; set; }

        public bool HasNoActivateStyle
        {
            get
            {
                CreateParams cp = CreateParams;
                return (cp.ExStyle & 0x08000000) != 0;
            }
        }

        public PhraseRow FirstRowForTest
        {
            get
            {
                foreach (Control control in listPanel.Controls)
                {
                    PhraseRow row = control as PhraseRow;
                    if (row != null) return row;
                }
                return null;
            }
        }

        public PhraseRow RowForTest(int index)
        {
            int seen = 0;
            foreach (Control control in listPanel.Controls)
            {
                PhraseRow row = control as PhraseRow;
                if (row == null) continue;
                if (seen == index) return row;
                seen++;
            }
            return null;
        }

        public bool ReorderPhraseForTest(PhraseRow source, PhraseRow target, bool after)
        {
            return ApplyPhraseReorder(source, target, after);
        }

        public OverlayForm()
        {
            Text = "快捷短语";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;
            Font = new Font("Microsoft YaHei UI", 9F);
            BackColor = Color.FromArgb(250, 250, 252);
            ForeColor = Color.FromArgb(31, 35, 41);
            DoubleBuffered = true;
            AutoScaleMode = AutoScaleMode.None;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);

            pillButton = new Button();
            pillButton.Text = "短语";
            pillButton.Font = new Font("Microsoft YaHei UI", 10F, FontStyle.Bold);
            pillButton.ForeColor = Color.White;
            pillButton.BackColor = Color.FromArgb(37, 99, 235);
            pillButton.UseVisualStyleBackColor = false;
            pillButton.FlatStyle = FlatStyle.Flat;
            pillButton.FlatAppearance.BorderSize = 0;
            pillButton.FlatAppearance.MouseOverBackColor = Color.FromArgb(29, 78, 216);
            pillButton.FlatAppearance.MouseDownBackColor = Color.FromArgb(30, 64, 175);
            pillButton.Dock = DockStyle.Fill;
            pillButton.TabStop = false;
            pillButton.Cursor = Cursors.Hand;
            pillButton.MouseDown += OnDragMouseDown;
            pillButton.MouseMove += OnDragMouseMove;
            pillButton.MouseUp += OnDragMouseUp;

            contentPanel = new Panel();
            contentPanel.Dock = DockStyle.Fill;
            contentPanel.BackColor = BackColor;
            contentPanel.Visible = false;

            titleLabel = new Label();
            titleLabel.Text = "快捷短语";
            titleLabel.Font = new Font("Microsoft YaHei UI", 10F, FontStyle.Bold);
            titleLabel.ForeColor = ForeColor;
            titleLabel.BackColor = Color.Transparent;
            titleLabel.AutoSize = false;
            titleLabel.Bounds = new Rectangle(12, 8, 210, 24);
            titleLabel.Cursor = Cursors.SizeAll;
            titleLabel.MouseDown += OnDragMouseDown;
            titleLabel.MouseMove += OnDragMouseMove;
            titleLabel.MouseUp += OnDragMouseUp;

            collapseButton = new Button();
            collapseButton.Text = "收起";
            collapseButton.Font = new Font("Microsoft YaHei UI", 8.5F);
            collapseButton.ForeColor = Color.FromArgb(55, 65, 81);
            collapseButton.BackColor = Color.FromArgb(238, 241, 246);
            collapseButton.UseVisualStyleBackColor = false;
            collapseButton.FlatStyle = FlatStyle.Flat;
            collapseButton.FlatAppearance.BorderSize = 0;
            collapseButton.FlatAppearance.MouseOverBackColor = Color.FromArgb(224, 231, 242);
            collapseButton.FlatAppearance.MouseDownBackColor = Color.FromArgb(212, 221, 235);
            collapseButton.Bounds = new Rectangle(ExpandedWidth - 60, 6, 48, 26);
            collapseButton.TabStop = false;
            collapseButton.Cursor = Cursors.Hand;
            collapseButton.Click += delegate { Collapse(); };

            listPanel = new FlowLayoutPanel();
            listPanel.FlowDirection = FlowDirection.TopDown;
            listPanel.WrapContents = false;
            listPanel.AutoScroll = true;
            listPanel.BackColor = BackColor;
            listPanel.Padding = new Padding(6, 4, 2, 4);
            listPanel.Location = new Point(1, HeaderHeight);
            listPanel.Size = new Size(ExpandedWidth - 2, 200);
            listPanel.MouseDown += OnDragMouseDown;
            listPanel.MouseMove += OnDragMouseMove;
            listPanel.MouseUp += OnDragMouseUp;
            contentPanel.MouseDown += OnDragMouseDown;
            contentPanel.MouseMove += OnDragMouseMove;
            contentPanel.MouseUp += OnDragMouseUp;

            contentPanel.Controls.Add(listPanel);
            contentPanel.Controls.Add(collapseButton);
            contentPanel.Controls.Add(titleLabel);

            exitMenu = new ContextMenuStrip();
            exitMenu.Items.Add("退出").Click += delegate { Close(); };
            ContextMenuStrip = exitMenu;
            pillButton.ContextMenuStrip = exitMenu;
            contentPanel.ContextMenuStrip = exitMenu;

            Controls.Add(contentPanel);
            Controls.Add(pillButton);

            LoadInitialPosition();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x08000000 | 0x00000080; // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
                return cp;
            }
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            hotKeyRegistered = NativeMethods.RegisterHotKey(Handle, HotKeyId, HotKeyModifiers, (uint)Keys.Q);
        }

        protected override void OnHandleDestroyed(EventArgs e)
        {
            if (hotKeyRegistered)
            {
                NativeMethods.UnregisterHotKey(Handle, HotKeyId);
                hotKeyRegistered = false;
            }
            base.OnHandleDestroyed(e);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_HOTKEY && m.WParam.ToInt32() == HotKeyId)
            {
                if (expanded) Collapse(); else Expand();
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (listPanel != null)
            {
                listPanel.Location = new Point(1, HeaderHeight);
                listPanel.Size = new Size(Math.Max(10, ClientSize.Width - 2), Math.Max(10, ClientSize.Height - HeaderHeight - 1));
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen border = new Pen(Color.FromArgb(214, 219, 228)))
            {
                e.Graphics.DrawRectangle(border, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
            }
            if (expanded)
            {
                using (Pen separator = new Pen(Color.FromArgb(230, 233, 240)))
                {
                    e.Graphics.DrawLine(separator, 1, HeaderHeight - 1, ClientSize.Width - 2, HeaderHeight - 1);
                }
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (exitMenu != null) exitMenu.Dispose();
            }
            base.Dispose(disposing);
        }

        private void LoadInitialPosition()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            anchorRight = area.Right;
            anchorTop = area.Top + (area.Height - CollapsedHeight) / 2;

            bool loaded = false;
            try
            {
                if (File.Exists(PhrasePaths.SettingsFile))
                {
                    string[] parts = File.ReadAllText(PhrasePaths.SettingsFile).Split(',');
                    int right;
                    int top;
                    if (parts.Length >= 2 && int.TryParse(parts[0], out right) && int.TryParse(parts[1], out top))
                    {
                        anchorRight = right;
                        anchorTop = top;
                        loaded = true;
                    }
                }
            }
            catch
            {
                loaded = false;
            }

            if (loaded)
            {
                Point probe = new Point(anchorRight - 4, anchorTop + 4);
                bool visible = false;
                foreach (Screen screen in Screen.AllScreens)
                {
                    if (screen.WorkingArea.Contains(probe))
                    {
                        visible = true;
                        break;
                    }
                }
                if (!visible)
                {
                    anchorRight = area.Right;
                    anchorTop = area.Top + (area.Height - CollapsedHeight) / 2;
                }
            }

            ApplyCollapsedPlacement();
        }

        private void ApplyCollapsedPlacement()
        {
            Rectangle area = Screen.FromPoint(new Point(anchorRight - 4, anchorTop + 4)).WorkingArea;
            int left = anchorRight - CollapsedWidth;
            if (left < area.Left) left = area.Left;
            if (left + CollapsedWidth > area.Right) left = area.Right - CollapsedWidth;
            int top = anchorTop;
            if (top < area.Top) top = area.Top;
            if (top + CollapsedHeight > area.Bottom) top = area.Bottom - CollapsedHeight;
            Bounds = new Rectangle(left, top, CollapsedWidth, CollapsedHeight);
        }

        private void SavePosition()
        {
            try
            {
                Directory.CreateDirectory(PhrasePaths.StateRoot);
                File.WriteAllText(PhrasePaths.SettingsFile, anchorRight.ToString() + "," + anchorTop.ToString(), Encoding.UTF8);
            }
            catch
            {
                // Position persistence is a convenience; a failed write must not break inserting.
            }
        }

        private void OnDragMouseDown(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            dragging = true;
            dragMoved = false;
            dragReferenceScreen = Cursor.Position;
            dragStartScreen = dragReferenceScreen;
            Control source = sender as Control;
            if (source != null) source.Capture = true;
            OverlayDiagnostics.Record("drag-down cursor=" + dragReferenceScreen.X + "," + dragReferenceScreen.Y +
                " bounds=" + Left + "," + Top + " " + Width + "x" + Height);
        }

        private void OnDragMouseMove(object sender, MouseEventArgs e)
        {
            if (!dragging) return;
            Point current = Cursor.Position;
            if (!dragMoved)
            {
                Size dragSize = SystemInformation.DragSize;
                if (Math.Abs(current.X - dragStartScreen.X) >= dragSize.Width ||
                    Math.Abs(current.Y - dragStartScreen.Y) >= dragSize.Height)
                {
                    dragMoved = true;
                }
            }
            Point proposed = new Point(Left + current.X - dragReferenceScreen.X, Top + current.Y - dragReferenceScreen.Y);
            Rectangle area = Screen.FromPoint(current).WorkingArea;
            int left = Math.Min(Math.Max(proposed.X, area.Left), Math.Max(area.Left, area.Right - Width));
            int top = Math.Min(Math.Max(proposed.Y, area.Top), Math.Max(area.Top, area.Bottom - Height));
            Location = new Point(left, top);
            dragReferenceScreen = current;
            if (dragMoved)
            {
                OverlayDiagnostics.Record("drag-move cursor=" + current.X + "," + current.Y + " left=" + left + " top=" + top);
            }
        }

        private void OnDragMouseUp(object sender, MouseEventArgs e)
        {
            if (!dragging) return;
            dragging = false;
            Control source = sender as Control;
            if (source != null) source.Capture = false;
            OverlayDiagnostics.Record("drag-up moved=" + dragMoved + " fromPill=" + (source == pillButton) +
                " bounds=" + Left + "," + Top + " " + Width + "x" + Height +
                " cursor=" + Cursor.Position.X + "," + Cursor.Position.Y);
            if (!dragMoved)
            {
                if (source == pillButton) Expand();
                return;
            }

            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            int top = Math.Min(Math.Max(Top, area.Top), Math.Max(area.Top, area.Bottom - CollapsedHeight));
            int left = Math.Abs(Left - area.Left) <= Math.Abs(area.Right - Right)
                ? area.Left
                : area.Right - CollapsedWidth;
            anchorRight = left + CollapsedWidth;
            anchorTop = top;
            if (expanded) Collapse();
            else ApplyCollapsedPlacement();
            OverlayDiagnostics.Record("drag-up-applied anchor=" + anchorRight + "," + anchorTop +
                " bounds=" + Left + "," + Top + " " + Width + "x" + Height + " expanded=" + expanded);
            SavePosition();
        }

        private void OnPhraseRowMouseDown(object sender, MouseEventArgs e)
        {
            PhraseRow row = sender as PhraseRow;
            if (row == null || e.Button != MouseButtons.Left) return;
            phraseDragRow = row;
            phraseDragStartScreen = Cursor.Position;
            phraseDragActive = false;
            phraseDropTargetRow = null;
            phraseDropAfter = false;
            row.Capture = true;
            OverlayDiagnostics.Record("phrase-drag-down id=" + row.PhraseId + " cursor=" + Cursor.Position.X + "," + Cursor.Position.Y);
        }

        private void OnPhraseRowMouseMove(object sender, MouseEventArgs e)
        {
            PhraseRow row = sender as PhraseRow;
            if (row == null || phraseDragRow != row) return;
            if (!phraseDragActive)
            {
                Point current = Cursor.Position;
                Size dragSize = SystemInformation.DragSize;
                if (Math.Abs(current.X - phraseDragStartScreen.X) < dragSize.Width &&
                    Math.Abs(current.Y - phraseDragStartScreen.Y) < dragSize.Height) return;
                phraseDragActive = true;
                OverlayDiagnostics.Record("phrase-drag-start cursor=" + current.X + "," + current.Y);
            }
            UpdatePhraseDropTarget();
        }

        private void OnPhraseRowMouseUp(object sender, MouseEventArgs e)
        {
            PhraseRow row = sender as PhraseRow;
            if (row == null || e.Button != MouseButtons.Left) return;
            row.Capture = false;
            PhraseRow source = phraseDragRow;
            PhraseRow target = phraseDropTargetRow;
            bool after = phraseDropAfter;
            bool wasDragging = phraseDragActive;
            OverlayDiagnostics.Record("phrase-drag-up active=" + wasDragging + " target=" +
                (target == null ? "(none)" : target.PhraseId) + " after=" + after + " clickInside=" + row.ClientRectangle.Contains(e.Location));
            ClearPhraseDragState();
            if (wasDragging)
            {
                if (source != null && target != null && source != target) ApplyPhraseReorder(source, target, after);
                return;
            }
            if (row.ClientRectangle.Contains(e.Location)) row.TriggerForTest();
        }

        private void ClearPhraseDragState()
        {
            if (phraseDropTargetRow != null) phraseDropTargetRow.SetDropMarker(false, false);
            phraseDropTargetRow = null;
            phraseDropAfter = false;
            phraseDragRow = null;
            phraseDragActive = false;
            phraseDragStartScreen = Point.Empty;
        }

        private void UpdatePhraseDropTarget()
        {
            PhraseRow previousTarget = phraseDropTargetRow;
            bool previousAfter = phraseDropAfter;
            phraseDropTargetRow = null;
            phraseDropAfter = false;
            Point screenPoint = Cursor.Position;
            Point localPoint = listPanel.PointToClient(screenPoint);
            if (listPanel.ClientRectangle.Contains(localPoint))
            {
                foreach (Control control in listPanel.Controls)
                {
                    PhraseRow candidate = control as PhraseRow;
                    if (candidate == null) continue;
                    Rectangle screenBounds = candidate.RectangleToScreen(candidate.ClientRectangle);
                    if (screenPoint.Y < screenBounds.Top + screenBounds.Height / 2)
                    {
                        phraseDropTargetRow = candidate;
                        phraseDropAfter = false;
                        break;
                    }
                    phraseDropTargetRow = candidate;
                    phraseDropAfter = true;
                }
            }
            if (previousTarget != null && (previousTarget != phraseDropTargetRow || previousAfter != phraseDropAfter))
            {
                previousTarget.SetDropMarker(false, false);
            }
            if (phraseDropTargetRow != null) phraseDropTargetRow.SetDropMarker(!phraseDropAfter, phraseDropAfter);
            OverlayDiagnostics.Record("phrase-drop-target id=" + (phraseDropTargetRow == null ? "(none)" : phraseDropTargetRow.PhraseId) +
                " after=" + phraseDropAfter + " cursor=" + screenPoint.X + "," + screenPoint.Y);
        }

        private bool ApplyPhraseReorder(PhraseRow source, PhraseRow target, bool after)
        {
            if (source == null || target == null || source == target) return false;
            List<PhraseRow> rows = new List<PhraseRow>();
            foreach (Control control in listPanel.Controls)
            {
                PhraseRow candidate = control as PhraseRow;
                if (candidate != null) rows.Add(candidate);
            }
            if (!rows.Contains(source) || !rows.Contains(target)) return false;
            rows.Remove(source);
            int targetIndex = rows.IndexOf(target);
            if (targetIndex < 0) return false;
            rows.Insert(targetIndex + (after ? 1 : 0), source);
            List<string> ids = new List<string>();
            foreach (PhraseRow row in rows)
            {
                if (string.IsNullOrEmpty(row.PhraseId)) return false;
                ids.Add(row.PhraseId);
            }
            if (!PhraseLibrary.Reorder(ids))
            {
                OverlayDiagnostics.Record("phrase-reorder-save-failed");
                return false;
            }
            FillList(PhraseLibrary.ReadPhrases());
            OverlayDiagnostics.Record("phrase-reorder-saved source=" + source.PhraseId + " target=" + target.PhraseId + " after=" + after);
            return true;
        }

        public void Expand()
        {
            if (expanded) return;
            OverlayDiagnostics.Record("expand-enter anchor=" + anchorRight + "," + anchorTop +
                " bounds=" + Left + "," + Top + " " + Width + "x" + Height);
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            if (foreground != IntPtr.Zero && foreground != Handle) targetWindowBeforeExpand = foreground;

            expanded = true;
            pillButton.Visible = false;
            contentPanel.Visible = true;

            FillList(PhraseLibrary.ReadPhrases());
            int height = CalculateExpandedHeight();

            Rectangle area = Screen.FromPoint(new Point(anchorRight - 4, anchorTop + 4)).WorkingArea;
            int left = anchorRight - ExpandedWidth;
            if (left < area.Left) left = area.Left;
            if (left + ExpandedWidth > area.Right) left = area.Right - ExpandedWidth;

            int top = anchorTop - (height - CollapsedHeight) / 2;
            if (top < area.Top) top = area.Top;
            if (top + height > area.Bottom) top = area.Bottom - height;
            if (top < area.Top) top = area.Top;

            Bounds = new Rectangle(left, top, ExpandedWidth, height);
            listPanel.Size = new Size(Math.Max(10, ClientSize.Width - 2), Math.Max(10, ClientSize.Height - HeaderHeight - 1));
            listPanel.PerformLayout();
            contentPanel.Invalidate(true);
            OverlayDiagnostics.Record("expand-applied top=" + top + " height=" + height + " bounds=" + Bounds);
        }

        public void Collapse()
        {
            if (!expanded) return;
            OverlayDiagnostics.Record("collapse-enter bounds=" + Bounds + " anchorTop=" + anchorTop);
            expanded = false;
            contentPanel.Visible = false;
            pillButton.Visible = true;
            ApplyCollapsedPlacement();
            Invalidate();
            OverlayDiagnostics.Record("collapse-applied bounds=" + Bounds);
        }

        private int CalculateExpandedHeight()
        {
            int contentHeight = listPanel.Padding.Top + listPanel.Padding.Bottom;
            foreach (Control control in listPanel.Controls)
            {
                contentHeight += control.Height + control.Margin.Top + control.Margin.Bottom;
            }
            int height = HeaderHeight + contentHeight + 10;
            if (height > ExpandedMaxHeight) height = ExpandedMaxHeight;
            if (height < 110) height = 110;
            return height;
        }

        private void FillList(List<PhraseEntry> phrases)
        {
            listPanel.SuspendLayout();
            while (listPanel.Controls.Count > 0)
            {
                Control old = listPanel.Controls[0];
                listPanel.Controls.RemoveAt(0);
                old.Dispose();
            }

            if (phrases.Count == 0)
            {
                Label empty = new Label();
                empty.Text = "还没有短语";
                empty.Font = new Font("Microsoft YaHei UI", 9F);
                empty.ForeColor = Color.FromArgb(120, 126, 138);
                empty.BackColor = Color.Transparent;
                empty.AutoSize = false;
                empty.Width = ListRowWidth;
                empty.Height = 30;
                empty.TextAlign = ContentAlignment.MiddleCenter;
                empty.Margin = new Padding(0);
                listPanel.Controls.Add(empty);
            }
            else
            {
                foreach (PhraseEntry entry in phrases)
                {
                    string phraseText = entry.text;
                    PhraseRow row = new PhraseRow(phraseText);
                    row.PhraseId = entry.id;
                    row.Width = ListRowWidth;
                    row.Height = row.GetRequiredHeight(ListRowWidth);
                    row.Activated += delegate { InsertPhrase(phraseText); };
                    row.MouseDown += OnPhraseRowMouseDown;
                    row.MouseMove += OnPhraseRowMouseMove;
                    row.MouseUp += OnPhraseRowMouseUp;
                    listPanel.Controls.Add(row);
                }
            }
            listPanel.ResumeLayout(true);
        }

        private void InsertPhrase(string text)
        {
            if (string.IsNullOrEmpty(text)) return;

            Stopwatch clock = Stopwatch.StartNew();
            IntPtr foreground = NativeMethods.GetForegroundWindow();
            OverlayDiagnostics.Record("insert-enter fg=" + foreground.ToInt64() + " overlay=" + Handle.ToInt64() + " expanded=" + expanded);
            if (foreground == Handle && targetWindowBeforeExpand != IntPtr.Zero)
            {
                bool restored = NativeMethods.SetForegroundWindow(targetWindowBeforeExpand);
                OverlayDiagnostics.Record("restore-foreground ok=" + restored + " target=" + targetWindowBeforeExpand.ToInt64() +
                    " fg=" + NativeMethods.GetForegroundWindow().ToInt64());
            }

            ClipboardSnapshot previousClipboard = ClipboardSnapshot.Capture();

            try
            {
                Clipboard.SetDataObject(text, true, 10, 120);
            }
            catch
            {
                OverlayDiagnostics.Record("clipboard-set-failed");
                return;
            }
            OverlayDiagnostics.Record("clipboard-set ms=" + clock.ElapsedMilliseconds);

            if (expanded) Collapse();
            if (!SuppressShortcutForTest)
            {
                IntPtr beforeSend = NativeMethods.GetForegroundWindow();
                OverlayDiagnostics.Record("before-paste " + NativeMethods.ForegroundFocusInfo());
                NativeMethods.SendPasteShortcut();
                IntPtr afterSend = NativeMethods.GetForegroundWindow();
                OverlayDiagnostics.Record("paste-shortcut fgBefore=" + beforeSend.ToInt64() + " fgAfter=" + afterSend.ToInt64() +
                    " ms=" + clock.ElapsedMilliseconds);
                OverlayDiagnostics.Record("after-paste " + NativeMethods.ForegroundFocusInfo());
            }

            System.Windows.Forms.Timer restoreTimer = new System.Windows.Forms.Timer();
            restoreTimer.Interval = 500;
            restoreTimer.Tick += delegate(object sender, EventArgs e)
            {
                System.Windows.Forms.Timer timer = (System.Windows.Forms.Timer)sender;
                timer.Stop();
                timer.Dispose();
                previousClipboard.Restore();
                OverlayDiagnostics.Record("restore-done ms=" + clock.ElapsedMilliseconds);
            };
            restoreTimer.Start();
        }
    }

    internal static class SelfTestRunner
    {
        public static bool Run(string reportPath)
        {
            List<string> lines = new List<string>();
            int failures = 0;
            Action<string, bool> check = delegate(string name, bool ok)
            {
                lines.Add((ok ? "ok   " : "FAIL ") + name);
                if (!ok) failures++;
            };

            string tempRoot = Path.Combine(Path.GetTempPath(), "quick-phrases-overlay-selftest-" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(tempRoot);
            }
            catch
            {
                tempRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "selftest-work-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(tempRoot);
            }
            string originalHome = Environment.GetEnvironmentVariable("DSH_HOME");
            ClipboardSnapshot originalClipboard = null;
            Form targetForm = null;
            OverlayForm overlay = null;

            try
            {
                Directory.CreateDirectory(tempRoot);
                Environment.SetEnvironmentVariable("DSH_HOME", tempRoot);
                string phrase = "测试短语：QUICK_PHRASE_OVERLAY_OK";
                string phraseSecond = "第二条短语";
                string phraseThird = "第三条短语";
                string json = "{\"version\":1,\"phrases\":[" +
                    "{\"id\":\"test-1\",\"text\":\"" + phrase + "\",\"createdAt\":1766400000000}," +
                    "{\"id\":\"test-2\",\"text\":\"" + phraseSecond + "\",\"createdAt\":1766400000001}," +
                    "{\"id\":\"test-3\",\"text\":\"" + phraseThird + "\",\"createdAt\":1766400000002}]}";
                File.WriteAllText(Path.Combine(tempRoot, "quick-phrases.json"), json, new UTF8Encoding(false));

                try { originalClipboard = ClipboardSnapshot.Capture(); } catch { originalClipboard = null; }
                try { Clipboard.SetText("OLD_CLIP_MARKER"); } catch { }

                targetForm = new Form();
                targetForm.Text = "quick-phrases-overlay-selftest";
                targetForm.StartPosition = FormStartPosition.Manual;
                targetForm.Location = new Point(80, 80);
                targetForm.Size = new Size(520, 260);
                TextBox textBox = new TextBox();
                textBox.Multiline = true;
                textBox.Dock = DockStyle.Fill;
                textBox.Font = new Font("Microsoft YaHei UI", 11F);
                textBox.Text = "";
                targetForm.Controls.Add(textBox);
                targetForm.Show();
                Application.DoEvents();

                IntPtr foregroundBefore = NativeMethods.GetForegroundWindow();
                lines.Add("info: foregroundBefore=" + foregroundBefore.ToInt64() + " target=" + targetForm.Handle.ToInt64() + " (selftest 不强制切前台，也不发送真实 Ctrl+V)");

                overlay = new OverlayForm();
                overlay.SuppressShortcutForTest = true;
                overlay.Show();
                Application.DoEvents();
                IntPtr foregroundAfterShow = NativeMethods.GetForegroundWindow();
                lines.Add("info: afterShowForeground=" + foregroundAfterShow.ToInt64() + " overlayHandle=" + overlay.Handle.ToInt64());
                lines.Add("info: hotkeyRegistered=" + overlay.HotKeyRegistered);
                check("悬浮条显示后前台窗口未变成悬浮窗（不抢焦点）", foregroundAfterShow != overlay.Handle);
                check("悬浮条带 WS_EX_NOACTIVATE 样式", overlay.HasNoActivateStyle);
                check("悬浮条初始为收起状态", !overlay.IsExpanded);

                overlay.Expand();
                Application.DoEvents();
                check("点击短语条后展开", overlay.IsExpanded);
                check("悬浮窗置顶属性", overlay.TopMost && overlay.Visible);
                IntPtr foregroundAfterExpand = NativeMethods.GetForegroundWindow();
                lines.Add("info: afterExpandForeground=" + foregroundAfterExpand.ToInt64());
                check("展开后前台窗口未变成悬浮窗", foregroundAfterExpand != overlay.Handle);

                bool reorderReady = overlay.RowForTest(0) != null && overlay.RowForTest(1) != null && overlay.RowForTest(2) != null;
                check("展开后能看到三条短语条目", reorderReady);
                if (reorderReady)
                {
                    bool movedToEnd = overlay.ReorderPhraseForTest(overlay.RowForTest(0), overlay.RowForTest(2), true);
                    List<PhraseEntry> afterMove = PhraseLibrary.ReadPhrases();
                    check("拖到末尾后顺序写回短语库", movedToEnd && afterMove.Count == 3 &&
                        afterMove[0].text == phraseSecond && afterMove[1].text == phraseThird && afterMove[2].text == phrase);
                    check("拖动排序后界面顺序同步", overlay.RowForTest(0) != null && overlay.RowForTest(0).PhraseText == phraseSecond);
                    string rawAfterMove = File.ReadAllText(Path.Combine(tempRoot, "quick-phrases.json"), new UTF8Encoding(false));
                    check("拖动排序保留原始时间字段", rawAfterMove.Contains("\"createdAt\":1766400000000") &&
                        rawAfterMove.Contains("\"createdAt\":1766400000002"));
                    bool movedBack = overlay.ReorderPhraseForTest(overlay.RowForTest(2), overlay.RowForTest(0), false);
                    List<PhraseEntry> restoredOrder = PhraseLibrary.ReadPhrases();
                    check("拖回首位后顺序恢复", movedBack && restoredOrder.Count == 3 && restoredOrder[0].text == phrase &&
                        restoredOrder[2].text == phraseThird && overlay.RowForTest(0) != null && overlay.RowForTest(0).PhraseText == phrase);
                }

                PhraseRow row = overlay.FirstRowForTest;
                check("展开后能看到短语条目", row != null);
                if (row != null)
                {
                    row.TriggerForTest();
                    Application.DoEvents();

                    bool clipboardReady = false;
                    DateTime deadline = DateTime.UtcNow.AddMilliseconds(1000);
                    while (DateTime.UtcNow < deadline)
                    {
                        Application.DoEvents();
                        try
                        {
                            if (Clipboard.ContainsText() && Clipboard.GetText() == phrase) { clipboardReady = true; break; }
                        }
                        catch
                        {
                        }
                        Thread.Sleep(10);
                    }
                    check("点短语后剪贴板放入短语原文", clipboardReady);
                    check("点短语后悬浮窗收起", !overlay.IsExpanded);
                    check("点短语后前台窗口仍未变成悬浮窗", NativeMethods.GetForegroundWindow() != overlay.Handle);

                    textBox.Paste();
                    check("接收方粘贴得到短语原文", textBox.Text == phrase);
                }

                DateTime clipboardDeadline = DateTime.UtcNow.AddMilliseconds(2500);
                bool restored = false;
                while (DateTime.UtcNow < clipboardDeadline)
                {
                    Application.DoEvents();
                    try
                    {
                        if (Clipboard.ContainsText() && Clipboard.GetText() == "OLD_CLIP_MARKER")
                        {
                            restored = true;
                            break;
                        }
                    }
                    catch
                    {
                    }
                    Thread.Sleep(20);
                }
                check("粘贴后恢复原来的剪贴板文本", restored);
                try { lines.Add("info: clipboardAfter=" + (Clipboard.ContainsText() ? Clipboard.GetText() : "(not text)") + " restoreError=" + (OverlayForm.LastClipboardRestoreFailure ?? "(none)")); } catch { }
            }
            catch (Exception ex)
            {
                failures++;
                lines.Add("FAIL exception: " + ex.ToString().Replace("\r", " ").Replace("\n", " | "));
            }
            finally
            {
                try { if (overlay != null) overlay.Close(); } catch { }
                try { if (targetForm != null) targetForm.Close(); } catch { }
                try
                {
                    if (originalClipboard != null) originalClipboard.Restore();
                    else Clipboard.Clear();
                }
                catch { }
                try { Environment.SetEnvironmentVariable("DSH_HOME", originalHome); } catch { }
                try { Directory.Delete(tempRoot, true); } catch { }
            }

            lines.Add(failures == 0 ? "ALL PASS" : ("FAILURES: " + failures));
            try
            {
                string directory = Path.GetDirectoryName(Path.GetFullPath(reportPath));
                if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
                File.WriteAllText(reportPath, string.Join("\r\n", lines.ToArray()) + "\r\n", new UTF8Encoding(false));
            }
            catch
            {
            }
            return failures == 0;
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length > 0 && string.Equals(args[0], "--selftest", StringComparison.OrdinalIgnoreCase))
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                string report = args.Length > 1 ? args[1] : Path.Combine(Path.GetTempPath(), "quick-phrases-overlay-selftest.txt");
                return SelfTestRunner.Run(report) ? 0 : 1;
            }

            bool isOnlyInstance;
            using (Mutex mutex = new Mutex(true, "Local\\QuickPhrasesOverlaySingleInstance", out isOnlyInstance))
            {
                if (!isOnlyInstance) return 0;
                OverlayDiagnostics.Record("process-start home=" + PhrasePaths.StateRoot +
                    " dshHome=" + Environment.GetEnvironmentVariable("DSH_HOME"));
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new OverlayForm());
            }
            return 0;
        }
    }
}
