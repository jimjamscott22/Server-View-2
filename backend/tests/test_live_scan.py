"""End to end against the real OS: no fakes.

Starts a real listening server, finds it with the real scanner, and stops it
through the real stop checks (start time, dev-process, ownership). CI runs
this on Linux, macOS and Windows, which is how the platform fallbacks in
scanner.py (per-process ports on macOS, DOMAIN\\user ownership on Windows)
get exercised for real.
"""

import os
import subprocess
import sys
import time
from pathlib import Path

import psutil
import pytest

from app import scanner

# The trailing "uvicorn" argument is what makes the scanner treat it as a dev server.
SERVER = """
import socket, sys, time
s = socket.socket()
s.bind(("127.0.0.1", 0))
s.listen()
print(s.getsockname()[1], flush=True)
time.sleep(120)
"""


@pytest.fixture
def live_server(tmp_path: Path):
    process = subprocess.Popen(
        [sys.executable, "-c", SERVER, "uvicorn"],
        cwd=tmp_path,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        port = int(process.stdout.readline())
        yield port, tmp_path
    finally:
        # Also kill the interpreter a Windows venv launcher starts as a child. The
        # launcher can exit at any moment once a test stops that child.
        try:
            children = psutil.Process(process.pid).children(recursive=True)
        except psutil.NoSuchProcess:
            children = []
        for child in children:
            try:
                child.kill()
            except psutil.NoSuchProcess:
                pass
        process.kill()
        process.wait(timeout=10)


def find_by_port(port: int):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        scanner._non_dev_processes.clear()
        result = scanner.scan_processes()
        for info in result.processes:
            if port in info.ports:
                return info, result
        time.sleep(0.2)
    pytest.fail(f"The scanner never listed the server on port {port}")


def same_folder(a: str, b: Path) -> bool:
    # macOS reports /private/var/... for /var/...; Windows may change case.
    return os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))


def test_scanner_lists_a_real_dev_server(live_server) -> None:
    port, folder = live_server

    info, result = find_by_port(port)

    assert info.cwd is not None and same_folder(info.cwd, folder)
    assert not info.cwd_inferred
    assert info.started_at == pytest.approx(psutil.Process(info.pid).create_time())
    assert port in result.summary.active_ports


def test_real_server_can_be_stopped_through_the_safety_checks(live_server) -> None:
    port, _ = live_server
    info, _ = find_by_port(port)

    scanner.terminate_process(info.pid, started_at=info.started_at)

    try:
        psutil.Process(info.pid).wait(timeout=10)
    except psutil.NoSuchProcess:
        pass
    assert not psutil.pid_exists(info.pid)


def test_per_process_port_fallback_finds_a_real_server(live_server, monkeypatch: pytest.MonkeyPatch) -> None:
    # What macOS does without root: the system-wide port list is refused.
    port, _ = live_server
    monkeypatch.setattr(scanner, "listening_ports_by_pid", lambda: None)

    info, result = find_by_port(port)

    assert info.ports == [port]
    assert scanner.PER_PROCESS_PORTS_NOTE in result.summary.notes
