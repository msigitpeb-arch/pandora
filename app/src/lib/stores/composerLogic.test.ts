import { describe, expect, it } from 'vitest';
import {
  applyMenuSelection,
  buildMenuItems,
  formatComposerPayload,
  isSensitiveAttachmentError,
  toAttachedChip
} from './composerLogic';

describe('composerLogic', () => {
  it('builds @ file and / command autocomplete items', () => {
    const files = ['app/scraper.py', 'app/parser.py', 'README.md'];
    expect(buildMenuItems('cek @app/p', files)).toEqual(['@app/parser.py']);
    expect(buildMenuItems('/mo', files)).toEqual(['/model']);
    expect(buildMenuItems('biasa', files)).toEqual([]);
    expect(applyMenuSelection('cek @app/p', '@app/parser.py')).toBe('cek @app/parser.py ');
  });

  it('formats attachment chips, payload, and detects sensitive errors', () => {
    const chip = toAttachedChip({
      original_name: 'brief.docx',
      stored_path: 'C:/wt/.pandora/lampiran/brief.docx',
      converted: ['C:/wt/.pandora/lampiran/brief.md'],
      sensitive: null,
      warnings: []
    });
    expect(chip.label).toBe('brief.docx → .md');
    expect(chip.mentionPath).toBe('.pandora/lampiran/brief.md');
    expect(formatComposerPayload('Baca spek ini', [chip])).toBe(
      'Baca spek ini @.pandora/lampiran/brief.md'
    );
    expect(isSensitiveAttachmentError('sensitive file: .env')).toBe(true);
    expect(isSensitiveAttachmentError('file not found')).toBe(false);
  });
});
