# SPDX-FileCopyrightText: 2026 3SI Studio
# SPDX-License-Identifier: GPL-3.0-or-later
"""Recover Max polygons with bridged inner rings using only their recorded diagonals."""
from collections import deque

def triangles(n, diagonals):
    if n < 4 or n > 16384 or len(diagonals) != 2*(n-3):
        return None
    adj = [{(i-1)%n,(i+1)%n} for i in range(n)]
    for a,b in zip(diagonals[::2],diagonals[1::2]):
        a,b = int(a),int(b)
        if a==b or not (0<=a<n and 0<=b<n) or b in adj[a]:
            return None
        adj[a].add(b)
        adj[b].add(a)
    ears=deque(i for i,s in enumerate(adj) if len(s)==2)
    result=[]
    while ears and len(result)<3*(n-2):
        i=ears.popleft()
        if len(adj[i])!=2:
            continue
        a,b=adj[i]
        if a not in adj[b]:
            return None
        result.extend(sorted([a,b,i]))  # Original cyclic corner order, including winding.
        adj[i].clear()
        for j in (a,b):
            adj[j].remove(i)
            if len(adj[j])==2:
                ears.append(j)
    return result if len(result)==3*(n-2) else None

def repair(data, stats):
    import numpy as np
    from maxdrop.reader.geometry import MeshData
    if data.diagonals is None:
        return data
    totals=data.loop_totals
    candidates=np.flatnonzero((totals>=5)&(totals<=16384))
    if not len(candidates):
        return data
    starts=data.loop_starts
    patches={}
    for f in candidates:
        start,n=int(starts[f]),int(totals[f])
        vertices=data.loop_vertices[start:start+n]
        if len(set(vertices))==n:
            continue
        begin=2*(start-3*int(f))
        if begin<0:
            continue
        pick=triangles(n,data.diagonals[begin:begin+2*(n-3)])
        if not pick:
            continue
        face=vertices[pick].reshape(-1,3)
        if np.any(np.diff(np.sort(face,axis=1),axis=1)==0):
            continue
        patches[int(f)]=np.asarray(pick,dtype=np.int64)+start
    if not patches:
        return data
    corners,faces,sizes=[],[],[]
    pos=0
    for f,pick in patches.items():
        corners.extend((np.arange(starts[pos],starts[f],dtype=np.int64),pick))
        faces.extend((np.arange(pos,f,dtype=np.int64),np.full(len(pick)//3,f,dtype=np.int64)))
        sizes.extend((totals[pos:f],np.full(len(pick)//3,3)))
        pos=f+1
    if pos<len(starts):
        corners.append(np.arange(starts[pos],len(data.loop_vertices),dtype=np.int64))
        faces.append(np.arange(pos,len(starts),dtype=np.int64))
        sizes.append(totals[pos:])
    loops=np.concatenate(corners)
    idx=np.concatenate(faces)
    lengths=np.concatenate(sizes)
    maps={k:m._replace(indices=m.indices[loops]) for k,m in data.maps.items()}
    stats['recoveredFaces']+=len(patches)
    return MeshData(data.positions,data.loop_vertices[loops],(np.cumsum(lengths)-lengths).astype(np.int32),
                    data.smoothing_groups[idx],data.material_ids[idx],maps)

def install(stats):
    from maxdrop.convert.scene import stack
    stats['recoveredFaces']=0
    original=stack.mesh_description
    def describe(key,name,data,*args,**kwargs):
        return original(key,name,repair(data,stats),*args,**kwargs)
    stack.mesh_description=describe
