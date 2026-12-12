from __future__ import annotations

import os
import re
import shlex
import socket
import time
from collections.abc import Iterable
from pathlib import PurePath, PurePosixPath, PureWindowsPath

import psutil

from app.models import PortConflict, ProcessCategory, ProcessGroup, ProcessInfo, ProcessListResponse, ProcessSummary


NODE_RUNTIME_NAMES = {"node", "npm", "npx", "pnpm", "yarn", "bun", "vite", "next"}
NODE_DEV_TOOL_NAMES = {"npm", "npx", "pnpm", "yarn", "bun", "vite", "next"}
PYTHON_RUNTIME_NAMES = {"python", "python3", "uvicorn", "fastapi"}
# python, python3, python3.13, python3.13t (free-threaded), and Windows' pythonw.
PYTHON_EXECUTABLE_PATTERN = re.compile(r"pythonw?(\d+(\.\d+)*t?)?")
PYTHON_DEV_HINTS = {"uvicorn", "fastapi", "manage.py", "flask", "django"}
LANGUAGE_DEV_TOOL_NAMES = {"air", "fresh", "puma", "rackup"}
GO_DEV_SIGNATURES = (("go", "run"),)
JAVA_DEV_SIGNATURES = (
    ("mvn", "spring-boot:run"),
    ("mvnw", "spring-boot:run"),
    ("mvn", "quarkus:dev"),
    ("mvnw", "quarkus:dev"),
    ("mvn", "micronaut:run"),
    ("mvnw", "micronaut:run"),
    ("gradle", "bootrun"),
    ("gradlew", "bootrun"),
    ("gradle", "quarkusdev"),
    ("gradlew", "quarkusdev"),
)
RUST_DEV_SIGNATURES = (
    ("cargo", "run"),
    ("cargo", "watch"),
    ("cargo", "leptos", "watch"),
    ("cargo", "tauri", "dev"),
    ("trunk", "serve"),
)
RUBY_DEV_SIGNATURES = (
    ("rails", "server"),
    ("rails", "s"),
    ("bundle", "exec", "rails", "server"),
    ("bundle", "exec", "rails", "s"),
)
PHP_DEV_SIGNATURES = (
    ("php", "-s"),
    ("php", "artisan", "serve"),
    ("artisan", "serve"),
    ("symfony", "server:start"),
)
LANGUAGE_DEV_SIGNATURES = (
    *GO_DEV_SIGNATURES,
    *JAVA_DEV_SIGNATURES,
    *RUST_DEV_SIGNATURES,
    *RUBY_DEV_SIGNATURES,
    *PHP_DEV_SIGNATURES,
)
LANGUAGE_RUNTIME_NAMES = {"java", "javaw", "ruby", "php"}
# Database servers count only while they listen, which keeps the server itself
# and skips its workers (postgres forks a checkpointer, walwriter, etc.).
DATABASE_SERVER_NAMES = {
    "postgres",
    "postmaster",
    "mysqld",
    "mariadbd",
    "redis-server",
    "valkey-server",
    "mongod",
}
# Processes that own a port a Docker container publishes: docker-proxy on
# Linux, the Docker Desktop backend on macOS/Windows, rootlesskit for rootless
# Docker. Stopping one drops the port mapping but leaves the container running.
DOCKER_PORT_OWNER_NAMES = {"docker-proxy", "com.docker.backend", "vpnkit", "rootlesskit"}
DOCKER_GROUP_KEY = "docker"
PORT_DETECTABLE_RUNTIME_NAMES = (
    NODE_RUNTIME_NAMES
    | PYTHON_RUNTIME_NAMES
    | LANGUAGE_RUNTIME_NAMES
    | DATABASE_SERVER_NAMES
    | DOCKER_PORT_OWNER_NAMES
)
EXCLUDED_PROCESS_NAMES = {"bwrap", "codex-linux-sandbox"}
WINDOWS_EXECUTABLE_SUFFIXES = (".exe", ".bat", ".cmd", ".com")
CommandLine = list[str] | tuple[str, ...] | str | None


class ProcessAccessDenied(Exception):
    """Raised when the current user cannot inspect or terminate a process."""


class ProcessNotFound(Exception):
    """Raised when a process no longer exists."""


class ProcessTerminationError(Exception):
    """Raised when a process exists but could not be terminated."""


class ProcessChanged(Exception):
    """Raised when a PID now belongs to a different process than the one selected."""


class ProcessNotOwned(Exception):
    """The process belongs to another user account."""


class ProcessNotManaged(Exception):
    """Raised when a process is not one the dashboard would list, so it may not be stopped."""


def command_to_text(command: CommandLine) -> str:
    if isinstance(command, str):
        return command
    if command:
        return " ".join(command)
    return ""


def command_tokens(command: CommandLine) -> list[str]:
    if not isinstance(command, str):
        return list(command or ())
    # POSIX shlex mishandles Windows paths with backslashes (e.g. C:\Users\...).
    if os.name == "nt":
        return command.split()
    try:
        return shlex.split(command)
    except ValueError:
        return command.split()


def executable_name(token: str) -> str:
    path = PureWindowsPath(token) if "\\" in token else PurePath(token)
    name = path.name.lower()
    for suffix in WINDOWS_EXECUTABLE_SUFFIXES:
        if name.endswith(suffix):
            return name[: -len(suffix)]
    return name


def command_starts_with_signature(tokens: list[str], signature: tuple[str, ...]) -> bool:
    return tuple(tokens[: len(signature)]) == signature


def is_dev_process(name: str, command: CommandLine) -> bool:
    process_name = executable_name(name)
    tokens = [executable_name(token) for token in command_tokens(command)]
    token_text = " ".join([process_name, *tokens])

    if process_name in NODE_DEV_TOOL_NAMES or any(token in NODE_DEV_TOOL_NAMES for token in tokens):
        return True

    if process_name in LANGUAGE_DEV_TOOL_NAMES or (
        tokens and tokens[0] in LANGUAGE_DEV_TOOL_NAMES
    ):
        return True

    if any(
        command_starts_with_signature(tokens, signature)
        for signature in LANGUAGE_DEV_SIGNATURES
    ):
        return True

    if process_name in {"uvicorn", "fastapi"} or "uvicorn" in tokens or "fastapi" in tokens:
        return True

    if (
        process_name in PYTHON_RUNTIME_NAMES
        or is_python_executable(process_name)
        or any(is_python_executable(token) for token in tokens)
    ):
        return any(hint in token_text for hint in PYTHON_DEV_HINTS)

    return False


def process_category(name: str) -> ProcessCategory:
    process_name = executable_name(name)
    if process_name in DATABASE_SERVER_NAMES:
        return "database"
    if process_name in DOCKER_PORT_OWNER_NAMES:
        return "docker"
    return "app"


def is_python_executable(name: str) -> bool:
    """True for a Python interpreter's name as ``executable_name`` returns it, versioned or not."""
    return PYTHON_EXECUTABLE_PATTERN.fullmatch(name) is not None


def requires_port_evidence(name: str) -> bool:
    """Python processes are listed only while they own a port (scripts and REPLs aren't servers)."""
    return is_python_executable(executable_name(name))


def port_can_change_verdict(name: str) -> bool:
    """True if whether this process is listed can depend on its ports, not only its command line."""
    return executable_name(name) in PORT_DETECTABLE_RUNTIME_NAMES or requires_port_evidence(name)


def has_dev_server_evidence(info: ProcessInfo) -> bool:
    if info.ports:
        return True
    return not requires_port_evidence(info.name)


def listening_ports_by_pid(connections: Iterable[object] | None = None) -> dict[int, list[int]] | None:
    """Map PID -> listening ports from the system-wide connection list.

    Returns None when the OS won't give that list to this user. macOS needs
    root for it, and Windows may hide some entries. Callers then fall back to
    ``process_listening_ports``, which works for processes the user owns.
    """
    ports_by_pid: dict[int, set[int]] = {}
    try:
        net_connections = connections if connections is not None else psutil.net_connections(kind="inet")
    except (psutil.AccessDenied, PermissionError):
        return None

    for connection in net_connections:
        pid = getattr(connection, "pid", None)
        local_address = getattr(connection, "laddr", None)
        status = getattr(connection, "status", "")
        port = getattr(local_address, "port", None)
        if pid is None or port is None or status != psutil.CONN_LISTEN:
            continue
        ports_by_pid.setdefault(int(pid), set()).add(int(port))

    return {pid: sorted(ports) for pid, ports in ports_by_pid.items()}


def process_listening_ports(process: psutil.Process) -> list[int]:
    """Listening ports of one process, asked of that process directly.

    Slower than the system-wide list, but it doesn't need admin rights for the
    user's own processes. Returns [] when the process can't be inspected.
    """
    try:
        connections = process.net_connections(kind="inet")
    except (psutil.Error, PermissionError):
        return []
    return sorted(
        {
            connection.laddr.port
            for connection in connections
            if connection.status == psutil.CONN_LISTEN and getattr(connection, "laddr", None)
        }
    )


def ports_for(process: psutil.Process, system_ports: dict[int, list[int]] | None) -> list[int]:
    if system_ports is not None:
        return system_ports.get(process.pid, [])
    return process_listening_ports(process)


# A path component that sits at a project's root: what comes before it is the project.
PROJECT_ROOT_MARKERS = {"node_modules", ".venv", "venv", "site-packages"}
SCRIPT_SUFFIXES = (".js", ".mjs", ".cjs", ".ts", ".mts", ".py", ".rb", ".php")


def _as_path(token: str) -> PurePath | None:
    """An absolute path from a command-line token, in Windows or POSIX form."""
    if PureWindowsPath(token).drive and ("\\" in token or "/" in token):
        return PureWindowsPath(token)
    if token.startswith("/"):
        # Always POSIX: on Windows, PurePath would print it with backslashes.
        return PurePosixPath(token)
    return None


def infer_project_dir(command: CommandLine) -> str | None:
    """Guess a process's project folder from paths in its command line.

    Used when the OS won't tell us the working directory, which is common on
    Windows for elevated processes. Looks for a path inside the project's
    ``node_modules`` or virtualenv first, then for a script file's folder:

    - ``C:\\shop\\node_modules\\vite\\bin\\vite.js`` -> ``C:\\shop``
    - ``/work/api/.venv/bin/python`` -> ``/work/api``
    - ``node C:\\blog\\server.js`` -> ``C:\\blog``
    """
    tokens = command if isinstance(command, list) else shlex.split(command or "", posix=os.name != "nt")
    paths = [path for path in (_as_path(token) for token in tokens if token) if path is not None]

    for path in paths:
        parts = path.parts
        for index, part in enumerate(parts):
            if part.lower() in PROJECT_ROOT_MARKERS and index > 1:
                # site-packages sits under the virtualenv (.venv/lib/python3.x/site-packages).
                root = parts[:index]
                for marker_index, marker in enumerate(root):
                    if marker.lower() in {".venv", "venv"} and marker_index > 1:
                        root = parts[:marker_index]
                        break
                return str(type(path)(*root))

    # Skip the first token: it's the program itself, not a script it runs.
    for path in (_as_path(token) for token in tokens[1:] if token):
        if path is not None and path.name.lower().endswith(SCRIPT_SUFFIXES) and len(path.parts) > 2:
            return str(path.parent)
    return None


# Identifies one process for its whole life: PIDs are reused, start times aren't.
ProcessKey = tuple[int, float]


def process_to_info(
    process: psutil.Process,
    ports: list[int],
    now: float | None = None,
    non_dev_cache: dict[ProcessKey, tuple[str, float]] | None = None,
    unreadable: list[str] | None = None,
) -> ProcessInfo | None:
    """Describe ``process`` if the dashboard should list it, else return None.

    When ``non_dev_cache`` is given, a process rejected for its name and
    command line is remembered there (key -> (name, when)) so later scans can
    skip it without reading its details again. See ``is_known_non_dev`` for
    when that verdict is checked again.

    When ``unreadable`` is given, the name of a runtime (node, python, ...)
    whose command line the OS wouldn't show is appended to it, so the
    dashboard can say that some processes couldn't be inspected.
    """
    current_time = time.time() if now is None else now
    try:
        attrs = process.as_dict(
            attrs=["pid", "name", "cmdline", "cwd", "cpu_percent", "memory_info", "create_time", "status"]
        )
    except (psutil.AccessDenied, PermissionError):
        return None
    except (psutil.NoSuchProcess, psutil.ZombieProcess):
        return None

    name = attrs.get("name") or f"pid-{attrs['pid']}"
    cmdline = attrs.get("cmdline")
    command = command_to_text(cmdline)
    create_time = attrs.get("create_time")

    def reject() -> None:
        # A None command line usually means access was denied; that can change, so don't cache it.
        if non_dev_cache is not None and create_time is not None and cmdline is not None:
            non_dev_cache[(int(attrs["pid"]), float(create_time))] = (name, current_time)
        if cmdline is None and unreadable is not None and port_can_change_verdict(name):
            unreadable.append(executable_name(name))
        return None

    if executable_name(name) in EXCLUDED_PROCESS_NAMES:
        return reject()

    runtime_with_port = bool(ports) and port_can_change_verdict(name)
    if not is_dev_process(name, cmdline) and not runtime_with_port:
        return reject()

    memory_info = attrs.get("memory_info")
    rss = getattr(memory_info, "rss", 0) if memory_info is not None else 0
    create_time = create_time or current_time

    cwd = attrs.get("cwd")
    inferred_cwd = None if cwd else infer_project_dir(cmdline)

    info = ProcessInfo(
        pid=int(attrs["pid"]),
        name=name,
        command=command,
        cwd=cwd or inferred_cwd,
        cwd_inferred=inferred_cwd is not None,
        ports=ports,
        cpu_usage=round(float(attrs.get("cpu_percent") or 0.0), 1),
        memory_mb=round(rss / 1024 / 1024, 1),
        uptime_seconds=max(0, int(current_time - float(create_time))),
        status=attrs.get("status") or "unknown",
        started_at=float(create_time),
        category=process_category(name),
    )
    return info if has_dev_server_evidence(info) else None


def project_label(path: str | None) -> str:
    if not path:
        return "Ungrouped"
    return PurePath(path).name or path


def group_key_for(info: ProcessInfo) -> str:
    """Stable group identity: the working directory when known, otherwise a
    per-PID key so a process with no cwd stands alone instead of pooling with
    unrelated cwd-less processes. Docker port owners share one group: their
    cwd says nothing about which project the container belongs to."""
    if info.category == "docker":
        return DOCKER_GROUP_KEY
    if info.cwd:
        return info.cwd
    return f"pid:{info.pid}"


def select_primary_pid(members: list[ProcessInfo]) -> int | None:
    """Pick the process that best represents a project group. A port owner is
    the real dev server; with several, the lowest port wins. With no port
    owner, the heaviest process is the runtime rather than a thin wrapper."""
    if not members:
        return None
    port_owners = [member for member in members if member.ports]
    if port_owners:
        return min(port_owners, key=lambda member: (min(member.ports), member.pid)).pid
    return max(members, key=lambda member: (member.memory_mb, member.pid)).pid


def build_groups(processes: list[ProcessInfo]) -> list[ProcessGroup]:
    """Group processes by working directory and tag each member's
    ``group_key``/``is_primary`` in place. A member is primary if it owns a
    listening port or is the group's chosen representative; everything else is
    a helper a project view can collapse."""
    members_by_key: dict[str, list[ProcessInfo]] = {}
    order: list[str] = []
    for info in processes:
        key = group_key_for(info)
        info.group_key = key
        if key not in members_by_key:
            members_by_key[key] = []
            order.append(key)
        members_by_key[key].append(info)

    groups: list[ProcessGroup] = []
    for key in order:
        members = members_by_key[key]
        primary_pid = select_primary_pid(members)
        for member in members:
            member.is_primary = bool(member.ports) or member.pid == primary_pid
        is_docker = key == DOCKER_GROUP_KEY
        project_path = None if is_docker else members[0].cwd
        groups.append(
            ProcessGroup(
                key=key,
                project_path=project_path,
                label="Docker" if is_docker else project_label(project_path),
                pids=[member.pid for member in members],
                ports=sorted({port for member in members for port in member.ports}),
                process_count=len(members),
                total_memory_mb=round(sum(member.memory_mb for member in members), 1),
                primary_pid=primary_pid,
            )
        )

    # Named projects first (alphabetical), then cwd-less singletons.
    groups.sort(key=lambda group: (group.project_path is None, group.label.lower(), group.key))
    return groups


def detect_port_conflicts(processes: list[ProcessInfo]) -> list[PortConflict]:
    """A conflict is one listening port claimed by more than one process.

    Docker runs a docker-proxy per address family (0.0.0.0 and ::) for one
    published port, so a port held only by Docker processes is not a conflict.
    """
    owners_by_port: dict[int, list[ProcessInfo]] = {}
    for info in processes:
        for port in info.ports:
            owners = owners_by_port.setdefault(port, [])
            if all(owner.pid != info.pid for owner in owners):
                owners.append(info)
    return [
        PortConflict(port=port, pids=sorted(owner.pid for owner in owners))
        for port, owners in sorted(owners_by_port.items())
        if len(owners) > 1 and any(owner.category != "docker" for owner in owners)
    ]


# Processes already found not to be dev servers: (pid, start time) -> (name, when).
# Most of a machine's processes land here, so repeat scans skip their
# command lines entirely. Entries for exited processes are dropped each scan.
_non_dev_processes: dict[ProcessKey, tuple[str, float]] = {}

# A process can exec() a new program without changing its PID or start time
# (a shell script ending in `exec uvicorn ...`). A changed name catches most of
# these on the next scan; this expiry catches an exec into a same-named program.
NON_DEV_RECHECK_SECONDS = 60.0


def is_known_non_dev(key: ProcessKey | None, ports: list[int], process: psutil.Process, now: float) -> bool:
    """True if this process was already rejected and that verdict still holds."""
    entry = _non_dev_processes.get(key) if key is not None else None
    if entry is None:
        return False
    name, checked_at = entry
    if now - checked_at >= NON_DEV_RECHECK_SECONDS:
        return False
    try:
        # Cheap compared to the command line: one small read on Linux.
        if process.name() != name:
            return False
    except (psutil.Error, PermissionError):
        return False
    # A bare runtime (java, ruby, php) or a Python server is listed once it owns a port,
    # so check it again then.
    return not (ports and port_can_change_verdict(name))


def could_need_ports_to_qualify(process: psutil.Process) -> bool:
    """True when a process's ports can decide whether it's listed (runtimes, any Python)."""
    try:
        return port_can_change_verdict(process.name())
    except (psutil.Error, PermissionError):
        return True


PER_PROCESS_PORTS_NOTE = (
    "Listening ports were read process by process, because this system only shares its full port "
    "list with an administrator. Ports of other users' processes aren't shown."
)


def unreadable_note(names: list[str]) -> str:
    counts = sorted({name: names.count(name) for name in names}.items())
    listed = ", ".join(f"{count} {name}" for name, count in counts)
    return (
        f"Couldn't read the details of {listed} process{'es' if len(names) > 1 else ''}. "
        "They belong to another user or run as administrator. If you started a server from an "
        "administrator terminal, start Server-View from one too to see it."
    )


def scan_processes() -> ProcessListResponse:
    system_ports = listening_ports_by_pid()
    processes: list[ProcessInfo] = []
    unreadable: list[str] = []
    now = time.time()
    seen: set[ProcessKey] = set()

    for process in psutil.process_iter():
        try:
            key: ProcessKey | None = (process.pid, process.create_time())
        except (psutil.Error, PermissionError):
            key = None
        if key is not None:
            seen.add(key)
            # Without the system-wide list, ports cost a call per process. A known
            # non-dev process whose name can't become a dev server by owning a port
            # doesn't need one.
            if system_ports is None and is_known_non_dev(key, [], process, now):
                if not port_can_change_verdict(_non_dev_processes[key][0]):
                    continue
        if system_ports is None and not could_need_ports_to_qualify(process):
            # Its name and command line alone decide whether it's listed, so only
            # pay for the port lookup once it is.
            if key is not None and is_known_non_dev(key, [], process, now):
                continue
            info = process_to_info(process, [], now=now, non_dev_cache=_non_dev_processes, unreadable=unreadable)
            if info is not None:
                info.ports = process_listening_ports(process)
                processes.append(info)
            continue
        ports = ports_for(process, system_ports)
        if key is not None and is_known_non_dev(key, ports, process, now):
            continue
        info = process_to_info(process, ports, now=now, non_dev_cache=_non_dev_processes, unreadable=unreadable)
        if info is not None:
            processes.append(info)

    for stale in _non_dev_processes.keys() - seen:
        del _non_dev_processes[stale]

    processes.sort(key=lambda item: (item.name.lower(), item.pid))
    groups = build_groups(processes)
    port_conflicts = detect_port_conflicts(processes)
    active_ports = sorted({port for process in processes for port in process.ports})
    total_memory_mb = round(sum(process.memory_mb for process in processes), 1)
    system_memory_mb = psutil.virtual_memory().total / 1024 / 1024
    summary = ProcessSummary(
        process_count=len(processes),
        total_memory_mb=total_memory_mb,
        active_ports=active_ports,
        group_count=len(groups),
        conflict_count=len(port_conflicts),
        host_name=socket.gethostname(),
        memory_percent=round((total_memory_mb / system_memory_mb) * 100, 1)
        if system_memory_mb
        else 0.0,
        notes=[note for note in (
            PER_PROCESS_PORTS_NOTE if system_ports is None else None,
            unreadable_note(unreadable) if unreadable else None,
        ) if note],
    )
    return ProcessListResponse(
        processes=processes,
        groups=groups,
        port_conflicts=port_conflicts,
        summary=summary,
    )


# Start times round-trip through JSON exactly, so any real difference means a
# different process. The tolerance only absorbs float noise.
START_TIME_TOLERANCE_SECONDS = 0.01


def current_uid() -> int | None:
    """The agent's real user ID on Unix, or None on Windows (which has no UIDs)."""
    return os.getuid() if hasattr(os, "getuid") else None


def current_username() -> str:
    """The account this agent runs as, as psutil reports it (``DOMAIN\\user`` on Windows)."""
    return psutil.Process(os.getpid()).username()


def is_owned_by_current_user(process: psutil.Process) -> bool:
    """Compare exact account identities, never bare names.

    Unix: numeric real UIDs, so two accounts can't match by name.
    Windows: the full ``DOMAIN\\user`` name, ignoring case as Windows does, so
    ``WORKSTATION\\Administrator`` and ``CORP\\Administrator`` stay different.
    """
    try:
        uid = current_uid()
        if uid is not None:
            return process.uids().real == uid
        return process.username().casefold() == current_username().casefold()
    except (psutil.AccessDenied, PermissionError, KeyError):
        # KeyError: the account has no name (for example inside containers).
        return False


def terminate_process(pid: int, started_at: float) -> ProcessInfo:
    """Terminate ``pid`` only if it is still the dev process the user selected.

    ``started_at`` is the start time the dashboard showed. A mismatch means the
    original process exited and the OS reused its PID. The process must also be
    one the dashboard would list, so this endpoint can't stop arbitrary programs,
    and it must belong to the account the agent runs as, so an agent started
    with admin rights can't stop other users' servers.

    Returns the process details, for the audit log.
    """
    try:
        process = psutil.Process(pid)
        if abs(process.create_time() - started_at) > START_TIME_TOLERANCE_SECONDS:
            raise ProcessChanged(f"Process {pid} changed since it was selected. Refresh and try again.")
        info = process_to_info(process, ports_for(process, listening_ports_by_pid()))
        owned = is_owned_by_current_user(process)
    except (psutil.NoSuchProcess, psutil.ZombieProcess) as exc:
        raise ProcessNotFound(f"Process {pid} was not found") from exc
    except (psutil.AccessDenied, PermissionError) as exc:
        raise ProcessAccessDenied(f"Permission denied for process {pid}") from exc

    if info is None:
        raise ProcessNotManaged(f"Process {pid} is not a detected development process")
    if info.category == "docker":
        raise ProcessNotManaged(
            f"Process {pid} forwards a port for a Docker container. "
            "Stop the container with `docker stop` instead."
        )
    if not owned:
        raise ProcessNotOwned(f"Process {pid} belongs to another user. Server-View only stops your own processes.")

    try:
        # terminate() is SIGTERM on Unix and TerminateProcess on Windows.
        process.terminate()
    except psutil.NoSuchProcess as exc:
        raise ProcessNotFound(f"Process {pid} was not found") from exc
    except (psutil.AccessDenied, PermissionError) as exc:
        raise ProcessAccessDenied(f"Permission denied for process {pid}") from exc
    except Exception as exc:  # pragma: no cover - defensive wrapper for OS errors
        raise ProcessTerminationError(f"Could not terminate process {pid}") from exc

    return info
