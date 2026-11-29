import { describe, it, expect } from 'vitest';

describe('environment smoke test', () => {
  it('has crypto.randomUUID and indexedDB available', () => {
    expect(typeof crypto.randomUUID()).toBe('string');
    expect(typeof indexedDB).toBe('object');
  });
});
