bl_info = {
    "name": "3SI Studio 实时联动与模型导入",
    "author": "3SI Studio",
    "version": (1, 0, 0),
    "blender": (3, 6, 0),
    "location": "View3D > 侧边栏 (N) > 3SI 联动",
    "description": "将 Blender 当前视口实时同步到 3SI Studio 进行 AI 渲染，或一键导出 GLB 模型进 3SI 3D 视口",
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
import time
import urllib.error
import urllib.request
import uuid

import bpy


# ---------------------------------------------------------------------------
# 全局运行时状态
# ---------------------------------------------------------------------------

_STATE = {
    "live_follow": False,
    "status": "未同步",
    "last_sig": None,
    "pending_sig": None,
    "sig_changed_at": 0.0,
    "last_push_at": 0.0,
    "push_busy": False,
    "poll_stop": False,
    "poll_thread": None,
    "cmd_queue": queue.Queue(),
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


def _camera_signature():
    _, area, region = _find_view3d_context()
    if not area or not region:
        return None
    space = area.spaces.active
    rv3d = space.region_3d if space else None
    if not rv3d:
        return None
    m = rv3d.view_matrix
    vals = [round(m[r][c], 4) for r in range(4) for c in range(4)]
    cam_vals = []
    if rv3d.view_perspective == "CAMERA" and bpy.context.scene and bpy.context.scene.camera:
        cm = bpy.context.scene.camera.matrix_world
        cam_vals = [round(cm[r][c], 4) for r in range(4) for c in range(4)]
    return (
        rv3d.view_perspective,
        round(getattr(space, "lens", 50.0), 2),
        region.width,
        region.height,
        tuple(vals),
        tuple(cam_vals),
    )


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


def _sync_viewport_now():
    if _STATE["push_busy"]:
        return False, "正在同步中…"
    _STATE["push_busy"] = True
    try:
        image_data_url, camera_info = _capture_viewport_jpeg_data_url()
        payload = {
            "provider": "blender",
            "sceneName": _get_scene_name(),
            "sourcePath": bpy.data.filepath or "",
            "version": f"Blender {bpy.app.version_string}",
            "capabilities": ["viewport", "camera"],
            "camera": camera_info,
            "image": image_data_url,
        }
        _http_json("POST", "/v1/dcc/viewport", payload, timeout=6.0)
        now_str = datetime.datetime.now().strftime("%H:%M:%S")
        _STATE["status"] = f"已同步 {now_str}"
        _STATE["last_push_at"] = time.monotonic()
        _STATE["last_sig"] = _camera_signature()
        return True, _STATE["status"]
    except Exception as exc:
        _STATE["status"] = f"同步失败：{exc}"
        return False, str(exc)
    finally:
        _STATE["push_busy"] = False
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
            f"导出后仍达 {size_mb:.0f} MiB（超过 512 MiB 上限），建议使用上方的「同步当前视口到 3SI」实时联动模式，无需导出即可出图。"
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

def _poll_loop():
    while not _STATE["poll_stop"]:
        try:
            info = _load_bridge_info()
            if info:
                res = _http_json("GET", "/v1/dcc/commands/poll?provider=blender", timeout=2.0)
                cmd = res.get("command") if isinstance(res, dict) else None
                if isinstance(cmd, dict) and cmd.get("id"):
                    _STATE["cmd_queue"].put(cmd)
        except Exception:
            pass
        time.sleep(0.8)


def _ensure_poll_thread():
    t = _STATE.get("poll_thread")
    if t and t.is_alive():
        return
    _STATE["poll_stop"] = False
    t = threading.Thread(target=_poll_loop, name="ThreeSIBridgePoll", daemon=True)
    t.start()
    _STATE["poll_thread"] = t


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
    if _STATE["poll_stop"]:
        return None

    # 1. 处理 3SI 远程发来的指令（抓图 / 查场景 / 执行建模脚本）
    try:
        while True:
            cmd = _STATE["cmd_queue"].get_nowait()
            cmd_id = cmd.get("id")
            action = cmd.get("action")
            params = cmd.get("params") if isinstance(cmd.get("params"), dict) else {}
            try:
                if action == "capture_viewport":
                    ok, msg = _sync_viewport_now()
                    payload = {"id": cmd_id, "ok": ok, "error": None if ok else msg, "result": {"status": msg}}
                elif action == "get_scene_info":
                    data = _collect_scene_info()
                    payload = {"id": cmd_id, "ok": True, "data": data}
                elif action == "run_script":
                    data = _run_modeling_script(params)
                    _STATE["status"] = f"Agent 建模完成 {datetime.datetime.now().strftime('%H:%M:%S')}"
                    _tag_redraw_view3d()
                    payload = {"id": cmd_id, "ok": True, "data": data}
                else:
                    payload = {"id": cmd_id, "ok": False, "error": f"暂不支持的指令：{action}"}
            except Exception as exc:
                payload = {"id": cmd_id, "ok": False, "error": str(exc)[:1000]}
            try:
                _http_json("POST", "/v1/dcc/commands/result", payload, timeout=4.0)
            except Exception:
                pass
    except queue.Empty:
        pass

    # 2. 实时跟随：检测镜头变动并等停稳 0.35s 后再推送（旋转中途不卡顿）
    if _STATE["live_follow"] and not _STATE["push_busy"]:
        sig = _camera_signature()
        now = time.monotonic()
        if sig is not None and sig != _STATE["last_sig"]:
            if sig != _STATE["pending_sig"]:
                _STATE["pending_sig"] = sig
                _STATE["sig_changed_at"] = now
            elif now - _STATE["sig_changed_at"] >= 0.35 and now - _STATE["last_push_at"] >= 0.45:
                _STATE["pending_sig"] = None
                _STATE["sig_changed_at"] = 0.0
                _sync_viewport_now()
        else:
            _STATE["pending_sig"] = None
            _STATE["sig_changed_at"] = 0.0

    return 0.35


# ---------------------------------------------------------------------------
# Blender Operators & UI Panel
# ---------------------------------------------------------------------------

class THREESI_OT_sync_viewport(bpy.types.Operator):
    bl_idname = "threesi.sync_viewport"
    bl_label = "同步当前视口到 3SI"
    bl_description = "抓取当前 3D 视口画面并实时推送到 3SI Studio"

    def execute(self, context):
        ok, msg = _sync_viewport_now()
        if ok:
            self.report({"INFO"}, f"3SI 实时视口{msg}")
            return {"FINISHED"}
        self.report({"ERROR"}, msg)
        return {"CANCELLED"}


class THREESI_OT_toggle_follow(bpy.types.Operator):
    bl_idname = "threesi.toggle_follow"
    bl_label = "实时跟随镜头"
    bl_description = "开启后，旋转/移动 Blender 镜头时自动同步最新画面到 3SI Studio"

    def execute(self, context):
        _STATE["live_follow"] = not _STATE["live_follow"]
        if _STATE["live_follow"]:
            ok, msg = _sync_viewport_now()
            if not ok:
                _STATE["live_follow"] = False
                self.report({"ERROR"}, msg)
                return {"CANCELLED"}
            self.report({"INFO"}, "已开启 3SI 实时跟随")
        else:
            _STATE["status"] = "已停止实时跟随"
            self.report({"INFO"}, "已关闭 3SI 实时跟随")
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
        box.label(text="实时画面联动（免导出）")
        col = box.column(align=True)
        col.scale_y = 1.25
        col.operator("threesi.sync_viewport", icon="RENDER_STILL")
        follow_text = "停止实时跟随" if _STATE["live_follow"] else "开启实时跟随（自动同步镜头）"
        follow_icon = "PAUSE" if _STATE["live_follow"] else "PLAY"
        col.operator("threesi.toggle_follow", text=follow_text, icon=follow_icon, depress=_STATE["live_follow"])

        box2 = layout.box()
        box2.label(text="完整模型导入（3D 视口）")
        col2 = box2.column(align=True)
        col2.scale_y = 1.2
        col2.operator("threesi.export_model", icon="EXPORT")

        layout.label(text="提示：请保持 3SI 桌面端处于打开状态", icon="INFO")


_CLASSES = (
    THREESI_OT_sync_viewport,
    THREESI_OT_toggle_follow,
    THREESI_OT_export_model,
    VIEW3D_PT_threesi_bridge,
)


def register():
    for cls in _CLASSES:
        bpy.utils.register_class(cls)
    _ensure_poll_thread()
    if not bpy.app.timers.is_registered(_main_timer_tick):
        bpy.app.timers.register(_main_timer_tick, first_interval=0.5, persistent=True)


def unregister():
    _STATE["poll_stop"] = True
    _STATE["live_follow"] = False
    if bpy.app.timers.is_registered(_main_timer_tick):
        bpy.app.timers.unregister(_main_timer_tick)
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
