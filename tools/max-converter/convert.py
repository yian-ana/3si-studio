# SPDX-FileCopyrightText: 2026 3SI Studio
# SPDX-License-Identifier: GPL-3.0-or-later
"""Standalone Blender batch job. Only the caller's input and output paths are exchanged."""
import json
import os
import re
import sys
from pathlib import Path

import bpy

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path[:0] = [str(here / "runtime"), str(here)]
import maxdrop
import compat_zstd
from maxdrop.reader import scene, metadata
from maxdrop.reader.controllers import transforms
from maxdrop.convert import textures

source, output, *dirs = [Path(p).resolve() for p in sys.argv[sys.argv.index("--")+1:]]
roots = [source.parent, *dirs]
stats = dict(approximate=[], missing=[], relinked=[], simplified=[], broken=[], resized=0)
def stage(name):
    print("3SI_STAGE " + name, flush=True)

def safe_asset(p):
    return any(p.is_relative_to(root) for root in roots)

def restrict_lookup():
    # Never follow a saved workstation path, or the parent of a supplied folder.
    init = textures.TextureIndex.__init__
    walk = textures.TextureIndex._roots
    find = textures.TextureIndex._find

    def prepare(self, path, user_dirs=(), *args, **kwargs):
        init(self, path, [str(x) for x in dirs], *args, **kwargs)
        self._is_local_drive = lambda path: False

    def search(self, rule, budget):
        if rule != textures.SIBLING:
            yield from walk(self, rule, budget)

    def match(self, path, resolved):
        found = find(self, path, resolved)
        if found:
            return found if safe_asset(Path(found.path).resolve()) else None
        # Only recover a changed file extension if the stem has a unique match.
        name = textures.pathnames.base_name(path) or textures.pathnames.base_name(resolved)
        stem, ext = os.path.splitext(name)
        types = ('.jpg','.jpeg','.png','.tif','.tiff','.bmp','.webp')
        if not stem or ext.lower() not in types:
            return None
        choices = [(idx.get(textures.name_key(stem+e)), rule)
                   for rule in (textures.SCENE, textures.USER)
                   for idx in [self._tier(rule)] for e in types]
        hits = [(p,rule) for p,rule in choices if p and safe_asset(Path(p).resolve())]
        if len(hits) == 1:
            p,rule = hits[0]
            stats["relinked"].append(name)
            return textures.Found(p, rule)
        return None

    textures.TextureIndex.__init__ = prepare
    textures.TextureIndex._roots = search
    textures.TextureIndex._find = match

def recover_geometry():
    # Keep a visible operand rather than an empty for unsupported ProBoolean nodes.
    # Never apply a world transform twice or claim the cut surfaces were reconstructed.
    read = scene.Scene.from_file
    def decode(cls, cf, *args, **kwargs):
        sc = read(cf, *args, **kwargs)
        try:
            props = metadata.property_sets(cf.open(metadata.DOC_SUMMARY).read(), metadata.WANTED)
            groups = metadata.groups(props[metadata.FMTID_DOC_SUMMARY])
            for label in ('场景总计','Scene Totals'):
                for line in groups.get(label, []):
                    match = re.match(r'(?:对象|Objects)\s*:\s*(\d+)',line)
                    if match:
                        stats['sourceObjects'] = int(match[1])
        except (KeyError, ValueError, metadata.MetadataError):
            pass
        for i in sc.node_indices:
            try:
                node = sc.node(i)
                if node.object is None:
                    continue
                entry = sc.entry(node.object)
                if not entry or entry.name.lower() != 'proboolean':
                    continue
                refs = sc.refs(node.object)
                first = refs.get(0)
                if first is None or first == node.object or not sc.entry(first):
                    continue
                if sc.entry(first).name.lower() not in ('可编辑多边形','可编辑网格','editable poly','editable mesh'):
                    continue
                if 1 in refs:
                    mat,issues = transforms.matrix(sc,refs[1])
                    if issues or any(abs(v-int(x==y))>1e-5 for x,row in enumerate(mat) for y,v in enumerate(row)):
                        continue
                node.refs[scene.SLOT_OBJECT] = first
                stats['approximate'].append(node.name)
            except (IndexError, ValueError, KeyError, scene.ChunkError):
                continue
        return sc
    scene.Scene.from_file = classmethod(decode)

def texture_candidates(socket, seen):
    for link in socket.links:
        node = link.from_node
        if node in seen or len(seen)>64:
            continue
        seen.add(node)
        if node.type=='TEX_IMAGE' and node.image:
            yield node
        elif node.type not in ('TEX_COORD','UVMAP','MAPPING','NORMAL_MAP','BUMP'):
            for item in node.inputs:
                if item.type in ('RGBA','VALUE') and item.name not in ('Fac','Factor','Alpha'):
                    yield from texture_candidates(item,seen)

def materials():
    for image in bpy.data.images:
        if image.source!='FILE' or not image.filepath:
            continue
        p=Path(bpy.path.abspath(image.filepath)).resolve()
        if not safe_asset(p):
            raise ValueError("Unexpected external texture")
        try:
            w,h=image.size
            if not min(w,h):
                raise ValueError("Empty image")
            if max(w,h)>1024:
                s=1024/max(w,h)
                image.scale(max(1,round(w*s)),max(1,round(h*s)))
                stats['resized']+=1
        except (RuntimeError, ValueError):
            stats['broken'].append(p.name)
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        tree=mat.node_tree
        for node in list(tree.nodes):
            if node.type!='BSDF_PRINCIPLED':
                continue
            color=node.inputs.get('Base Color')
            if not color or not color.is_linked or color.links[0].from_node.type in ('TEX_IMAGE','MIX','MIX_RGB'):
                continue
            images=list(texture_candidates(color,set()))
            if len(images)==1 and images[0].image.size[0]:
                tree.links.new(images[0].outputs['Color'],color)
                stats['simplified'].append(mat.name)

def collect_report():
    report='\n'.join(t.as_string() for t in bpy.data.texts if t.name.startswith('MaxDrop Report'))
    lines=report.splitlines()
    for idx,line in enumerate(lines):
        if 'Textures not found:' in line:
            count=int(line.rsplit(':',1)[1])
            stats['missing']=[re.split(r'[/\\]',item.strip())[-1][:240] for item in lines[idx+1:idx+count+1]]
    for key,label in [('found','Textures found'),('groups','Groups'),('geometryWarnings','Geometry errors'),('materialWarnings','Material problems')]:
        match=re.search(re.escape(label)+r':\s*(\d+)',report)
        stats[key]=int(match[1]) if match else 0
    stats['warnings']=[s.strip()[:320] for s in lines if any(x in s for x in
        ('Placeholders (empties)','Material classes without','Map classes without','Modifiers not applied','Maps peeled','Procedural maps drawn'))]

def main():
    if source.suffix.lower()!='.max' or output.suffix.lower()!='.glb' or output.exists():
        raise ValueError('Expected a MAX input and a new GLB output')
    compat_zstd.install()
    restrict_lookup()
    recover_geometry()
    import mesh_repair
    mesh_repair.install(stats)
    maxdrop.register()
    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.world=bpy.data.worlds.new('Preview')
        stage('reading')
        res=bpy.ops.import_scene.maxdrop(filepath=str(source),use_image_search=True)
        collect_report()
        meshes=[o for o in bpy.context.scene.objects if o.type=='MESH' and len(o.data.polygons)]
        stats.update(meshes=len(meshes),cameras=len(bpy.data.cameras),materials=len(bpy.data.materials),
                     faces=sum(len(o.data.polygons) for o in meshes),uv=sum(bool(o.data.uv_layers) for o in meshes))
        if 'FINISHED' not in res or not meshes:
            stage('empty')
            raise ValueError('No convertible meshes')
        stage('textures')
        materials()
        stage('export')
        res=bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',export_materials='EXPORT',
            export_animations=False,export_cameras=True,export_lights=False,export_image_format='AUTO',export_yup=True)
        if 'FINISHED' not in res:
            raise ValueError('Export failed')
        output.with_suffix('.json').write_text(json.dumps(stats,ensure_ascii=False),encoding='utf8')
        stage('complete')
    finally:
        maxdrop.unregister()

if __name__=='__main__':
    main()
