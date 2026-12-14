import { runChatScenario } from './steps-chat.mjs';
import { runTerminalScenario } from './steps-terminal.mjs';

export async function runScenario(ctx) {
  const scenario = (process.env.E2E_SCENARIO || 'chat').toLowerCase();
  if (scenario === 'terminal') {
    return runTerminalScenario(ctx);
  }
  return runChatScenario(ctx);
}
