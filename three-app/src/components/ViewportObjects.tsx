import { useLayoutEffect, useMemo, useRef } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import * as T from 'three';
import type { ViewportEditor } from './ViewportTools';
import type { Vector3Tuple } from '../types';

export function visibleInTree(node: T.Object3D | null) {
  for (let p = node; p; p = p.parent) if (!p.visible) return false;
  return true;
}

// Use the same child indices as materialRegionPath. Never splice the source tree:
// removing a sibling would invalidate all subsequent paths and material bindings.
export function pickObject(event: ThreeEvent<MouseEvent>, editor?: ViewportEditor) {
  if (!editor?.pick || event.delta > 4 || event.button !== 0 || editor.moving) return;
  const mesh = event.object;
  let path = mesh.userData.materialRegionPath as string;
  if (!path || !visibleInTree(mesh)) return;
  const levels = [];
  let at = -1;
  for (let node:T.Object3D | null = mesh; node && path && path !== 'glb'; node = node.parent) {
    // Max scene groups typically wrap both upholstery and the frame. A glTF
    // multi-material primitive can have an additional wrapper below that group.
    if (at < 0 && /^(组|group[\s_.-]*\d)/i.test(node.name)) at = levels.length;
    levels.push({path, name:node.name});
    const cut = path.lastIndexOf('/');
    path = cut < 0 ? '' : path.slice(0,cut);
  }
  if (!levels.length) return;
  if (at < 0) at = mesh.parent instanceof T.Group && levels.length > 1 ? 1 : 0;
  editor.pick({levels,at}, Boolean(event.ctrlKey || event.metaKey));
}

function localOffset(node:T.Object3D, delta:T.Vector3) {
  const parent = node.parent;
  if (!parent) return delta.clone();
  parent.updateWorldMatrix(true,false);
  return delta.clone().applyMatrix3(new T.Matrix3().setFromMatrix4(parent.matrixWorld).invert());
}

const MAX_OUTLINE_BOXES = 48;

export function ViewportObjects({editor, model, objects, view}:{
  editor:ViewportEditor; model:unknown; objects:unknown; view:string;
}) {
  const {scene,gl,camera} = useThree();
  const groupRef = useRef<T.Group>(null);
  const targetPaths = editor.targets.map((t) => t.path);
  const targetSignature = targetPaths.join('|');
  const {data,visibility,moving,move} = editor;
  const geometry = useMemo(()=>{
    const cube = new T.BoxGeometry();
    const edges = new T.EdgesGeometry(cube);
    cube.dispose();
    return edges;
  },[]);
  const lineMaterial = useMemo(() => new T.LineBasicMaterial({
    color: '#38dcd4',
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: true,
  }), []);
  useLayoutEffect(() => () => {
    geometry.dispose();
    lineMaterial.dispose();
  }, [geometry, lineMaterial]);
  const index = useRef(new Map<string,T.Object3D>());
  useLayoutEffect(()=>{
    const nodes = index.current;
    nodes.clear();
    scene.traverse(node=>{
      let id = node.userData.materialRegionPath;
      let current:T.Object3D | null = node;
      if (!id || !((node as T.Mesh).isMesh) || node.userData.captureExcluded) return;
      while (current && id && id !== 'glb' && !nodes.has(id)) {
        nodes.set(id,current);
        const slash = id.lastIndexOf('/');
        id = slash < 0 ? '' : id.slice(0,slash);
        current = current.parent;
      }
    });
    return () => nodes.clear();
  }, [scene,model,objects]);

  useLayoutEffect(()=>{
    const nodes = index.current;
    const hidden = new Set([...data.removed,...(visibility.hidden ?? [])]);
    const reset: (()=>void)[] = [];
    for (const id of new Set([...hidden,...Object.keys(data.offsets)])) {
      const node = nodes.get(id);
      if (!node) continue;
      const original = node.position.clone(), visible = node.visible;
      if (hidden.has(id)) node.visible = false;
      if (data.offsets[id]) node.position.add(localOffset(node,new T.Vector3().fromArray(data.offsets[id])));
      reset.push(()=>{node.visible=visible;node.position.copy(original);});
    }

    const boxGroup = groupRef.current;
    if (boxGroup) {
      boxGroup.position.set(0, 0, 0);
      while (boxGroup.children.length > 0) {
        boxGroup.remove(boxGroup.children[0]);
      }
    }

    const activeEntries: { node: T.Object3D; start: T.Vector3; bounds: T.Box3 }[] = [];
    const totalBounds = new T.Box3();
    for (const p of targetPaths) {
      const node = nodes.get(p);
      if (!node || !visibleInTree(node)) continue;
      const bounds = new T.Box3();
      node.updateWorldMatrix(true, true);
      node.traverseVisible((child) => {
        const mesh = child as T.Mesh;
        if (!mesh.isMesh) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (mesh.geometry.boundingBox) bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
      });
      if (bounds.isEmpty()) continue;
      totalBounds.union(bounds);
      activeEntries.push({ node, start: node.position.clone(), bounds });
    }

    if (boxGroup && activeEntries.length > 0) {
      const boxesToDraw = activeEntries.length <= MAX_OUTLINE_BOXES
        ? activeEntries.map((e) => e.bounds)
        : [totalBounds];
      for (const b of boxesToDraw) {
        const seg = new T.LineSegments(geometry, lineMaterial);
        seg.renderOrder = 1000;
        seg.userData = { captureExcluded: true };
        b.getCenter(seg.position);
        b.getSize(seg.scale).addScalar(0.004);
        boxGroup.add(seg);
      }
      boxGroup.visible = true;

      if (moving) {
        const canvas = gl.domElement;
        const center = totalBounds.getCenter(new T.Vector3());
        let press:{x:number;y:number;pointer:number;vertical:boolean}|undefined;
        let delta = new T.Vector3();
        const down = (event:PointerEvent)=>{
          if (event.button!==0 || press) return;
          press = {x:event.clientX,y:event.clientY,pointer:event.pointerId,vertical:event.shiftKey};
          delta.set(0,0,0);
          canvas.setPointerCapture(event.pointerId);
        };
        const drag = (event:PointerEvent)=>{
          if (!press || press.pointer!==event.pointerId) return;
          // Unproject at the selection's combined center depth so all selected objects translate together smoothly.
          const ndc = center.clone().project(camera);
          const scale = ndc.clone().add(new T.Vector3(0,2/canvas.clientHeight,0)).unproject(camera).distanceTo(center);
          const dx=(event.clientX-press.x)*scale, dy=(press.y-event.clientY)*scale;
          const right = new T.Vector3(1,0,0).applyQuaternion(camera.quaternion);
          const up = new T.Vector3(0,1,0).applyQuaternion(camera.quaternion);
          if (view==='perspective') {
            right.y=0;
            right.normalize();
            up.crossVectors(new T.Vector3(0,1,0),right);
          }
          delta = press.vertical ? new T.Vector3(0,dy,0) : right.multiplyScalar(dx).addScaledVector(up,dy);
          for (const entry of activeEntries) {
            entry.node.position.copy(entry.start).add(localOffset(entry.node, delta));
          }
          boxGroup.position.copy(delta);
        };
        const finish = (event:PointerEvent)=>{
          if (!press || event.pointerId!==press.pointer) return;
          press=undefined;
          for (const entry of activeEntries) {
            entry.node.position.copy(entry.start);
          }
          boxGroup.position.set(0, 0, 0);
          if (event.type==='pointerup' && delta.lengthSq()>1e-14) move(delta.toArray() as Vector3Tuple);
        };
        canvas.addEventListener('pointerdown',down);
        canvas.addEventListener('pointermove',drag);
        canvas.addEventListener('pointerup',finish);
        canvas.addEventListener('pointercancel',finish);
        canvas.addEventListener('lostpointercapture',finish);
        reset.push(()=>{
          canvas.removeEventListener('pointerdown',down);
          canvas.removeEventListener('pointermove',drag);
          canvas.removeEventListener('pointerup',finish);
          canvas.removeEventListener('pointercancel',finish);
          canvas.removeEventListener('lostpointercapture',finish);
          if (press && canvas.hasPointerCapture(press.pointer)) canvas.releasePointerCapture(press.pointer);
          for (const entry of activeEntries) {
            entry.node.position.copy(entry.start);
          }
          boxGroup.position.set(0, 0, 0);
        });
      }
    } else if (boxGroup) {
      boxGroup.visible = false;
    }

    return ()=>{ for (const fn of reset.reverse()) fn(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scene,model,objects,data,visibility,targetSignature,moving,gl,camera,view,move,geometry,lineMaterial]);

  return <group ref={groupRef} userData={{captureExcluded:true}} />;
}
