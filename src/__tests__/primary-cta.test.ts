// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { computeCTAState } from '../components/chat/Composer/PrimaryCTA';

describe('computeCTAState', () => {
  it('returns send when idle + has content', () => {
    expect(computeCTAState(false, true)).toBe('send');
  });

  it('returns disabled when idle + no content', () => {
    expect(computeCTAState(false, false)).toBe('disabled');
  });

  it('returns stop when generating + no content', () => {
    expect(computeCTAState(true, false)).toBe('stop');
  });

  it('keeps stop when generating even with draft content', () => {
    expect(computeCTAState(true, true)).toBe('stop');
  });

  it('blocks sending but not stopping on uploading or failed attachments', () => {
    expect(computeCTAState(false, true, true)).toBe('disabled');
    expect(computeCTAState(true, true, true)).toBe('stop');
    expect(computeCTAState(true, false, true)).toBe('stop');
    expect(computeCTAState(false, false, true)).toBe('disabled');
  });
});
