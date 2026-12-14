import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupEnv, teardownEnv } from './env.mjs';
import { runScenario } from './steps.mjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const agentId = process.env.E2E_AGENT || 'agy';

async function main() {
  let state = null;
  let exitCode = 1;
  try {
    state = await setupEnv(appDir);
    state.agentId = agentId;
    const results = await runScenario(state);
    const okCount = results.filter((r) => r.ok).length;
    const allOk = results.length > 0 && okCount === results.length;
    exitCode = allOk ? 0 : 1;
    console.log(`E2E selesai: ${okCount}/${results.length} OK`);
    console.log(`Screenshot: ${state.artifactsDir}`);
  } catch (err) {
    console.error(`E2E error: ${err instanceof Error ? err.message : String(err)}`);
    exitCode = 1;
  } finally {
    if (state) await teardownEnv(state);
    process.exitCode = exitCode;
  }
}

void main();
