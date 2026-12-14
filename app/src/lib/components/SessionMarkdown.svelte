<script lang="ts">
  import MarkdownIt from 'markdown-it';

  interface Props {
    text: string;
  }

  let { text }: Props = $props();

  const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    const href = tokens[idx].attrGet('href') ?? '';
    if (href && !tokens[idx].attrGet('title')) tokens[idx].attrSet('title', href);
    tokens[idx].attrSet('rel', 'noopener noreferrer');
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const lang = token.info.trim().split(/\s+/)[0] || '';
    const escaped = md.utils.escapeHtml(token.content);
    const langHtml = lang ? `<span class="code-lang">${md.utils.escapeHtml(lang)}</span>` : '';
    return `<div class="code-wrap"><div class="code-head">${langHtml}<button type="button" class="code-copy" aria-label="Salin kode">Salin</button></div><pre><code>${escaped}</code></pre></div>`;
  };

  const rendered = $derived(md.render(text));

  async function handleClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('a')) {
      e.preventDefault();
      return;
    }
    const copyBtn = target.closest('.code-copy') as HTMLButtonElement | null;
    if (!copyBtn) return;
    const code = copyBtn.closest('.code-wrap')?.querySelector('pre code')?.textContent ?? '';
    try {
      await navigator.clipboard.writeText(code);
      copyBtn.textContent = 'Tersalin';
      setTimeout(() => {
        copyBtn.textContent = 'Salin';
      }, 1500);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags, svelte/no-unused-svelte-ignore -->
<div class="md-body" role="presentation" onclick={handleClick}>{@html rendered}</div>

<style>
  .md-body {
    font-size: 15px;
    line-height: 1.7;
    color: var(--text-body);
    word-break: break-word;
  }
  .md-body :global(p) {
    margin: 0 0 10px;
  }
  .md-body :global(p:last-child) {
    margin-bottom: 0;
  }
  .md-body :global(ul),
  .md-body :global(ol) {
    margin: 0 0 10px;
    padding-left: 20px;
  }
  .md-body :global(a) {
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .md-body :global(:not(pre) > code) {
    font-family: var(--font-mono);
    font-size: 12.5px;
    background: var(--raised);
    border: 1px solid var(--line);
    padding: 1px 5px;
    border-radius: 6px;
  }
  .md-body :global(.code-wrap) {
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    margin: 10px 0;
    overflow: hidden;
  }
  .md-body :global(.code-head) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 10px;
    border-bottom: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--faint);
  }
  .md-body :global(.code-copy) {
    margin-left: auto;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-pill);
    color: var(--muted);
    font-size: 11px;
  }
  .md-body :global(.code-copy:hover) {
    background: var(--hover);
    color: var(--text);
  }
  .md-body :global(pre) {
    margin: 0;
    padding: 10px 12px;
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.55;
  }
</style>
