const { workerData, parentPort } = require('node:worker_threads');
const fs = require('node:fs/promises');

async function run() {
  const { optimizeGlb, validateGlb } = await import('../../server/glb-optimizer.mjs');
  const bytes = await optimizeGlb(await fs.readFile(workerData), { preserveMaterials: true });
  if (bytes.length > 512 * 1024 * 1024) throw Error('优化结果超过 512 MiB。');
  await validateGlb(bytes);
  parentPort.postMessage({ bytes }, [bytes.buffer]);
}
run().catch(error => parentPort.postMessage({ error: error.message }));
