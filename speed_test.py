#!/usr/bin/env python3
"""Internet speed test script. Uses speedtest-cli if available, otherwise falls back to manual HTTP tests."""

import sys
import time
import urllib.request
import urllib.error
import subprocess


def format_speed(bits_per_sec):
    if bits_per_sec >= 1_000_000_000:
        return f"{bits_per_sec / 1_000_000_000:.2f} Gbps"
    elif bits_per_sec >= 1_000_000:
        return f"{bits_per_sec / 1_000_000:.2f} Mbps"
    elif bits_per_sec >= 1_000:
        return f"{bits_per_sec / 1_000:.2f} Kbps"
    else:
        return f"{bits_per_sec:.0f} bps"


def test_with_speedtest_cli():
    import speedtest
    print("Using speedtest-cli...")
    st = speedtest.Speedtest()
    st.get_best_server()

    print("Testing download speed...", end=" ", flush=True)
    down = st.download()
    print(format_speed(down))

    print("Testing upload speed...", end=" ", flush=True)
    up = st.upload()
    print(format_speed(up))

    print(f"Ping: {st.results.ping:.1f} ms")
    server = st.results.server
    print(f"Server: {server['sponsor']} ({server['name']}, {server['country']})")


# Public test files from well-known providers (ordered by preference)
DOWNLOAD_TEST_URLS = [
    ("https://ash-speed.hetzner.com/100MB.bin",         "Hetzner Ashburn (100MB)",    100_000_000),
    ("https://hel1-speed.hetzner.com/100MB.bin",        "Hetzner Helsinki (100MB)",   100_000_000),
    ("https://fsn1-speed.hetzner.com/100MB.bin",        "Hetzner Falkenstein (100MB)",100_000_000),
    ("http://speedtest.dal05.softlayer.com/downloads/test100.zip", "SoftLayer Dallas (100MB)", 100_000_000),
    ("http://lg.softlayer.com/100mb.bin",               "SoftLayer (100MB)",          100_000_000),
]


def download_speed(url, label):
    print(f"  Connecting to {label}...", end=" ", flush=True)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "speed-test/1.0"})
        start = time.monotonic()
        downloaded = 0
        with urllib.request.urlopen(req, timeout=30) as resp:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                downloaded += len(chunk)
        elapsed = time.monotonic() - start
        if elapsed > 0 and downloaded > 0:
            bps = (downloaded * 8) / elapsed
            print(f"{format_speed(bps)}  ({downloaded / 1_048_576:.1f} MB in {elapsed:.1f}s)")
            return bps
        print("no data received")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}")
    except urllib.error.URLError as e:
        print(f"connection error: {e.reason}")
    except Exception as e:
        print(f"error: {e}")
    return None


def measure_ping(host="8.8.8.8"):
    try:
        result = subprocess.run(
            ["ping", "-c", "4", "-q", host],
            capture_output=True, text=True, timeout=15
        )
        if result.returncode == 0:
            for line in result.stdout.splitlines():
                if "rtt" in line or "round-trip" in line:
                    # e.g. "rtt min/avg/max/mdev = 12.3/14.5/18.2/2.1 ms"
                    stats = line.split("=")[-1].strip()
                    avg = stats.split("/")[1]
                    print(f"Ping ({host}): {avg} ms avg")
                    return
            print(f"Ping ({host}): reachable")
        else:
            print(f"Ping ({host}): unreachable")
    except FileNotFoundError:
        pass  # ping not available
    except Exception as e:
        print(f"Ping error: {e}")


def test_with_http():
    print("Using HTTP-based fallback (download only).")
    print("Install speedtest-cli for upload + ping accuracy:")
    print("  pip install speedtest-cli\n")

    for url, label, _ in DOWNLOAD_TEST_URLS:
        result = download_speed(url, label)
        if result:
            break
    else:
        print("  All download tests failed. Check your internet connection.")

    print()
    measure_ping()


def main():
    print("=" * 50)
    print("         Internet Speed Test")
    print("=" * 50)
    print()

    try:
        import speedtest  # noqa: F401
        test_with_speedtest_cli()
    except ImportError:
        test_with_http()

    print()
    print("=" * 50)


if __name__ == "__main__":
    main()
