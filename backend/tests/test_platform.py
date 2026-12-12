"""Fallbacks for platforms that hide process details: macOS, Windows, other users' processes."""

from types import SimpleNamespace

import psutil
import pytest

from app import scanner
from app.scanner import infer_project_dir, process_to_info


class FakeProcess:
    """A psutil.Process stand-in with its own listening sockets."""

    def __init__(self, pid: int, name: str, cmdline: list[str] | None, cwd: str | None = "/work/app", ports=()):
        self.pid = pid
        self._attrs = {
            "pid": pid,
            "name": name,
            "cmdline": cmdline,
            "cwd": cwd,
            "cpu_percent": 0.0,
            "memory_info": None,
            "create_time": 100.0 + pid,
            "status": "running",
        }
        self._ports = list(ports)
        self.port_lookups = 0

    def create_time(self) -> float:
        return self._attrs["create_time"]

    def name(self) -> str:
        return self._attrs["name"]

    def as_dict(self, attrs: list[str]) -> dict:
        return {attr: self._attrs.get(attr) for attr in attrs}

    def net_connections(self, kind: str = "inet") -> list:
        self.port_lookups += 1
        return [
            SimpleNamespace(laddr=SimpleNamespace(ip="127.0.0.1", port=port), status=psutil.CONN_LISTEN)
            for port in self._ports
        ] + [SimpleNamespace(laddr=SimpleNamespace(ip="127.0.0.1", port=50000), status=psutil.CONN_ESTABLISHED)]


@pytest.fixture(autouse=True)
def empty_cache() -> None:
    scanner._non_dev_processes.clear()


def scan(monkeypatch: pytest.MonkeyPatch, processes: list[FakeProcess], system_ports):
    monkeypatch.setattr(scanner.psutil, "process_iter", lambda: iter(processes))
    monkeypatch.setattr(scanner, "listening_ports_by_pid", lambda: system_ports)
    return scanner.scan_processes()


@pytest.mark.parametrize(
    ("command", "expected"),
    [
        (["C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\dev\\shop\\node_modules\\vite\\bin\\vite.js"], "C:\\Users\\dev\\shop"),
        (["C:/Users/dev/shop/node_modules/.bin/next", "dev"], "C:\\Users\\dev\\shop"),
        (["C:\\Users\\dev\\api\\.venv\\Scripts\\python.exe", "-m", "uvicorn", "app:app"], "C:\\Users\\dev\\api"),
        (["/work/api/.venv/bin/python", "-m", "uvicorn", "app:app"], "/work/api"),
        (["/usr/bin/python3", "/work/api/.venv/lib/python3.12/site-packages/uvicorn/__main__.py"], "/work/api"),
        (["node", "C:\\Users\\dev\\blog\\server.js"], "C:\\Users\\dev\\blog"),
        (["node", "/srv/blog/server.mjs"], "/srv/blog"),
        (["npm", "run", "dev"], None),
        (["/usr/bin/python3", "manage.py", "runserver"], None),
        # Too shallow to be a project folder.
        (["/node_modules/x.js"], None),
        (["/usr/bin/python3", "/x.py"], None),
    ],
)
def test_infers_project_folder_from_command_line(command: list[str], expected: str | None) -> None:
    assert infer_project_dir(command) == expected


def test_uses_inferred_folder_only_when_the_os_hides_the_real_one() -> None:
    command = ["C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\dev\\shop\\node_modules\\vite\\bin\\vite.js"]

    hidden = process_to_info(FakeProcess(1, "node.exe", command, cwd=None), [5173])
    known = process_to_info(FakeProcess(2, "node.exe", command, cwd="C:\\Users\\dev\\shop\\web"), [5173])

    assert (hidden.cwd, hidden.cwd_inferred) == ("C:\\Users\\dev\\shop", True)
    assert (known.cwd, known.cwd_inferred) == ("C:\\Users\\dev\\shop\\web", False)


def test_reads_ports_per_process_when_the_system_list_is_denied(monkeypatch: pytest.MonkeyPatch) -> None:
    # macOS without root: psutil.net_connections() raises AccessDenied.
    server = FakeProcess(1, "python3", ["python3", "-m", "uvicorn", "app:app"], ports=[8000])

    result = scan(monkeypatch, [server], system_ports=None)

    assert [(p.pid, p.ports) for p in result.processes] == [(1, [8000])]
    assert result.summary.notes == [scanner.PER_PROCESS_PORTS_NOTE]


@pytest.mark.parametrize("name", ["python3", "python3.13", "python3.13t", "Python", "python.exe", "python3.12.exe"])
def test_per_process_mode_finds_python_servers_under_any_name(monkeypatch: pytest.MonkeyPatch, name: str) -> None:
    # Homebrew runs `python3.13`; the python.org macOS build shows up as `Python`.
    server = FakeProcess(1, name, [name, "-m", "uvicorn", "app:app"], ports=[8000])

    result = scan(monkeypatch, [server], system_ports=None)

    assert [(p.pid, p.ports) for p in result.processes] == [(1, [8000])]


def test_versioned_python_rejected_before_its_port_opened_is_rechecked(monkeypatch: pytest.MonkeyPatch) -> None:
    # Started, scanned before binding its port, then bound it.
    server = FakeProcess(1, "python3.13", ["python3.13", "manage.py", "runserver"])
    assert scan(monkeypatch, [server], system_ports={}).processes == []

    result = scan(monkeypatch, [server], system_ports={1: [8000]})

    assert [(p.pid, p.ports) for p in result.processes] == [(1, [8000])]


def test_per_process_mode_only_looks_up_ports_where_they_matter(monkeypatch: pytest.MonkeyPatch) -> None:
    sshd = FakeProcess(1, "sshd", ["/usr/sbin/sshd"])
    idle_node = FakeProcess(2, "node", ["node", "scripts/watch.js"])
    air = FakeProcess(3, "air", ["air"], ports=[8080])

    scan(monkeypatch, [sshd, idle_node, air], system_ports=None)
    result = scan(monkeypatch, [sshd, idle_node, air], system_ports=None)

    # Its name and command line already rule it out.
    assert sshd.port_lookups == 0
    # Listed for its name alone; ports are looked up for display.
    assert [(p.pid, p.ports) for p in result.processes] == [(3, [8080])]
    # A runtime can become a dev server by opening a port, so it is asked every scan.
    assert idle_node.port_lookups == 2


def test_system_port_list_is_used_when_available(monkeypatch: pytest.MonkeyPatch) -> None:
    server = FakeProcess(1, "node", ["npx", "vite"])

    result = scan(monkeypatch, [server], system_ports={1: [5173]})

    assert result.processes[0].ports == [5173]
    assert server.port_lookups == 0
    assert result.summary.notes == []


def test_notes_runtimes_whose_details_are_hidden(monkeypatch: pytest.MonkeyPatch) -> None:
    # Another user's (or an elevated) process: psutil returns None for its command line.
    hidden = [FakeProcess(1, "node.exe", None), FakeProcess(2, "node.exe", None), FakeProcess(3, "python.exe", None)]
    other = FakeProcess(4, "svchost.exe", None)

    result = scan(monkeypatch, [*hidden, other], system_ports={})

    assert result.processes == []
    [note] = result.summary.notes
    assert note.startswith("Couldn't read the details of 2 node, 1 python processes.")
    assert "administrator terminal" in note


def test_stop_checks_ports_per_process_when_the_system_list_is_denied(monkeypatch: pytest.MonkeyPatch) -> None:
    # A bare `java` runtime is only stoppable because it owns a port.
    java = FakeProcess(5, "java", ["java", "-jar", "app.jar"], ports=[8080])
    terminated = []
    java.terminate = lambda: terminated.append(5)
    java.uids = lambda: SimpleNamespace(real=1000)
    monkeypatch.setattr(scanner.psutil, "Process", lambda pid: java)
    monkeypatch.setattr(scanner, "listening_ports_by_pid", lambda: None)
    monkeypatch.setattr(scanner, "current_uid", lambda: 1000)

    scanner.terminate_process(5, started_at=105.0)

    assert terminated == [5]


@pytest.mark.parametrize(
    ("name", "is_python"),
    [
        ("python", True),
        ("python3", True),
        ("python3.13", True),
        ("python3.13t", True),
        ("pythonw", True),
        ("python-dotenv", False),
        ("pythonista", False),
        ("py", False),
    ],
)
def test_recognizes_versioned_python_names(name: str, is_python: bool) -> None:
    assert scanner.is_python_executable(name) is is_python


def test_versioned_python_dev_server_is_detected_by_its_command() -> None:
    assert scanner.is_dev_process("python3.13", ["python3.13", "manage.py", "runserver"])
    assert not scanner.is_dev_process("python3.13", ["python3.13", "script.py"])
