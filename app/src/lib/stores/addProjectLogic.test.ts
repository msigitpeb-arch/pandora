import { describe, expect, it } from 'vitest';
import {
  addProjectStatusLabel,
  addProjectSubmitLabel,
  addProjectTitle,
  formatAddProjectError
} from './addProjectLogic';

describe('addProjectLogic', () => {
  it('maps status stages to Indonesian busy labels', () => {
    expect(addProjectStatusLabel('idle')).toBe('');
    expect(addProjectStatusLabel('picking')).toBe('Memilih folder…');
    expect(addProjectStatusLabel('scanning')).toBe('Memindai repositori…');
    expect(addProjectStatusLabel('opening')).toBe('Membuka project…');
  });

  it('normalizes non-git repository errors', () => {
    expect(formatAddProjectError(new Error('fatal: not a git repository'))).toBe(
      'Folder ini bukan repo Git.'
    );
    expect(formatAddProjectError('sudah ada')).toBe('sudah ada');
  });

  it('returns expected titles and submit labels', () => {
    expect(addProjectTitle('cards')).toBe('Tambah project');
    expect(addProjectTitle('create')).toBe('Buat project baru');
    expect(addProjectSubmitLabel('clone', false)).toBe('Clone');
    expect(addProjectSubmitLabel('clone', true)).toBe('Meng-clone…');
    expect(addProjectSubmitLabel('create', false)).toBe('Buat project');
    expect(addProjectSubmitLabel('create', true)).toBe('Membuat…');
  });
});
