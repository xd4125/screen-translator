param(
  [string]$Text,
  [int]$X,
  [int]$Y,
  [int]$Duration = 10000,
  [switch]$ShowClose
)

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

$decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($Text))

$f = New-Object System.Windows.Forms.Form
$f.Text = ''
$f.FormBorderStyle = 'None'
$f.StartPosition = 'Manual'
$f.ShowInTaskbar = $false
$f.TopMost = $true
$f.BackColor = [System.Drawing.Color]::FromArgb(24, 24, 37)

# ── Label ─────────────────────────────────────
$topPad = if ($ShowClose) { 18 } else { 10 }
$l = New-Object System.Windows.Forms.Label
$l.Text = $decoded
$l.ForeColor = [System.Drawing.Color]::FromArgb(220, 220, 240)
$l.Font = New-Object System.Drawing.Font('Microsoft YaHei', 12, [System.Drawing.FontStyle]::Regular)
$l.AutoSize = $true
$l.MaximumSize = New-Object System.Drawing.Size(380, 0)
$l.Padding = New-Object System.Windows.Forms.Padding(14, $topPad, 14, 10)
$l.TextAlign = 'TopLeft'
$f.Controls.Add($l)

# ── Close button (×) only for result popup ────
if ($ShowClose) {
  $btnClose = New-Object System.Windows.Forms.Label
  $btnClose.Text = [char]0xD7
  $btnClose.ForeColor = [System.Drawing.Color]::FromArgb(108, 112, 134)
  $btnClose.Font = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
  $btnClose.AutoSize = $true
  $btnClose.Padding = New-Object System.Windows.Forms.Padding(6, 2, 8, 2)
  $btnClose.Cursor = [System.Windows.Forms.Cursors]::Hand
  $btnClose.Add_Click({ $f.Close() })
  $btnClose.Add_MouseEnter({
    $this.ForeColor = [System.Drawing.Color]::FromArgb(243, 139, 168)
    $this.BackColor = [System.Drawing.Color]::FromArgb(49, 50, 68)
  })
  $btnClose.Add_MouseLeave({
    $this.ForeColor = [System.Drawing.Color]::FromArgb(108, 112, 134)
    $this.BackColor = [System.Drawing.Color]::Transparent
  })
  $f.Controls.Add($btnClose)
}

$f.AutoSize = $true
$f.AutoSizeMode = 'GrowAndShrink'

# ── Position close button after sizing ─────────
if ($ShowClose) {
  $f.Add_Shown({
    $btnClose.Location = New-Object System.Drawing.Point($this.Width - $btnClose.Width - 4, 4)
  })
}

# ── Position: near mouse, keep within screen ───
$scr = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$xPos = $X + 16
$yPos = $Y + 22
if ($xPos + 200 -gt $scr.Right)  { $xPos = $scr.Right - 200 - 10 }
if ($yPos + 100 -gt $scr.Bottom) { $yPos = $Y - 100 - 10 }
if ($xPos -lt $scr.Left) { $xPos = $scr.Left + 10 }
if ($yPos -lt $scr.Top)  { $yPos = $scr.Top + 10 }
$f.Location = New-Object System.Drawing.Point($xPos, $yPos)

# Don't steal focus
$f.Add_Load({
  $WS_EX_NOACTIVATE = 0x08000000
  $GWL_EXSTYLE = -20
  $code = '[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i); [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);'
  $api = Add-Type -MemberDefinition $code -Name "Win32" -PassThru
  $style = $api::GetWindowLong($this.Handle, $GWL_EXSTYLE)
  [void]$api::SetWindowLong($this.Handle, $GWL_EXSTYLE, $style -bor $WS_EX_NOACTIVATE)
})

# ── Rounded corners ────────────────────────────
$f.Add_Shown({
  $hRgn = Add-Type -MemberDefinition @'
    [DllImport("gdi32.dll")] public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int cx, int cy);
    [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);
'@ -Name "Rgn" -PassThru
  $rgn = $hRgn::CreateRoundRectRgn(0, 0, $this.Width + 1, $this.Height + 1, 12, 12)
  [void]$hRgn::SetWindowRgn($this.Handle, $rgn, $true)
})

# ── Rounded border ─────────────────────────────
$f.Add_Paint({
  $g = $this.CreateGraphics()
  $g.SmoothingMode = 'AntiAlias'
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(60, 60, 80), 1)
  $g.DrawArc($pen, 0, 0, 12, 12, 180, 90)
  $g.DrawArc($pen, $this.Width - 13, 0, 12, 12, 270, 90)
  $g.DrawArc($pen, 0, $this.Height - 13, 12, 12, 90, 90)
  $g.DrawArc($pen, $this.Width - 13, $this.Height - 13, 12, 12, 0, 90)
  $g.DrawLine($pen, 6, 0, $this.Width - 7, 0)
  $g.DrawLine($pen, 6, $this.Height - 1, $this.Width - 7, $this.Height - 1)
  $g.DrawLine($pen, 0, 6, 0, $this.Height - 7)
  $g.DrawLine($pen, $this.Width - 1, 6, $this.Width - 1, $this.Height - 7)
  $pen.Dispose()
  $g.Dispose()
})

# ── Auto-close ─────────────────────────────────
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $Duration
$timer.Add_Tick({ $f.Close(); $timer.Dispose() })
$timer.Start()

[void]$f.ShowDialog()
