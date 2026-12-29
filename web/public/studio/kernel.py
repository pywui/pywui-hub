"""Runs a pywui app in a browser tab, on Pyodide.

The Python of pywui is the real one. Its compiled module, which opens windows and talks to the
system, isn't there: this file stands in for it, and passes on to the page what it is asked.

`_send(json)` and `_ask(name, json)` are functions of worker.js.
"""

import ast
import asyncio
import base64
import importlib
import inspect
import io
import json
import logging
import os
import platform as _platform
import shutil
import sys
import sysconfig
import traceback
from pathlib import Path
from types import ModuleType

import anyio
import anyio.to_thread
from _studio import ask as _ask  # pyright: ignore
from _studio import send as _js_send  # pyright: ignore
from pyodide.ffi import can_run_sync, run_sync

PROJECT, DATA = Path("/project"), Path("/data")
SYSTEMS = {  # sys.platform, platform.system(), release, machine
    "macos": ("darwin", "Darwin", "25.4.0", "arm64"),
    "windows": ("win32", "Windows", "11", "AMD64"),
    "linux": ("linux", "Linux", "6.12", "x86_64"),
    "android": ("android", "Android", "16", "aarch64"),
    "ios": ("ios", "iOS", "26.0", "iPhone17,1"),
}
system = "macos"


def send(kind, **values):
    _js_send(json.dumps({"t": kind, **values}, default=str))


async def ask(name, args=None):
    """What the device, or its user, answers. An error of the page is raised."""
    answer = json.loads(await _ask(name, json.dumps(args or {}, default=str)))
    if answer.get("error") is not None:
        raise RuntimeError(answer["error"])
    return answer.get("ok")


def ask_now(name, args=None):
    if not can_run_sync():
        raise RuntimeError(
            "this browser can't wait for an answer here: use the `async` way, or a recent Chrome or Edge"
        )
    return run_sync(ask(name, args))


# --- the standard library asks for the system too, when it is imported: the real one


class _AsItIs:
    """Imports modules of the standard library as on Pyodide, whatever the app believes."""

    REAL = sys.platform

    def find_spec(self, name, path=None, target=None):
        if name.partition(".")[0] not in sys.stdlib_module_names:
            return None
        for finder in sys.meta_path:
            if finder is self or not hasattr(finder, "find_spec"):
                continue
            spec = finder.find_spec(name, path, target)
            if spec is not None:
                if spec.loader is not None and hasattr(spec.loader, "exec_module"):
                    spec.loader = _Loader(spec.loader)
                return spec
        return None


class _Loader:
    def __init__(self, real):
        self._real = real

    def create_module(self, spec):
        return self._real.create_module(spec)

    def exec_module(self, module):
        claimed, sys.platform = sys.platform, _AsItIs.REAL
        try:
            self._real.exec_module(module)
        finally:
            sys.platform = claimed

    def __getattr__(self, name):
        return getattr(self._real, name)


sys.meta_path.insert(0, _AsItIs())
sysconfig.get_config_vars()  # kept by the module


# --- threads: a browser tab has one ------------------------------------------


async def _run_here(func, *args, abandon_on_cancel=False, cancellable=None, limiter=None):
    await asyncio.sleep(0)
    return func(*args)


async def _to_thread(func, /, *args, **kwargs):
    await asyncio.sleep(0)
    return func(*args, **kwargs)


def _from_thread(func, *args, token=None):
    result = func(*args)
    return run_sync(result) if inspect.isawaitable(result) else result


def _from_thread_sync(func, *args, token=None):
    return func(*args)


anyio.to_thread.run_sync = _run_here
asyncio.to_thread = _to_thread
import anyio.from_thread  # noqa: E402

anyio.from_thread.run = _from_thread
anyio.from_thread.run_sync = _from_thread_sync


# --- the compiled module -----------------------------------------------------


class _Lenient(type):
    """A class whose names all exist, for what the studio doesn't show (menus, tray...)."""

    def __getattr__(cls, name):
        if name.startswith("__"):
            raise AttributeError(name)
        made = _Lenient(name, (Unshown,), {})
        type.__setattr__(cls, name, made)
        return made


class Unshown(metaclass=_Lenient):
    def __init__(self, *args, **kwargs):
        pass

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return lambda *args, **kwargs: None


class Native(ModuleType):
    """Its modules and classes are made when something looks for them."""

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        if name.isupper():
            made = True if name.startswith("PLUGIN_") else name.lower()
        elif name[0].isupper():
            made = _Lenient(name, (Unshown,), {})
        elif name in ("init", "builder_factory", "context_factory"):
            made = lambda *args, **kwargs: Unshown()  # noqa: E731
        else:
            made = Native(f"{self.__name__}.{name}")
        setattr(self, name, made)
        return made


class AppHandle(metaclass=_Lenient):
    def exit(self, code=0):
        send("exit", code=code)

    def restart(self):
        send("restart")

    def cleanup_before_exit(self):
        pass

    def run_on_main_thread(self, handler):
        handler()


class Webview(metaclass=_Lenient):
    label = "main"

    def eval(self, script):
        send("eval", script=script)


class WebviewWindow(Webview):
    def as_ref_webview(self):
        return self

    def app_handle(self):
        return HANDLE

    def set_title(self, title):
        send("window", action="set_title", value=title)

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        if name.startswith("is_"):
            return lambda *args: name in ("is_visible", "is_focused", "is_enabled", "is_decorated", "is_resizable")

        def act(*args, **kwargs):
            simple = [a for a in args if isinstance(a, (str, int, float, bool))]
            send("window", action=name, value=simple[0] if simple else None)

        return act


HANDLE, WINDOW = AppHandle(), WebviewWindow()


class PathResolver(metaclass=_Lenient):
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        if name == "resource_dir":
            return lambda: PROJECT
        if not name.endswith("_dir"):
            return lambda path, *rest: Path(path)
        folder = Path.home() / {"download_dir": "Downloads", "document_dir": "Documents", "desktop_dir": "Desktop", "picture_dir": "Pictures", "video_dir": "Videos", "audio_dir": "Music"}.get(name, "")
        if name in ("app_data_dir", "app_local_data_dir", "app_config_dir"):
            folder = DATA / "app"
        elif name.startswith("app_") or name == "temp_dir":
            folder = DATA / name[:-4]
        folder.mkdir(parents=True, exist_ok=True)
        return lambda: folder


_states: dict = {}


class Manager(metaclass=_Lenient):
    app_handle = staticmethod(lambda _h: HANDLE)
    path = staticmethod(lambda _h: PathResolver())
    webview_windows = staticmethod(lambda _h: {"main": WINDOW})
    get_webview_window = staticmethod(lambda _h, label: WINDOW if label == "main" else None)

    @staticmethod
    def manage(_h, state):
        if type(state) in _states:
            return False
        _states[type(state)] = state
        return True

    @staticmethod
    def state(_h, kind):
        if kind not in _states:
            raise RuntimeError(f"state `{kind.__name__}` is not managed")
        return _states[kind]

    @staticmethod
    def try_state(_h, kind):
        return _states.get(kind)


class Event:
    def __init__(self, id, payload):  # noqa: A002
        self.id, self.payload = id, payload


_listeners: dict = {}


class Listener(metaclass=_Lenient):
    @staticmethod
    def listen(_h, event, handler):
        id_ = max(_listeners, default=0) + 1
        _listeners[id_] = (event, handler, False)
        return id_

    @staticmethod
    def once(_h, event, handler):
        id_ = max(_listeners, default=0) + 1
        _listeners[id_] = (event, handler, True)
        return id_

    listen_any, once_any = listen, once

    @staticmethod
    def unlisten(_h, id_):
        _listeners.pop(id_, None)


def page_event(event, payload):
    """The page, or Python, emitted: tell the listeners of Python."""
    for id_, (name, handler, once) in list(_listeners.items()):
        if name == event:
            if once:
                _listeners.pop(id_, None)
            handler(Event(id_, payload))


class Emitter(metaclass=_Lenient):
    @classmethod
    def emit_str(cls, _h, event, payload):
        send("event", event=event, payload=payload)
        page_event(event, payload)

    @classmethod
    def emit_str_to(cls, h, _target, event, payload):
        cls.emit_str(h, event, payload)

    @classmethod
    def emit_str_filter(cls, h, event, payload, _filter):
        cls.emit_str(h, event, payload)


class Channel:
    def __init__(self, id_):
        self._id = id_

    def id(self):  # noqa: A003
        return self._id

    def send(self, data):
        if isinstance(data, (bytes, bytearray)):
            send("channel", id=self._id, bytes=base64.b64encode(data).decode())
        else:
            send("channel", id=self._id, json=data)


class JavaScriptChannelId:
    def __init__(self, id_):
        self._id = id_

    @staticmethod
    def from_str(value):
        if not isinstance(value, str):
            raise TypeError("a channel is a string")
        if not value.startswith("__CHANNEL__:") or not value[12:].isdigit():
            raise ValueError("invalid channel")
        return JavaScriptChannelId(int(value[12:]))

    def channel_on(self, _webview):
        return Channel(self._id)


class Invoke:
    """A call of the page."""

    webview_label = "main"

    def __init__(self, id_, command, body, headers):
        self.id, self.command, self._body, self._headers = id_, command, body, headers
        self.arguments = {}

    def bind_to(self, parameters):
        found = {"body": self._body, "app_handle": HANDLE, "webview_window": WINDOW, "headers": self._headers}
        self.arguments = {k: found[k] for k in parameters if k != "states"}
        if states := parameters.get("states"):
            missing = [t.__name__ for t in states.values() if t not in _states]
            if missing:
                self.reject(f"state not managed: {', '.join(missing)}")
                return None
            self.arguments["states"] = {k: _states[t] for k, t in states.items()}
        return self

    def resolve(self, value):
        if isinstance(value, (bytes, bytearray)):
            send("answer", id=self.id, bytes=base64.b64encode(value).decode())
        else:
            send("answer", id=self.id, json=value)
        keep_soon()

    def reject(self, value):
        send("answer", id=self.id, error=value)
        keep_soon()


class NotificationBuilder:
    def show(self, *, title="", body="", **_):
        send("notify", title=title or "", body=body or "")


class NotificationExt:
    builder = staticmethod(lambda _h: NotificationBuilder())


class FileDialogBuilder:
    @staticmethod
    def _read(options, **more):
        return {"filter": (options.get("add_filter") or (None, []))[1], "name": options.get("set_file_name"), **more}

    def _later(self, handler, name, args):
        async def go():
            handler(await _pick(name, args))

        _keep(asyncio.get_running_loop().create_task(go()))

    def pick_file(self, handler, **options):
        self._later(lambda found: handler(found[0] if found else None), "pick", self._read(options))

    def pick_files(self, handler, **options):
        self._later(lambda found: handler(found or None), "pick", self._read(options, multiple=True))

    def save_file(self, handler, **options):
        self._later(lambda found: handler(found[0] if found else None), "save", self._read(options))

    def blocking_pick_file(self, **options):
        return (run_sync(_pick("pick", self._read(options))) or [None])[0]

    def blocking_pick_files(self, **options):
        return run_sync(_pick("pick", self._read(options, multiple=True))) or None

    def blocking_save_file(self, **options):
        return (run_sync(_pick("save", self._read(options))) or [None])[0]


class MessageDialogBuilder:
    def __init__(self, message=""):
        self.message = message

    def show(self, handler, **options):
        async def go():
            handler(bool(await ask("message", {"message": self.message, "title": options.get("title"), "ask": "buttons" in options})))

        _keep(asyncio.get_running_loop().create_task(go()))

    def blocking_show(self, **options):
        return bool(ask_now("message", {"message": self.message, "title": options.get("title"), "ask": "buttons" in options}))


class DialogExt:
    file = staticmethod(lambda _h: FileDialogBuilder())
    message = staticmethod(lambda _h, message: MessageDialogBuilder(message))


async def _pick(name, args):
    """Files the person chose, copied into the tab; or the path to write to."""
    if name == "save":
        chosen = await ask("save", args)
        return [Path.home() / "Downloads" / Path(chosen).name] if chosen else []
    found = []
    folder = Path(args.get("folder") or DATA / "picked")
    folder.mkdir(parents=True, exist_ok=True)
    for file in await ask("pick", args) or []:
        path = folder / Path(file["name"]).name
        path.write_bytes(base64.b64decode(file["b64"]))
        found.append(path)
    return found


# --- the phone: what its Kotlin or Swift side would do ------------------------

_streams: dict = {}
_secrets: dict = {}


def _phone_listen(handler):
    id_ = max(_streams, default=0) + 1
    _streams[id_] = handler
    return id_


def _phone_close(id_):
    if _streams.pop(id_, None) is not None:
        send("unstream", id=id_)


def _phone_call(plugin, command, args, events):
    """The calls that can't wait: streams, and those answered here."""
    args = json.loads(args)
    if (needs := _needs(plugin)) is not None:
        return json.dumps({"error": f"no Android plugin {plugin}" if system == "android" else f"no iOS plugin {plugin}"})
    if plugin == "pywui-keyring":
        key = json.dumps([args.get("service"), args.get("name") or args.get("key") or args.get("user")])
        if command == "set":
            _secrets[key] = args.get("value", args.get("password"))
        elif command == "delete":
            _secrets.pop(key, None)
        return json.dumps({"ok": _secrets.get(key) if command == "get" else None})
    if events:
        send("stream", id=events, name=f"{plugin}.{command}", args=args)
        return '{"ok": null}'
    return json.dumps({"error": f"{command} can't be used here"})


def phone_event(id_, event):
    if id_ in _streams:
        _streams[id_](event)


_enabled: set = set()


def _needs(plugin):
    """The table of app.toml that is missing for `plugin`."""
    name = plugin.removeprefix("pywui-")
    return None if name == "screen" or name in _enabled or not plugin.startswith("pywui-") else name


async def _phone(self, command, args=None):
    from pywui.mobile import IS_MOBILE, MobilePluginError

    if not IS_MOBILE:
        raise MobilePluginError(f"the plugin `{self.name}` only exists on a phone (see `is_mobile`)")
    if needs := _needs(self.name):
        raise MobilePluginError(f"add [plugins.{needs}] to app.toml")
    args = dict(args or {})
    short = self.name.removeprefix("pywui-")
    try:
        if (short, command) == ("files", "pick"):
            kinds = {"image": ["image/*"], "video": ["video/*"]}
            args["filter"] = kinds.get(args.get("kind"), [])
            return [str(p) for p in await _pick("pick", args)]
        if (short, command) == ("files", "save"):
            data = Path(args["path"]).read_bytes()
            await ask("saved", {"name": args["name"], "b64": base64.b64encode(data).decode()})
            return "content://media/" + args["name"]
        if (short, command) == ("device", "share") and args.get("path"):
            args["b64"] = base64.b64encode(Path(args["path"]).read_bytes()).decode()
            args["path"] = Path(args["path"]).name
        answer = await ask(f"{short}.{command}", args)
        if (short, command) == ("camera", "capture"):
            if not answer:
                return False
            Path(args["path"]).write_bytes(base64.b64decode(answer))
            return True
        return answer
    except RuntimeError as e:
        raise MobilePluginError(f"{self.name}.{command}: {e}") from None


def _make_native():
    root = Native("__pywui_ext_mod__")
    core = root.pywui
    core.VERSION, core.IS_DEV, core.RESTART_EXIT_CODE = "2", True, 2147483647
    core.webview_version = lambda: "browser"
    for cls in (AppHandle, Manager, Event, Listener, Emitter):
        setattr(core, cls.__name__, cls)
    for cls in (Invoke, JavaScriptChannelId, Channel):
        setattr(core.ipc, cls.__name__, cls)
    core.ipc.InvokeResolver = Invoke
    core.webview.Webview, core.webview.WebviewWindow = Webview, WebviewWindow
    core.path.PathResolver = PathResolver
    plugins = root.pywui_plugins
    plugins.notification.NotificationExt, plugins.notification.NotificationBuilder = NotificationExt, NotificationBuilder
    plugins.dialog.DialogExt = DialogExt
    plugins.dialog.FileDialogBuilder, plugins.dialog.MessageDialogBuilder = FileDialogBuilder, MessageDialogBuilder
    for name in ("android", "ios"):
        setattr(root, f"{name}_call", _phone_call)
        setattr(root, f"{name}_listen", _phone_listen)
        setattr(root, f"{name}_close", _phone_close)
    return root


# --- running an app ----------------------------------------------------------

_tasks: set = set()
_scope = None
_main_task = None
_handler = None
_built_in: dict = {}
_rules: dict = {}
_commands = None
_package = ""
_console = None


def _keep(task):
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return task


def _run(commands, /, *, background=(), setup=None, lifespan=None, shutdown_timeout=5):
    """`pywui.run`: the same order of things, on the event loop of the tab."""
    global _commands, _handler, _built_in, _rules
    from pywui import lib

    config = lib.load_app_config(commands.app_dir) or {}
    _enabled.clear()
    _enabled.update(config.get("plugins", {}))
    _rules = lib._command_rules(config)
    _commands, _handler, _built_in = commands, commands._async_invoke_handler, lib._built_in_commands()
    lib._app = HANDLE

    async def start():
        global _scope
        ready = asyncio.get_running_loop().create_future()

        class Started:
            def started(self, value=None):
                ready.set_result(value)

        task = _keep(asyncio.get_running_loop().create_task(lib._supervise(background, HANDLE, lifespan, task_status=Started())))
        await asyncio.wait([task, ready], return_when=asyncio.FIRST_COMPLETED)
        if task.done():
            task.result()
        _scope = ready.result()
        if setup is not None:
            result = setup(HANDLE)
            if inspect.isawaitable(result):
                _keep(asyncio.get_running_loop().create_task(lib._setup_task(result)))
        windows = config.get("app", {}).get("windows") or [{}]
        send(
            "ready",
            window=windows[0],
            name=config.get("productName", _package),
            version=str(config.get("version", "0.1.0")),
            identifier=config.get("identifier", ""),
            plugins=sorted(_enabled),
            commands=sorted(commands),
        )

    global _main_task
    _main_task = start()
    return 0


def _client(folder):
    """The TypeScript that `pywui dev` writes: a function for each command, `on` for the events."""
    from pywui_cli import _gents
    from pywui_core._gen_ts import _gen_client_code

    if not folder:
        return {}
    files = {}
    if commands := _gents.collect(_package):
        files[f"{folder}/apiClient.ts"] = _gen_client_code(commands, cmd_alias=_gents.js_name, api_module="pywui")
    if _gents.collect_events(_package):
        files[f"{folder}/events.ts"] = _gents.events_client("pywui")
    return files


def _become(name):
    """The app asks which system it runs on, in several ways."""
    global system
    system = name
    sys_name, title, release, machine = SYSTEMS[name]
    sys.platform = sys_name
    # `platform` asks the system itself for the rest, in ways that a browser doesn't have
    version = {"macos": "Darwin Kernel Version 25.4.0", "windows": "10.0.26200", "linux": "#1 SMP PREEMPT_DYNAMIC"}.get(name, "")
    _platform._uname_cache = _platform.uname_result(title, "studio", release, version, machine)
    _platform._platform_cache.clear()
    _platform._Processor.get = classmethod(lambda cls: {"macos": "arm", "windows": "AMD64 Family 25", "linux": "x86_64"}.get(name, ""))
    _platform.architecture = lambda *args, **kwargs: ("64bit", {"windows": "WindowsPE", "linux": "ELF", "android": "ELF"}.get(name, "Mach-O"))
    _platform.mac_ver = lambda *args, **kwargs: ("26.4", ("", "", ""), machine) if name == "macos" else ("", ("", "", ""), "")
    _platform.win32_ver = lambda *args, **kwargs: ("11", version, "SP0", "Multiprocessor Free") if name == "windows" else ("", "", "", "")
    _platform.libc_ver = lambda *args, **kwargs: ("glibc", "2.39") if name == "linux" else ("", "")
    android = ("16", 36, "Google", "Pixel 10", "frankel", True) if name == "android" else ("", 0, "", "", "", False)
    _platform.android_ver = lambda *args, **kwargs: _platform.AndroidVer(*android)
    ios = ("iOS", "26.0", "iPhone17,1", True) if name == "ios" else ("", "", "", False)
    _platform.ios_ver = lambda *args, **kwargs: _platform.IOSVersionInfo(*ios)
    if name == "android":
        sys.getandroidapilevel = lambda: 36
    elif hasattr(sys, "getandroidapilevel"):
        del sys.getandroidapilevel
    home = DATA / ("app/files" if name == "android" else "home")
    (home / "Downloads").mkdir(parents=True, exist_ok=True)
    os.environ["HOME"] = str(home)
    os.environ["PYWUI_DEV"] = "1"


async def stop():
    global _scope, _handler, _commands
    if _scope is not None:
        _scope.cancel()
        _scope = None
    rest = list(_tasks)
    if rest:
        _, late = await asyncio.wait(rest, timeout=1)
        for task in late:
            task.cancel()
    for id_ in list(_streams):
        _phone_close(id_)
    _listeners.clear()
    _states.clear()
    _handler = _commands = None


def write(files):
    """The project, as it is in the editor: `{path: text or {"b64": ...}}`."""
    shutil.rmtree(PROJECT, ignore_errors=True)
    for name, text in files.items():
        path = PROJECT / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(text, str):
            path.write_text(text, "utf-8")
        else:
            path.write_bytes(base64.b64decode(text["b64"]))


def _project():
    import tomllib

    try:
        data = tomllib.loads((PROJECT / "pyproject.toml").read_text("utf-8"))
    except FileNotFoundError:
        raise RuntimeError("there is no pyproject.toml") from None
    settings = data.get("tool", {}).get("pywui", {})
    app = settings.get("app", "")
    if ":" not in app:
        raise RuntimeError('pyproject.toml needs `app = "package:main"` under [tool.pywui]')
    return app, data.get("project", {}).get("dependencies", []), settings.get("ts-client")


def describe():
    """What Pywui Go wants to know of the project: as `pywui go` reads it on a computer."""
    import json
    import re
    import tomllib

    app, needs, _ = _project()
    package = app.partition(":")[0].split(".")[0]
    folder = PROJECT / "src-python" / package
    config = tomllib.loads((folder / "app.toml").read_text("utf-8"))
    project = tomllib.loads((PROJECT / "pyproject.toml").read_text("utf-8"))
    phone = project.get("tool", {}).get("pywui", {}).get("android", {})
    window = (config.get("app", {}).get("windows") or [{}])[0]
    color = str(window.get("backgroundColor", ""))
    icons = [str(i) for i in config.get("bundle", {}).get("icon", []) if str(i).endswith(".png")]
    return json.dumps({
        "app": app,
        "frontend": f"{package}/{config.get('build', {}).get('frontendDist', './frontend').removeprefix('./').strip('/')}",
        "icon": f"src-python/{package}/{icons[0]}" if icons else "",
        "kotlin": any(folder.rglob("*.kt")),
        "session": {
            "name": str(config.get("productName", package)),
            "color": color if re.fullmatch("#[0-9a-fA-F]{6}", color) else None,
            "edge_to_edge": bool(phone.get("edge-to-edge", False)),
            "fullscreen": bool(phone.get("fullscreen", False)),
            "orientation": str(phone.get("orientation", "auto")),
            "requirements": [str(n) for n in needs],
            "indexes": [str(u) for u in phone.get("index-urls", [])] or ["https://pypi.flet.dev"],
        },
    })


_have: set = set()


async def _install(wanted):
    import re

    import micropip

    for need in wanted:
        name = re.split(r"[^A-Za-z0-9._-]", need, maxsplit=1)[0].lower().replace("_", "-")
        if name in ("pywui", "pywui-core", "pydantic", "anyio", "typing-extensions") or need in _have:
            continue
        send("status", text=f"Installing {name}")
        sys.platform = _AsItIs.REAL
        try:
            await micropip.install(need)
            _have.add(need)
        except Exception as e:
            send("log", level="error", text=f"{name} can't be installed in a browser: {str(e).splitlines()[0]}\n")


def _misspelt(files):
    """A mistake that Python sees before it runs anything: what runs may go on."""
    for name, text in files.items():
        if name.endswith(".py") and name.startswith("src-python/") and isinstance(text, str):
            try:
                compile(text, name, "exec")
            except SyntaxError as e:
                return "".join(traceback.format_exception_only(e))
    return None


async def start(files, name):
    """Stop what runs, take these files, run `main()`."""
    global _main_task, _package, _console
    if wrong := _misspelt(files):
        send("failed", text=wrong)
        return False
    await stop()
    write(files)
    try:
        app, needs, client = _project()
        await _install(needs)
        module, function = app.split(":")
        _package = module
        src = str(PROJECT / "src-python")
        ours = {p.stem if p.is_file() else p.name for p in (PROJECT / "src-python").glob("*")}
        for key in list(sys.modules):
            if key.partition(".")[0] in ours or key.partition(".")[0] in ("pywui", "pywui_core", "pywui_plugins", "pywui_utils", "pywui_cli"):
                del sys.modules[key]
        if src not in sys.path:
            sys.path.insert(0, src)
        sys.dont_write_bytecode = True
        importlib.invalidate_caches()
        os.chdir(PROJECT)
        _become(name)
        sys._pywui_standalone = True
        sys.modules["__pywui_ext_mod__"] = _make_native()
        lib = importlib.import_module("pywui.lib")
        lib.run = _run
        mobile = importlib.import_module("pywui.mobile")
        mobile.MobilePlugin.call = _phone
        media = importlib.import_module("pywui._page_media")
        media.page_url = _page_url
        # services run beside the app, as on a computer: a tab has no other process
        background = importlib.import_module("pywui.background")
        background.IS_ANDROID = background.IS_IOS = False
        files_ = importlib.import_module("pywui.files")
        if not mobile.IS_MOBILE:
            files_.pick = _pick_on_computer
        loaded = importlib.import_module(module)
        _main_task = None
        getattr(loaded, function)()
        if _main_task is None:
            raise RuntimeError(f"`{app}` did not call `run(commands)`")
        _console = None
        send("client", files=_client(client))
        await _main_task
        return True
    except BaseException as e:
        if _main_task is not None:
            _main_task.close()
        send("failed", text=_explain(e))
        return False


def _page_url(path):
    import mimetypes

    kind = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
    return f"data:{kind};base64,{base64.b64encode(Path(path).read_bytes()).decode()}"


async def _pick_on_computer(kind="any", *, multiple=False):
    return await _pick("pick", {"filter": {"image": ["image/*"], "video": ["video/*"]}.get(kind, []), "multiple": multiple})


def _explain(error):
    """The traceback, from the first line of the app."""
    frames = traceback.extract_tb(error.__traceback__)
    ours = [f for f in frames if f.filename.startswith(str(PROJECT))]
    lines = traceback.format_list(ours) if ours else []
    text = "".join(["Traceback (most recent call last):\n", *lines] if lines else [])
    return (text + "".join(traceback.format_exception_only(error))).replace(f"{PROJECT}/", "")


async def invoke(id_, command, body, headers):
    from pywui import lib

    call = Invoke(id_, command, body, [(k.encode(), v.encode()) for k, v in headers.items()])
    if _handler is None:
        return call.reject("the app isn't running")
    if denied := lib._denied(_rules, call):
        return call.reject(denied)
    ours = command in _built_in and command not in _commands
    _keep(asyncio.get_running_loop().create_task((_built_in._async_invoke_handler if ours else _handler)(call)))


# --- the files the app writes stay for the time of the tab ---------------------

_saving_soon = None
_last = None
_given: dict = {}


def keep_soon():
    global _saving_soon
    if _saving_soon is None:
        _saving_soon = asyncio.get_running_loop().call_later(0.1, _save)


def _save():
    global _saving_soon, _last
    _saving_soon = None
    found, size = {}, 0
    for path in sorted(DATA.rglob("*")):
        if path.is_file():
            data = path.read_bytes()
            if path.parent.name == "Downloads" and _given.get(path) != data:  # the person looks for it there
                _given[path] = data
                send("download", name=path.name, b64=base64.b64encode(data).decode())
            size += len(data)
            if size > 1_500_000:  # sessionStorage holds about 5 MB
                break
            found[str(path.relative_to(DATA))] = base64.b64encode(data).decode()
    if found != _last:
        _last = found
        send("kept", files=found)


def restore(files):
    for name, data in files.items():
        path = DATA / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(base64.b64decode(data))
        _given[path] = path.read_bytes()


def swap(files):
    """The files of another project, or none."""
    global _last
    _last = None
    _given.clear()
    shutil.rmtree(DATA, ignore_errors=True)
    DATA.mkdir()
    restore(files or {})


# --- the prompt --------------------------------------------------------------


async def prompt(source):
    """Run a line, or several, among the names of the app. Returns what it says."""
    global _console
    if _console is None:
        module = sys.modules.get(_package)
        names = vars(module) if module else {"__name__": "__console__"}
        names.setdefault("app_handle", HANDLE)
        _console = names
    out = io.StringIO()
    old = sys.stdout
    try:
        tree = ast.parse(source, "<prompt>")
        last = ast.Expression(tree.body.pop().value) if tree.body and isinstance(tree.body[-1], ast.Expr) else None
        sys.stdout = out
        flags = ast.PyCF_ALLOW_TOP_LEVEL_AWAIT
        for part, mode in ((tree, "exec"), (last, "eval")):
            if part is None:
                continue
            value = eval(compile(part, "<prompt>", mode, flags), _console)  # noqa: S307
            if inspect.isawaitable(value):
                value = await value
            if mode == "eval" and value is not None:
                _console["_"] = value
                print(repr(value), file=out)
        keep_soon()
        return {"text": out.getvalue(), "ok": True}
    except BaseException as e:
        return {"text": out.getvalue() + "".join(traceback.format_exception_only(e)), "ok": False}
    finally:
        sys.stdout = old


def complete(text):
    """What may follow `text` at the prompt."""
    import re
    import rlcompleter

    module = sys.modules.get(_package)
    word = re.search(r"[\w.]*$", text).group()
    if not word:
        return []
    found, completer = [], rlcompleter.Completer(_console or (vars(module) if module else {}))
    while len(found) < 40 and (one := completer.complete(word, len(found))) is not None:
        found.append(one)
    return found


class _Log(logging.Handler):
    def emit(self, record):
        text = f"{record.levelname} {record.name}: {record.getMessage()}\n"
        if record.exc_info and record.exc_info[1]:
            text += _explain(record.exc_info[1])
        send("log", level="error" if record.levelno >= logging.ERROR else "warn" if record.levelno >= logging.WARNING else "info", text=text)


logging.basicConfig(level=logging.INFO, handlers=[_Log()], force=True)
logging.getLogger("asyncio").setLevel(logging.CRITICAL)
logging.getLogger("micropip").setLevel(logging.WARNING)
for folder in (PROJECT, DATA):
    folder.mkdir(exist_ok=True)
