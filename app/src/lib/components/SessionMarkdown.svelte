<script lang="ts">
  import MarkdownIt from 'markdown-it';
  import { onDestroy } from 'svelte';
  import { relativizeWorktreePath } from '$lib/stores/sessionLogic';
  import {
    advanceRevealedLength,
    splitStreamingText,
    subscribeStreamTick
  } from '$lib/stores/streamScheduler';

  interface Props {
    text: string;
    worktreePath?: string | null;
    streaming?: boolean;
  }

  let { text, worktreePath = null, streaming = false }: Props = $props();

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let revealedLen = $state(0);
  let prevTokenCount = 0;
  let stableCount = $state(0);
  let unsubTick: (() => void) | null = null;

  const visibleText = $derived(
    streaming && !reducedMotion ? text.slice(0, Math.min(revealedLen, text.length)) : text
  );
  const splitParts = $derived(
    streaming && !reducedMotion ? splitStreamingText(visibleText) : { head: '', tokens: [] }
  );

  $effect(() => {
    if (!streaming || reducedMotion) {
      revealedLen = text.length;
      unsubTick?.();
      unsubTick = null;
      return;
    }
    if (!unsubTick) {
      unsubTick = subscribeStreamTick(() => {
        if (revealedLen < text.length) {
          revealedLen = advanceRevealedLength(revealedLen, text.length);
        }
      });
    }
  });

  $effect.pre(() => {
    const count = splitParts.tokens.length;
    if (!streaming || reducedMotion) {
      prevTokenCount = 0;
      stableCount = 0;
      return;
    }
    stableCount = count < prevTokenCount ? 0 : prevTokenCount;
    prevTokenCount = count;
  });

  onDestroy(() => {
    unsubTick?.();
    unsubTick = null;
  });

  const md = new MarkdownIt({ html: false, linkify: true, breaks: false });
  const defaultValidateLink = md.validateLink.bind(md);
  md.validateLink = (url: string) => {
    if (/^file:/i.test(url.trim())) return true;
    return defaultValidateLink(url);
  };

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = String(tokens[idx].attrGet('href') ?? '');
    const wt = (env as { worktreePath?: string | null } | undefined)?.worktreePath ?? null;
    if (/^file:/i.test(href)) {
      tokens[idx].attrSet('title', relativizeWorktreePath(href, wt));
      for (let i = idx + 1; i < tokens.length && tokens[i].type !== 'link_close'; i += 1) {
        if (tokens[i].type === 'text' || tokens[i].type === 'code_inline') {
          tokens[i].content = relativizeWorktreePath(tokens[i].content, wt);
        }
      }
    } else if (href && !tokens[idx].attrGet('title')) {
      tokens[idx].attrSet('title', href);
    }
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

  const rendered = $derived(md.render(text, { worktreePath }));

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

{#if streaming && !reducedMotion}
  <div class="md-body streaming">
    {splitParts.head}{#each splitParts.tokens as tok, i (i)}
      {#if i >= stableCount && tok.trim().length > 0}
        <span class="stream-word">{tok}</span>
      {:else}
        {tok}
      {/if}
    {/each}
  </div>
{:else}
  <!-- eslint-disable-next-line svelte/no-at-html-tags, svelte/no-unused-svelte-ignore -->
  <div class="md-body" role="presentation" onclick={handleClick}>{@html rendered}</div>
{/if}

<style>
  .md-body {
    font-size: 14px;
    line-height: 1.55;
    color: var(--text-body);
    word-break: break-word;
  }
  .md-body.streaming {
    white-space: pre-wrap;
  }
  .stream-word {
    animation: word-in 300ms ease-out forwards;
  }
  @keyframes word-in {
    from {
      color: transparent;
    }
    to {
      color: inherit;
    }
  }
  @keyframes item-fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  .md-body :global(a),
  .md-body :global(:not(pre) > code),
  .md-body :global(.code-wrap),
  .md-body :global(blockquote) {
    animation: item-fade-in 300ms ease-out;
  }
  @media (prefers-reduced-motion: reduce) {
    .stream-word,
    .md-body :global(a),
    .md-body :global(:not(pre) > code),
    .md-body :global(.code-wrap),
    .md-body :global(blockquote) {
      animation: none;
      opacity: 1;
      color: inherit;
    }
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
