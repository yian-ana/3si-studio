export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
type Args = Record<string, unknown>;
type Job = { call: ToolCall; args: Args; parallel: boolean };
export type NativeTurn = { id: string; execute: (name: string, args: Args) => Promise<unknown> };

// Reserve before dispatch. Failed, cancelled and uncertain requests must not be replayed.
export function createActionGuard(approve: (name: string, args: Args) => boolean) {
  const attempted = new Set<string>();
  const mutations = new Set<string>();
  return (name: string, args: Args) => {
    const operation = name === 'canvas_manage' ? String(args.operation || '') : '';
    const canvasRun = operation === 'run_node' || (operation === 'build_roam_video' && args.autoGenerate);
    const generation = canvasRun || ['render_image', 'generate_canvas_image', 'edit_canvas_image', 'canvas_generate_floorplan'].includes(name);
    const slot = generation ? 'generation' :
      ['record_3d_camera_motion', 'canvas_analyze_floorplan'].includes(name) ? name : '';
    if (slot) {
      if (attempted.has(slot)) throw new Error('本轮已尝试该类生成，禁止重复提交。');
      if ((name === 'canvas_generate_floorplan' || operation === 'run_node') && attempted.has('canvas_analyze_floorplan')) {
        throw new Error('请先展示彩平提示词，等用户确认后再生成。');
      }
      attempted.add(slot);
      if (!approve(name, args)) throw new Error('用户已取消，本轮不再提交。');
    }
    const script = name === 'dcc_modeling' && String(args.action).trim().toLowerCase() === 'run_script';
    if (name === 'local_write' || name === 'create_project' || script) {
      const key = name + JSON.stringify(script ? [String(args.script).trim()] : name === 'local_write'
        ? [String(args.path).trim(), args.content, args.expectedText, Boolean(args.append)]
        : Object.keys(args).filter(k => !k.startsWith('__') && k !== 'description').sort().map(k => [k, args[k]]));
      if (mutations.has(key)) throw new Error('本轮已提交相同修改，请先核对结果。');
      mutations.add(key);
    }
  };
}

export function greetingReply(text: string, hasAttachments: boolean, hasSkill: boolean) {
  if (hasAttachments || hasSkill) return '';
  if (text.length > 40) return '';
  const greeting = text.trim().replace(/[!！。.?？～~\s]+$/u, '');
  if (/^(你好|您好|嗨|哈喽|在吗)$/.test(greeting)) return '你好！今天想做什么设计？';
  if (/^(hi|hello|hey)$/i.test(greeting)) return 'Hi! What would you like to design today?';
  return '';
}

// Some nominal "read" tools can save an asset, open Explorer or change the viewport.
function parallelRead(name: string, args: Args) {
  return name === 'list_projects'
    || (name === 'read_project' && !args.captureViewport)
    || (name === 'search_library' && !('saveChatImageIndex' in args))
    || (name === 'local_read' && (args.action === 'read_file' || args.action === 'list_dir'));
}

function canCorrect({ call, args, parallel }: Job, error: unknown) {
  if (!(error instanceof Error) || error.name === 'AbortError') return false;
  if (/拒绝|拦截|权限|超时|denied|forbidden|EACCES|EPERM|timed?\s*out|ETIMEDOUT|cancelled|已停止/i.test(error.message)) return false;
  return parallel || (call.function.name === 'dcc_modeling' && args.action === 'run_script'
    && /syntax\s*error|compile\s*error|编译错误|语法错误/i.test(error.message))
    || (call.function.name === 'local_write' && /未匹配到原文|原文匹配多处/.test(error.message));
}

// Keep recovery state local to a single user turn. The model receives the error, never a replay.
export function createToolBatch(signal: AbortSignal) {
  let corrections = 0;
  return async function runBatch(
    calls: ToolCall[],
    execute: (call: ToolCall, args: Args) => Promise<unknown>,
    deliver: (call: ToolCall, result: unknown) => void,
  ) {
    if (new Set(calls.map(call => call.id)).size !== calls.length) throw new Error('智能体返回了重复操作标识。');
    const jobs = calls.map(call => {
      const args = JSON.parse(call.function.arguments || '{}') as Args;
      return { call, args, parallel: parallelRead(call.function.name, args) };
    });
    let failed = false;
    for (let start = 0; start < jobs.length;) {
      signal.throwIfAborted();
      let end = start + 1;
      // Bound simultaneous large file reads. Never cross a write or an unknown operation.
      while (jobs[start].parallel && end < jobs.length && end - start < 4 && jobs[end].parallel) end++;
      const group = jobs.slice(start, end);
      const results = await Promise.allSettled(group.map(async job => execute(job.call, job.args)));
      signal.throwIfAborted();
      for (const [i, result] of results.entries()) {
        const job = group[i];
        if (result.status === 'rejected') {
          if (corrections >= 2 || !canCorrect(job, result.reason)) throw result.reason;
          failed = true;
          deliver(job.call, { ok: false, error: result.reason.message.slice(0, 600) });
        } else {
          if (result.value && typeof result.value === 'object' && 'ok' in result.value && result.value.ok === false) {
            if ('timedOut' in result.value && result.value.timedOut) throw new Error('操作超时，结果不确定，已停止后续操作。');
            if (!job.parallel && job.call.function.name !== 'local_shell') {
              const detail = 'error' in result.value && typeof result.value.error === 'string' ? result.value.error : '';
              throw new Error(detail || '操作未成功，已停止后续操作。');
            }
            if (corrections >= 2) throw new Error('工具连续报错，已停止后续操作。');
            failed = true;
          }
          deliver(job.call, result.value);
        }
      }
      if (failed) {
        corrections++;
        // A tool result is required for every ID, even when later work was cancelled.
        for (const job of jobs.slice(end)) {
          deliver(job.call, { ok: false, skipped: true, reason: '前置操作失败，未执行' });
        }
        break;
      }
      start = end;
    }
  };
}
