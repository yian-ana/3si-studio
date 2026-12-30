const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { win32: path } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const guid = 'c6977570-25a6-41b0-b9bb-b3be8101123c';
function validateUltra({command, args, env}) {
  const root = path.dirname(path.dirname(path.dirname(command)));
  if (path.basename(root) !== guid ||
      path.relative(path.join(root, 'runtime/win-x64/node.exe'), command) ||
      args.length !== 2 || !path.isAbsolute(args[0]) || path.relative(path.join(root,'core/server.js'), args[0]) || args[1] !== '--stdio' ||
      Object.keys(env).some(k => !['MAX_ULTRA_MCP_PORT','MAX_ULTRA_MCP_TOOL_PROFILE','MAX_ULTRA_MCP_HOST'].includes(k))) {
    throw Error('Max Ultra 需要本机官方安装中的 STDIO 配置。请重新复制 Manual setup 参数。');
  }
}

// This process exists only during a click. No socket or polling in idle Max.
const control = String.raw`
$ErrorActionPreference = 'Stop'
foreach ($p in (Get-Process -Name 3dsmax -ErrorAction SilentlyContinue)) {
 if ($env:SI_TARGET -and $p.Id -ne [int]$env:SI_TARGET) {continue}
 $name='Local\3SI.Ultra.1.'+$p.Id
 $event=$null
 if (![Threading.EventWaitHandle]::TryOpenExisting($name,[ref]$event)) {continue}
 try {
   if (!$env:SI_TARGET) { $p.Id; continue }
   $map=[IO.MemoryMappedFiles.MemoryMappedFile]::OpenExisting($name+'.data')
   $v=$map.CreateViewAccessor()
   try {
     $v.Write(0,[int]$env:SI_CHILD)
     $v.Write(4,[int]$env:SI_PORT)
     $v.Write(8,[int]$PID)
     $v.Write(12,[int]0)
     [void]$event.Set()
     $watch=[Diagnostics.Stopwatch]::StartNew()
     do {
       Start-Sleep -Milliseconds 40
       $answer=$v.ReadInt32(12)
     } while (!$answer -and $watch.ElapsedMilliseconds -lt 6500)
     if ($v.ReadInt32(8) -eq $PID) { $answer }
   } finally { $v.Dispose(); $map.Dispose() }
 } finally { $event.Dispose() }
}
`;
async function signalMax(target = '', child = '', port = '') {
  const {stdout} = await promisify(execFile)(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command', control], {
      windowsHide: true, timeout: 12000, env: { ...process.env, SI_TARGET: String(target), SI_CHILD: String(child), SI_PORT: String(port) },
    }).catch(() => {throw Error('无法访问 Max 的 3SI 开关，请检查 Max 与 3SI 的运行权限。');});
  return stdout.trim().split(/\s+/).filter(x => /^\d+$/.test(x)).map(Number);
}

async function bindInstance(client, target, signal) {
  const until = Date.now() + 12000;
  do {
    signal.throwIfAborted();
    const result = JSON.parse((await client.call('max_list_instances', {}, 3000)).text);
    const instances = result.data?.instances;
    if (!result.ok || !Array.isArray(instances) || instances.some(item => item.pid !== target)) throw Error('Max 实例不匹配，已停止连接。');
    const instance = instances[0];
    if (instance?.healthy && instance.instanceId) {
      const id = instance.instanceId;
      const health = JSON.parse((await client.call('max_health', {instance_id:id}, 6000)).text);
      if (health.ok && health.data?.instance?.pid === target && health.data.instance.instanceId === id
          && health.data.health?.pid === target && health.data.health.mainThread === true) return id;
    }
    await delay(200, undefined, {signal});
  } while (Date.now() < until);
  throw Error('Max 未响应健康检查，已关闭本次服务。');
}

async function startUltra(cfg, {choose, signal, onExit, env, send = signalMax, launch = spawn}) {
  validateUltra(cfg);
  const ids = await send();
  signal.throwIfAborted();
  if (!ids.length) throw Error('未发现可用的 Max。请安装 3SI 控制脚本并重启 3ds Max。');
  const target = ids.length === 1 ? ids[0] : await choose(ids);
  if (!ids.includes(target)) throw Error('已取消开启。');
  signal.throwIfAborted();
  // A separate ephemeral bridge for this session only. Without --daemon the
  // vendor server also stops on stdin EOF if the desktop process crashes.
  const local = {MAX_ULTRA_MCP_HOST:'127.0.0.1', MAX_ULTRA_MCP_PORT:'0'};
  if (cfg.env.MAX_ULTRA_MCP_TOOL_PROFILE) local.MAX_ULTRA_MCP_TOOL_PROFILE = cfg.env.MAX_ULTRA_MCP_TOOL_PROFILE;
  const child = launch(cfg.command,[cfg.args[0]],{cwd:path.dirname(cfg.command),windowsHide:true,
    stdio:['pipe','ignore','pipe'],shell:false,env:{...env,...local}});
  let closed = false, running = false, line = '';
  const exited = new Promise(resolve => child.once('close', resolve));
  function close() {
    if (!closed) {
      closed = true;
      child.stdin.destroy();
      if (child.pid && child.exitCode === null && !child.killed) child.kill();
    }
    return exited;
  }
  signal.addEventListener('abort',close,{once:true});
  try {
    const port = await new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(Error('Max Ultra 启动超时。')),8000);
      const fail = () => {
        clearTimeout(timer);
        reject(Error('Max Ultra 已退出，请检查本机安装。'));
        if (!closed) onExit();
      };
      child.once('error',fail);
      child.once('close',fail);
      child.stdin.on('error',fail);
      child.stderr.setEncoding('utf8');
      child.stderr.on('data',chunk => {
        line = (line + chunk).slice(-16384);
        if (running && line.includes(' DISCONNECTED | ')) return fail();
        const match = line.match(/ RUNNING \| 127\.0\.0\.1:(\d+) \|/);
        if (!running && match) {
          running = true;
          clearTimeout(timer);
          resolve(Number(match[1]));
        }
      });
    });
    signal.throwIfAborted();
    const [result] = await send(target,child.pid,port);
    if (result === 3) throw Error('Max Ultra 已由其他会话开启。请先关闭该实例中的 Max Ultra 面板。');
    if (result !== 1) throw Error('无法启动指定 Max 中的 Max Ultra，请核对安装、版本和权限。(' + (result || 0) + ')');
    signal.throwIfAborted();
    return {close,target,port,config:{...cfg,env:{...local,MAX_ULTRA_MCP_PORT:String(port)}},
      // Ask Max to dispose the panel first on a normal click. If the UI is
      // busy, the independent owner handle still releases it on the next tick.
      async stop() {
        if (closed) return;
        try {
          await Promise.race([send(target,child.pid,0), delay(1200, undefined, {ref:false})]);
        } catch { /* Always tear down our own server below. */ }
        await close();
      },
      bind: client => bindInstance(client,target,signal)};
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = { startUltra, validateUltra, signalMax, bindInstance };
