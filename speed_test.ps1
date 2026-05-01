#Requires -Version 5.1
<#
.SYNOPSIS
    Tests internet download speed and latency.
.DESCRIPTION
    Downloads a test file from public CDNs to measure download speed.
    Also measures ping latency to 8.8.8.8. For upload speed, install
    the official Speedtest CLI: https://www.speedtest.net/apps/cli
#>

function Format-Speed([double]$BitsPerSec) {
    if ($BitsPerSec -ge 1e9) { return "{0:F2} Gbps" -f ($BitsPerSec / 1e9) }
    if ($BitsPerSec -ge 1e6) { return "{0:F2} Mbps" -f ($BitsPerSec / 1e6) }
    if ($BitsPerSec -ge 1e3) { return "{0:F2} Kbps" -f ($BitsPerSec / 1e3) }
    return "{0:F0} bps" -f $BitsPerSec
}

function Test-SpeedtestCLI {
    $exe = Get-Command speedtest -ErrorAction SilentlyContinue
    if (-not $exe) { return $false }
    Write-Host "Using Speedtest CLI (Ookla)..." -ForegroundColor Cyan
    & speedtest
    return $true
}

function Measure-DownloadSpeed([string]$Url, [string]$Label) {
    Write-Host "  Connecting to $Label..." -NoNewline
    try {
        $request  = [System.Net.HttpWebRequest]::Create($Url)
        $request.UserAgent = "speed-test/1.0"
        $request.Timeout   = 30000

        $response  = $request.GetResponse()
        $stream    = $response.GetResponseStream()
        $buffer    = New-Object byte[] 65536
        $downloaded = 0
        $stopwatch = [System.Diagnostics.Stopwatch]::StartNew()

        while ($true) {
            $read = $stream.Read($buffer, 0, $buffer.Length)
            if ($read -le 0) { break }
            $downloaded += $read
        }

        $stopwatch.Stop()
        $stream.Close()
        $response.Close()

        $elapsed = $stopwatch.Elapsed.TotalSeconds
        if ($elapsed -gt 0 -and $downloaded -gt 0) {
            $bps = ($downloaded * 8) / $elapsed
            $mb  = [math]::Round($downloaded / 1MB, 1)
            $s   = [math]::Round($elapsed, 1)
            Write-Host (" {0}  ({1} MB in {2}s)" -f (Format-Speed $bps), $mb, $s) -ForegroundColor Green
            return $bps
        }
        Write-Host " no data received" -ForegroundColor Yellow
    }
    catch [System.Net.WebException] {
        $code = [int]$_.Exception.Response.StatusCode
        Write-Host " HTTP $code" -ForegroundColor Yellow
    }
    catch {
        Write-Host (" error: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    }
    return $null
}

function Measure-Ping([string]$Host = "8.8.8.8", [int]$Count = 4) {
    Write-Host "  Pinging $Host ($Count packets)..." -NoNewline
    try {
        $results = 1..$Count | ForEach-Object {
            $ping  = New-Object System.Net.NetworkInformation.Ping
            $reply = $ping.Send($Host, 2000)
            if ($reply.Status -eq "Success") { $reply.RoundtripTime }
        } | Where-Object { $_ -ne $null }

        if ($results) {
            $avg = [math]::Round(($results | Measure-Object -Average).Average, 1)
            $min = ($results | Measure-Object -Minimum).Minimum
            $max = ($results | Measure-Object -Maximum).Maximum
            Write-Host (" avg={0}ms  min={1}ms  max={2}ms" -f $avg, $min, $max) -ForegroundColor Green
        } else {
            Write-Host " host unreachable" -ForegroundColor Yellow
        }
    }
    catch {
        Write-Host (" error: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    }
}

# ---------------------------------------------------------------------------

$downloadUrls = @(
    @{ Url = "https://ash-speed.hetzner.com/100MB.bin";          Label = "Hetzner Ashburn (100MB)"     }
    @{ Url = "https://hel1-speed.hetzner.com/100MB.bin";         Label = "Hetzner Helsinki (100MB)"    }
    @{ Url = "https://fsn1-speed.hetzner.com/100MB.bin";         Label = "Hetzner Falkenstein (100MB)" }
    @{ Url = "http://speedtest.dal05.softlayer.com/downloads/test100.zip"; Label = "SoftLayer Dallas (100MB)" }
)

Write-Host ("=" * 50)
Write-Host "         Internet Speed Test"
Write-Host ("=" * 50)
Write-Host ""

if (-not (Test-SpeedtestCLI)) {
    Write-Host "Speedtest CLI not found. For upload speed + more accurate results:" -ForegroundColor DarkYellow
    Write-Host "  winget install Ookla.Speedtest.CLI" -ForegroundColor DarkYellow
    Write-Host "  # or: https://www.speedtest.net/apps/cli" -ForegroundColor DarkYellow
    Write-Host ""

    Write-Host "Download speed:" -ForegroundColor Cyan
    $success = $false
    foreach ($entry in $downloadUrls) {
        $result = Measure-DownloadSpeed $entry.Url $entry.Label
        if ($result) { $success = $true; break }
    }
    if (-not $success) {
        Write-Host "  All download tests failed. Check your connection." -ForegroundColor Red
    }

    Write-Host ""
    Write-Host "Latency:" -ForegroundColor Cyan
    Measure-Ping "8.8.8.8"
}

Write-Host ""
Write-Host ("=" * 50)
