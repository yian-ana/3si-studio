bl_info = {
    "name": "3SI Studio 视口同步与模型导入",
    "author": "3SI Studio",
    "version": (1, 0, 0),
    "blender": (3, 6, 0),
    "location": "View3D > 侧边栏 (N) > 3SI 联动",
    "description": "将 Blender 当前视口手动同步到 3SI Studio 进行 AI 渲染，或一键导出 GLB 模型进 3SI 3D 视口",
    "category": "Import-Export",
}

import base64
import datetime
import json
import math
import os
import queue
import tempfile
import threading
import urllib.error
import urllib.request
import uuid

import bpy


# ---------------------------------------------------------------------------
# 全局运行时状态
# ---------------------------------------------------------------------------

_STATE = {
    "status": "未同步",
    "upload": None,
    "session": None,
    "stop": None,
    "cmd_queue": None,
    "results": None,
}


def _threesi_appdata_dir():
    local_app = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(local_app, "3SI-Bridge")


def _load_bridge_info():
    bridge_file = os.path.join(_threesi_appdata_dir(), "dcc-bridge.json")
    if not os.path.isfile(bridge_file):
        return None
    try:
        with open(bridge_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        port = int(data.get("port", 0))
        token = str(data.get("token", "")).strip()
        if port > 0 and token:
            return {"port": port, "token": token}
    except Exception:
        pass
    return None


def _http_json(method, path, payload=None, timeout=4.0):
    info = _load_bridge_info()
    if not info:
        raise RuntimeError("未检测到运行中的 3SI 桌面端，请先打开 3SI Studio。")
    url = f"http://127.0.0.1:{info['port']}{path}"
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    headers = {"X-3SI-Bridge-Token": info["token"]}
    if data is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else {}


def _find_view3d_context():
    area = bpy.context.area
    if area and area.type == "VIEW_3D":
        for region in area.regions:
            if region.type == "WINDOW":
                return bpy.context.window, area, region
    wm = bpy.context.window_manager
    if not wm:
        return None, None, None
    for win in wm.windows:
        screen = win.screen
        if not screen:
            continue
        best = None
        best_area_size = -1
        for area in screen.areas:
            if area.type != "VIEW_3D":
                continue
            window_region = None
            for region in area.regions:
                if region.type == "WINDOW":
                    window_region = region
                    break
            if not window_region:
                continue
            sz = area.width * area.height
            if sz > best_area_size:
                best_area_size = sz
                best = (win, area, window_region)
        if best:
            return best
    return None, None, None


def _get_scene_name():
    filepath = bpy.data.filepath
    if filepath:
        name = os.path.splitext(os.path.basename(filepath))[0].strip()
        if name:
            return name
    scene_name = bpy.context.scene.name if bpy.context.scene else "BlenderScene"
    return scene_name.strip() or "BlenderScene"


def _extract_camera_info(area, region):
    space = area.spaces.active
    rv3d = space.region_3d if space else None
    info = {
        "width": int(region.width),
        "height": int(region.height),
    }
    if not rv3d:
        return info

    try:
        if rv3d.view_perspective == "CAMERA" and bpy.context.scene and bpy.context.scene.camera:
            cam_obj = bpy.context.scene.camera
            info["name"] = cam_obj.name
            mat = cam_obj.matrix_world
            pos = mat.translation
            forward = (mat.to_3x3() @ (bpy.context.scene.cursor.location * 0.0 + _vec3(0.0, 0.0, -1.0))).normalized()
            target = pos + forward * 5.0
            info["position"] = [round(pos.x, 4), round(pos.y, 4), round(pos.z, 4)]
            info["target"] = [round(target.x, 4), round(target.y, 4), round(target.z, 4)]
            if cam_obj.data and hasattr(cam_obj.data, "angle"):
                info["fov"] = round(math.degrees(cam_obj.data.angle), 2)
        else:
            info["name"] = "Viewport"
            inv = rv3d.view_matrix.inverted()
            pos = inv.translation
            target = rv3d.view_location
            info["position"] = [round(pos.x, 4), round(pos.y, 4), round(pos.z, 4)]
            info["target"] = [round(target.x, 4), round(target.y, 4), round(target.z, 4)]
            lens = getattr(space, "lens", 50.0) or 50.0
            info["fov"] = round(2.0 * math.degrees(math.atan(18.0 / max(1.0, lens))), 2)
    except Exception:
        pass
    return info


def _vec3(x, y, z):
    from mathutils import Vector
    return Vector((x, y, z))


def _capture_viewport_jpeg_data_url():
    win, area, region = _find_view3d_context()
    if not win or not area or not region:
        raise RuntimeError("未找到可用的 3D 视口，请保持至少一个 3D 视图窗口打开。")

    scene = bpy.context.scene
    render = scene.render
    space = area.spaces.active

    orig_filepath = render.filepath
    orig_format = render.image_settings.file_format
    orig_quality = render.image_settings.quality
    orig_res_x = render.resolution_x
    orig_res_y = render.resolution_y
    orig_pct = render.resolution_percentage
    orig_overlays = space.overlay.show_overlays if hasattr(space, "overlay") else True
    orig_gizmo = space.show_gizmo if hasattr(space, "show_gizmo") else True

    tmp_fd, tmp_path = tempfile.mkstemp(prefix="threesi_bl_", suffix=".jpg")
    os.close(tmp_fd)

    try:
        # 相机视角下保持场景相机原始画幅比例；自由透视视角按当前视口窗口比例输出（长边不超过 1920）
        rv3d = space.region_3d if space else None
        in_camera_view = bool(rv3d and rv3d.view_perspective == "CAMERA" and scene.camera)
        if in_camera_view and orig_res_x > 0 and orig_res_y > 0:
            w = max(320, int(orig_res_x))
            h = max(240, int(orig_res_y))
        else:
            w = max(320, int(region.width))
            h = max(240, int(region.height))
        long_edge = max(w, h)
        if long_edge > 1920:
            scale = 1920.0 / float(long_edge)
            w = max(320, int(round(w * scale)))
            h = max(240, int(round(h * scale)))

        render.filepath = tmp_path
        render.image_settings.file_format = "JPEG"
        render.image_settings.quality = 92
        render.resolution_x = w
        render.resolution_y = h
        render.resolution_percentage = 100
        if hasattr(space, "overlay"):
            space.overlay.show_overlays = False
        if hasattr(space, "show_gizmo"):
            space.show_gizmo = False

        with bpy.context.temp_override(window=win, area=area, region=region):
            bpy.ops.render.opengl(write_still=True, view_context=True)

        if not os.path.isfile(tmp_path) or os.path.getsize(tmp_path) < 64:
            raise RuntimeError("Blender 视口抓图失败，请确认 3D 视口处于可见状态。")

        with open(tmp_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        camera_info = _extract_camera_info(area, region)
        camera_info["width"] = w
        camera_info["height"] = h
        return f"data:image/jpeg;base64,{b64}", camera_info
    finally:
        render.filepath = orig_filepath
        render.image_settings.file_format = orig_format
        render.image_settings.quality = orig_quality
        render.resolution_x = orig_res_x
        render.resolution_y = orig_res_y
        render.resolution_percentage = orig_pct
        if hasattr(space, "overlay"):
            space.overlay.show_overlays = orig_overlays
        if hasattr(space, "show_gizmo"):
            space.show_gizmo = orig_gizmo
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


def _upload_viewport(payload, results):
    # No bpy calls on the network thread.
    try:
        _http_json("POST", "/v1/dcc/viewport", payload, timeout=6.0)
        results.put("已同步 " + datetime.datetime.now().strftime("%H:%M:%S"))
    except Exception as exc:
        results.put(f"同步失败：{exc}")


def _finish_upload():
    try:
        _STATE["status"] = _STATE["upload"].get_nowait()
    except queue.Empty:
        return 0.1
    _STATE["upload"] = None
    _tag_redraw_view3d()
    return None


def _sync_viewport_now():
    if _STATE["upload"] is not None:
        return False, "正在同步中…"
    try:
        if not _load_bridge_info():
            raise RuntimeError("请先打开 3SI Studio。")
        image_data_url, camera_info = _capture_viewport_jpeg_data_url()
        payload = {
            "provider": "blender",
            "sceneName": _get_scene_name(),
            "sourcePath": bpy.data.filepath or "",
            "version": f"Blender {bpy.app.version_string}",
            "capabilities": ["manual-viewport", "camera"],
            "camera": camera_info,
            "image": image_data_url,
        }
        results = _STATE["upload"] = queue.Queue()
        _STATE["status"] = "正在同步当前视口…"
        threading.Thread(target=_upload_viewport, args=(payload, results), daemon=True).start()
        bpy.app.timers.register(_finish_upload, first_interval=0.1, persistent=True)
        return True, _STATE["status"]
    except Exception as exc:
        _STATE["upload"] = None
        _STATE["status"] = f"同步失败：{exc}"
        return False, str(exc)
    finally:
        _tag_redraw_view3d()


def _export_glb_to_3si():
    inbox_dir = os.path.join(_threesi_appdata_dir(), "BlenderBridge")
    os.makedirs(inbox_dir, exist_ok=True)

    scene_name = _get_scene_name()
    ticket_id = str(uuid.uuid4())
    glb_path = os.path.join(inbox_dir, f"{ticket_id}.glb")
    manifest_path = os.path.join(inbox_dir, f"{ticket_id}.json")

    source_path = os.path.abspath(bpy.data.filepath) if bpy.data.filepath else ""
    if not source_path or not source_path.lower().endswith(".blend"):
        safe_name = "".join(ch if ch not in '\\/:*?"<>|' else "_" for ch in scene_name) or "BlenderScene"
        source_path = os.path.abspath(os.path.join(inbox_dir, f"{safe_name}.blend"))

    desired_kwargs = {
        "filepath": glb_path,
        "export_format": "GLB",
        "use_visible": True,
        "export_yup": True,
        "export_apply": True,
        "export_cameras": True,
        "export_materials": "EXPORT",
        "export_image_format": "JPEG",
        "export_image_quality": 82,
        "export_jpeg_quality": 82,
        "export_draco_mesh_compression_enable": True,
        "export_draco_mesh_compression_level": 6,
        "export_animations": False,
        "export_skins": False,
        "export_morph": False,
    }
    try:
        supported_keys = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
        export_kwargs = {k: v for k, v in desired_kwargs.items() if k in supported_keys}
    except Exception:
        export_kwargs = {
            "filepath": glb_path,
            "export_format": "GLB",
            "use_visible": True,
            "export_image_format": "JPEG",
            "export_draco_mesh_compression_enable": True,
            "export_animations": False,
        }
    bpy.ops.export_scene.gltf(**export_kwargs)

    if not os.path.isfile(glb_path) or os.path.getsize(glb_path) < 20:
        raise RuntimeError("GLB 导出失败，请确认场景中包含可导出的模型。")

    size_mb = os.path.getsize(glb_path) / (1024.0 * 1024.0)
    if size_mb > 512.0:
        try:
            os.remove(glb_path)
        except Exception:
            pass
        raise RuntimeError(
            f"导出后仍达 {size_mb:.0f} MiB（超过 512 MiB 上限），建议使用上方的「同步当前视口到 3SI」视口同步模式，无需导出即可出图。"
        )

    manifest = {
        "version": 1,
        "source": source_path,
        "name": scene_name,
    }
    pending_manifest = manifest_path + ".pending"
    with open(pending_manifest, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    os.replace(pending_manifest, manifest_path)

    now_str = datetime.datetime.now().strftime("%H:%M:%S")
    _STATE["status"] = f"已导出模型 {now_str}"
    _tag_redraw_view3d()
    return scene_name


def _tag_redraw_view3d():
    wm = bpy.context.window_manager
    if not wm:
        return
    for win in wm.windows:
        if not win.screen:
            continue
        for area in win.screen.areas:
            if area.type == "VIEW_3D":
                area.tag_redraw()


# ---------------------------------------------------------------------------
# 后台远程指令轮询线程（不阻塞 Blender UI）+ 主线程 Timer 执行
# ---------------------------------------------------------------------------

def _poll_loop(session, stop, commands, results):
    while not stop.is_set():
        try:
            if not _load_bridge_info():
                stop.wait(1.0)
                continue
            res = _http_json("GET", f"/v1/dcc/commands/poll?provider=blender&session={session}", timeout=2.0)
            cmd = res.get("command") if isinstance(res, dict) else None
            if isinstance(cmd, dict) and cmd.get("id") and not stop.is_set():
                commands.put(cmd)
                while not stop.is_set():
                    try:
                        payload = results.get(timeout=0.2)
                    except queue.Empty:
                        continue
                    if not stop.is_set():
                        _http_json("POST", "/v1/dcc/commands/result", payload, timeout=4.0)
                    break
        except Exception:
            pass
        stop.wait(0.8)


def _stop_modeling():
    if _STATE["stop"] is not None:
        _STATE["stop"].set()
    _STATE.update(session=None, stop=None, cmd_queue=None, results=None)
    if bpy.app.timers.is_registered(_main_timer_tick):
        bpy.app.timers.unregister(_main_timer_tick)


def _start_modeling():
    session, stop = uuid.uuid4().hex, threading.Event()
    commands, results = queue.Queue(), queue.Queue()
    _STATE.update(session=session, stop=stop, cmd_queue=commands, results=results)
    bpy.app.timers.register(_main_timer_tick, first_interval=0.3, persistent=True)
    threading.Thread(target=_poll_loop, args=(session, stop, commands, results),
                     name="ThreeSIBridgePoll", daemon=True).start()


def _collect_scene_info():
    scene = bpy.context.scene
    objs = []
    for obj in list(scene.objects)[:100]:
        loc = [round(v * 1000.0, 1) for v in obj.location]
        dim = [round(v * 1000.0, 1) for v in obj.dimensions]
        objs.append({
            "name": obj.name,
            "type": obj.type,
            "locationMm": loc,
            "sizeMm": dim,
            "visible": obj.visible_get(),
            "materials": [m.name for m in getattr(obj.data, "materials", []) if m][:8],
        })
    cam = scene.camera
    return {
        "sceneName": os.path.splitext(os.path.basename(bpy.data.filepath))[0] if bpy.data.filepath else scene.name,
        "sourcePath": bpy.data.filepath or "",
        "version": f"Blender {bpy.app.version_string}",
        "unitHint": "Blender bpy 内部默认单位为米(m)，例如 3000mm = 3.0；返回尺寸均为毫米(mm)",
        "objectCount": len(scene.objects),
        "selected": [o.name for o in bpy.context.selected_objects][:30],
        "objects": objs,
        "collections": [c.name for c in bpy.data.collections][:40],
        "materials": [m.name for m in bpy.data.materials][:60],
        "activeCamera": cam.name if cam else None,
    }


def _run_modeling_script(params):
    import base64
    import io
    import re
    import contextlib

    script = str(params.get("script") or "")
    if not script.strip() and params.get("scriptB64"):
        script = base64.b64decode(str(params.get("scriptB64"))).decode("utf-8", errors="replace")
    if not script.strip():
        raise ValueError("建模脚本不能为空。")
    if re.search(r"\b(subprocess|os\.system|os\.remove|os\.unlink|shutil\.rmtree|eval\s*\(|__import__\s*\(\s*['\"]subprocess)", script):
        raise ValueError("脚本包含被禁止的系统命令。")

    desc = str(params.get("description") or "3SI Agent 建模").strip()[:60] or "3SI Agent 建模"
    try:
        bpy.ops.ed.undo_push(message=desc)
    except Exception:
        pass

    stdout_buf = io.StringIO()
    ns = {"bpy": bpy, "math": math, "bmesh": __import__("bmesh"), "mathutils": __import__("mathutils")}
    with contextlib.redirect_stdout(stdout_buf):
        exec(compile(script, "<3si-agent>", "exec"), ns, ns)

    try:
        bpy.ops.ed.undo_push(message=desc)
    except Exception:
        pass
    _tag_redraw_view3d()
    out = stdout_buf.getvalue().strip()
    return {
        "output": (out or str(ns.get("result", "ok")))[:2000],
        "objectCount": len(bpy.context.scene.objects),
    }


def _main_timer_tick():
    if not _STATE["session"]:
        return None
    try:
        cmd = _STATE["cmd_queue"].get_nowait()
    except queue.Empty:
        return 0.3
    action = cmd.get("action")
    try:
        if action == "get_scene_info":
            data = _collect_scene_info()
        elif action == "run_script":
            data = _run_modeling_script(cmd.get("params") or {})
        else:
            raise RuntimeError(f"暂不支持的指令：{action}")
        payload = {"id": cmd["id"], "ok": True, "data": data}
    except Exception as exc:
        payload = {"id": cmd["id"], "ok": False, "error": str(exc)[:1000]}
    _STATE["results"].put(payload)
    return 0.3


class THREESI_OT_sync_viewport(bpy.types.Operator):
    bl_idname = "threesi.sync_viewport"
    bl_label = "同步当前视口到 3SI"
    bl_description = "只发送当前视口画面一次，不导出模型"

    def execute(self, context):
        ok, msg = _sync_viewport_now()
        if ok:
            self.report({"INFO"}, msg)
            return {"FINISHED"}
        self.report({"ERROR"}, msg)
        return {"CANCELLED"}


class THREESI_OT_toggle_modeling(bpy.types.Operator):
    bl_idname = "threesi.toggle_modeling"
    bl_label = "AI 建模连接"
    bl_description = "允许 3SI 读取场景信息并执行建模脚本，默认关闭，仅本次会话有效"

    def execute(self, context):
        if _STATE["session"]:
            _stop_modeling()
        else:
            _start_modeling()
        _tag_redraw_view3d()
        return {"FINISHED"}


class THREESI_OT_export_model(bpy.types.Operator):
    bl_idname = "threesi.export_model"
    bl_label = "导出模型到 3SI（.glb）"
    bl_description = "导出当前场景为 GLB 并自动发送到 3SI Studio 3D 视口"

    def execute(self, context):
        try:
            name = _export_glb_to_3si()
            self.report({"INFO"}, f"已发送「{name}」到 3SI Studio，请切回 3SI 查看导入进度。")
            return {"FINISHED"}
        except Exception as exc:
            _STATE["status"] = f"导出失败：{exc}"
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}


class VIEW3D_PT_threesi_bridge(bpy.types.Panel):
    bl_label = "3SI Studio 联动"
    bl_idname = "VIEW3D_PT_threesi_bridge"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "3SI 联动"

    def draw(self, context):
        layout = self.layout
        layout.label(text=f"状态：{_STATE['status']}")

        box = layout.box()
        box.label(text="手动同步视口（免导出）")
        col = box.column(align=True)
        col.scale_y = 1.25
        col.operator("threesi.sync_viewport", icon="RENDER_STILL")

        box2 = layout.box()
        box2.label(text="完整模型导入（3D 视口）")
        col2 = box2.column(align=True)
        col2.scale_y = 1.2
        col2.operator("threesi.export_model", icon="EXPORT")

        enabled = bool(_STATE["session"])
        layout.operator("threesi.toggle_modeling", text="关闭 AI 建模连接" if enabled else "开启 AI 建模连接", depress=enabled)
        layout.label(text="提示：请保持 3SI 桌面端处于打开状态", icon="INFO")


_CLASSES = (
    THREESI_OT_sync_viewport,
    THREESI_OT_toggle_modeling,
    THREESI_OT_export_model,
    VIEW3D_PT_threesi_bridge,
)


def register():
    for cls in _CLASSES:
        bpy.utils.register_class(cls)


def unregister():
    _stop_modeling()
    if bpy.app.timers.is_registered(_finish_upload):
        bpy.app.timers.unregister(_finish_upload)
    _STATE["upload"] = None
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
