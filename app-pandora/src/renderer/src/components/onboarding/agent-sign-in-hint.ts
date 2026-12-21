const SIGN_IN_COMMANDS: Readonly<Record<string, string>> = {
  claude: 'claude',
  codex: 'codex login',
  gemini: 'gemini',
  opencode: 'opencode auth login',
  antigravity: 'agy'
}

/** Official CLI command the user runs in their own terminal to sign in. */
export function agentSignInCommand(agentId: string): string | null {
  return Object.hasOwn(SIGN_IN_COMMANDS, agentId) ? SIGN_IN_COMMANDS[agentId] : null
}
