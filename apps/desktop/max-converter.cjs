// SPDX-License-Identifier: MIT
// The external converter is invoked as a standalone program. No Blender API here.
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Worker, isMainThread, workerData, parentPort } = require('node:worker_threads');

function statsFor(bytes) {
  if (bytes.length < 24 || bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length || bytes.toString('ascii',16,20) !== 'JSON' ||
      bytes.readUInt32LE(12) > Math.min(bytes.length - 20,64 * 1024 * 1024)) throw Error('MAX 转换结果不是有效的 GLB。');
  const g = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  if (!g.meshes?.length || !g.nodes?.some(n => n.mesh !== undefined)) throw Error('场景没有可用网格。');
  if (g.nodes.some(n=>n.mesh !== undefined && (!Number.isInteger(n.mesh) || !g.meshes[n.mesh]))) throw Error('模型网格索引无效。');
  if ([...(g.images || []),...(g.buffers || [])].some(x => x.uri !== undefined)) throw Error('模型仍引用外部文件，已停止导入。');
  return { nodes:g.nodes.filter(n=>n.mesh !== undefined).length, embedded:g.images?.length || 0,
    mapped:g.materials?.filter(m=>m.pbrMetallicRoughness?.baseColorTexture).length || 0 };
}

async function optimize(filename) {
  const { optimizeGlb, validateGlb } = await import('../../server/glb-optimizer.mjs');
  if ((await fs.stat(filename)).size > 1600 * 1024 * 1024) throw Error('模型过大，请拆分场景后重试。');
  const src = await fs.readFile(filename);
  const before = statsFor(src);
  const bytes = await optimizeGlb(src,{preserveMaterials:true});
  const after = statsFor(bytes);
  if (after.nodes < before.nodes || after.mapped < before.mapped) throw Error('优化可能丢失网格或材质，已中止导入。');
  if (bytes.length > 480 * 1024 * 1024) throw Error('优化后的模型仍超过 480 MiB，请拆分后重试。');
  await validateGlb(bytes);
  return {bytes:new Uint8Array(bytes), ...after};
}
if (!isMainThread && workerData?.maxJob) {
  optimize(workerData.maxJob).then(r=>parentPort.postMessage(r,[r.bytes.buffer]),
    e=>parentPort.postMessage({error:String(e.message).slice(0,300)}));
}

function createMaxConverter({folder, cache, progress=()=>{}, retain=false}) {
  const runtime = path.join(folder,'runtime');
  const blender = path.join(runtime,'blender-4.5.18-windows-x64','blender.exe');
  const script = path.join(folder,'convert.py');
  let task;
  async function status() {
    const exists = file => fs.stat(file).then(s=>s.isFile(),()=>false);
    const available = (await Promise.all(['convert.py','mesh_repair.py','compat_zstd.py','install.ps1']
      .map(file=>exists(path.join(folder,file))))).every(Boolean);
    return { available, ready: available && await exists(blender) && await exists(path.join(runtime,'ready-1.4.0'))
      && await exists(path.join(runtime,'maxdrop','__init__.py')) && await exists(path.join(runtime,'zstandard','__init__.py')) };
  }
  function cancel() { task?.abort(); }
  async function exclusive(fn, timeout=20*60*1000) {
    if (task) throw Error('已有 MAX 任务正在运行。');
    const ctrl = new AbortController();
    task = ctrl;
    const timer = setTimeout(()=>ctrl.abort(Error('MAX 转换超时，请拆分场景。')),timeout);
    try { return await fn(ctrl.signal); }
    finally { clearTimeout(timer); task = null; }
  }
  function run(command,args,signal,dir,install=false) {
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      // Never inherit AI credentials, user Python modules or unrelated Blender add-ons.
      const allowedEnvRe = install
        ? /^(Path|SystemRoot|WINDIR|PATHEXT|ProgramFiles|ProgramData|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|HTTPS?_PROXY|ALL_PROXY|NO_PROXY)$/i
        : /^(Path|SystemRoot|WINDIR|PATHEXT|ProgramFiles|ProgramData|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i;
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowedEnvRe.test(key)));
      Object.assign(env,{TEMP:dir,TMP:dir,USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,BLENDER_USER_RESOURCES:dir,
        BLENDER_USER_CONFIG:dir,BLENDER_USER_EXTENSIONS:dir,BLENDER_USER_SCRIPTS:dir,
        PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',OMP_NUM_THREADS:'4'});
      const child = spawn(command,args,{cwd:dir,env,windowsHide:true,shell:false,stdio:['ignore','pipe',install?'pipe':'ignore']});
      const stop = ()=>{ if (child.pid && child.exitCode===null) child.kill(); };
      signal.addEventListener('abort',stop,{once:true});
      let partial='',stage='',errLog='';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',data=>{
        const lines=(partial+data).split(/\r?\n/);
        partial=lines.pop().slice(-256);
        for (const line of lines) if (/^3SI_STAGE (reading|textures|export|empty)$/.test(line)) {
          stage=line.slice(10); progress(stage);
        }
      });
      if (install && child.stderr) {
        child.stderr.setEncoding('utf8');
        child.stderr.on('data',data=>{ errLog = (errLog + data).slice(-400); });
      }
      child.once('error',()=>reject(Error('无法启动 MAX 转换组件，请检查安装。')));
      child.once('close',code=>{
        signal.removeEventListener('abort',stop);
        if (signal.aborted) reject(signal.reason);
        else if (!code) resolve();
        else if (install) {
          const detail = errLog.replace(/\s+/g,' ').trim().slice(0,160);
          reject(Error(detail ? `安装失败（${detail}），请检查网络与磁盘可用空间。` : '安装失败，请检查网络、可用空间和脚本运行权限。'));
        }
        else if (stage==='empty') reject(Error('场景为空或没有可转换的网格，原项目未更改。'));
        else reject(Error('无法转换此 MAX。请检查文件版本、贴图和可用内存，或改用 GLB。'));
      });
    });
  }
  async function job(fn) {
    await fs.mkdir(cache,{recursive:true});
    const dir=await fs.mkdtemp(path.join(cache,'job-'));
    try { return await fn(dir); }
    finally {
      // Only remove this converter's own ephemeral job, never the input or its maps.
      if (!retain && path.dirname(dir)===cache && path.basename(dir).startsWith('job-')) {
        await fs.rm(dir,{recursive:true,force:true,maxRetries:2}).catch(()=>{});
      }
    }
  }
  async function install() {
    return exclusive(async signal=>{
      if ((await status()).ready) return status();
      await job(dir=>run(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(folder,'install.ps1')],signal,dir,true));
      if (!(await status()).ready) throw Error('MAX 转换组件安装不完整。');
      return status();
    });
  }
  async function convert(input, maps) {
    return exclusive(async signal=>{
      if (typeof input!=='string' || !path.isAbsolute(input) || !/\.max$/i.test(input) ||
          !await fs.stat(input).then(stat=>stat.isFile(),()=>false)) throw Error('请选择本机 .max 文件。');
      if (!(await status()).ready) throw Error('请在 MCP 工具中心安装 MAX 转换组件。');
      if (maps && !(await fs.stat(maps)).isDirectory()) throw Error('请选择贴图文件夹。');
      return job(async dir=>{
        const file = path.join(dir,'scene.glb');
        await run(blender,['-b','--factory-startup','--disable-autoexec','--offline-mode','-t','4',
          '--python-exit-code','13','--python',script,'--',input,file,...(maps?[maps]:[])],signal,dir);
        const report = JSON.parse(await fs.readFile(path.join(dir,'scene.json'),'utf8'));
        signal.throwIfAborted();
        progress('optimizing');
        signal.throwIfAborted();
        const result = await new Promise((resolve,reject)=>{
          const worker=new Worker(__filename,{workerData:{maxJob:file},stdout:true,stderr:true});
          worker.stdout.resume();
          worker.stderr.resume();
          const abort=()=>{ void worker.terminate(); };
          signal.addEventListener('abort',abort,{once:true});
          worker.once('message',m=>m.error ? reject(Error(m.error)) : resolve(m));
          worker.once('error',reject);
          worker.once('exit',()=>{
            signal.removeEventListener('abort',abort);
            reject(signal.reason || Error('优化任务意外退出。'));
          });
        });
        signal.throwIfAborted();
        const {bytes,...counts} = result;
        return {bytes,report:{...report,...counts}};
      });
    });
  }
  return {status,install,convert,cancel};
}
module.exports={createMaxConverter,statsFor};
