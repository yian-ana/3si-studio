'use strict';

function isRead(name, args) {
  return name === 'list_projects'
    || (name === 'read_project' && !args.captureViewport)
    || (name === 'search_library' && !('saveChatImageIndex' in args))
    || (name === 'local_read' && ['read_file', 'list_dir'].includes(args.action));
}

// Keep writes in arrival order. A rejected prerequisite invalidates work already waiting behind it.
function nativeTurn(signal, turnId) {
  const queue = [];
  const active = new Set();
  let failures = 0;
  let blocked;
  function flush(error) {
    for (const job of queue.splice(0)) job.reject(error);
  }
  function stop() {
    blocked = new Error('本轮操作已结束。');
    flush(blocked);
    for (const task of active) task.abort();
  }
  signal.addEventListener('abort', stop, { once: true });
  function drain() {
    while (queue.length && active.size < 4 && !blocked) {
      const next = queue[0];
      if (active.size && (!next.read || [...active].some(item => !item.read))) return;
      queue.shift();
      const ctrl = new AbortController();
      const task = { read: next.read, abort: () => ctrl.abort() };
      active.add(task);
      (async () => {
        try {
          const result = await next.run(ctrl.signal);
          ctrl.signal.throwIfAborted();
          if (result?.result?.ok === false) throw new Error(result.result.error || result.result.stderr || '操作失败。');
          next.resolve(result);
        } catch (error) {
          const fatal = /权限|拒绝|超时|拦截|取消|denied|forbidden|timeout|timed out|EACCES|EPERM/i.test(error.message);
          const repairable = next.read || (next.name === 'dcc_modeling' && next.args.action === 'run_script' && /syntax\s*error|compile\s*error|编译错误|语法错误/i.test(error.message))
            || (next.name === 'local_write' && /未匹配到原文|原文匹配多处/.test(error.message));
          if (fatal || !repairable || ++failures > 2) blocked = new Error('本轮工具已停止，请核对结果后再继续。');
          flush(new Error('前置操作失败，后续任务未执行。'));
          next.reject(error);
        } finally {
          active.delete(task);
          drain();
        }
      })();
    }
  }
  return {
    turnId,
    run(name, args, run) {
      if (signal.aborted || blocked) return Promise.reject(blocked || signal.reason);
      return new Promise((resolve, reject) => {
        queue.push({ name, args, read: isRead(name, args), run, resolve, reject });
        drain();
      });
    },
    close() { signal.removeEventListener('abort', stop); stop(); },
  };
}

module.exports = { nativeTurn, isRead };
