// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { BUILTIN_SKILLS } from '../components/chat/Composer/skills';

describe('BUILTIN_SKILLS', () => {
  it('has unique ids', () => {
    const ids = BUILTIN_SKILLS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('all skills have non-empty prompts', () => {
    for (const skill of BUILTIN_SKILLS) {
      expect(skill.prompt.length).toBeGreaterThan(10);
    }
  });
});
