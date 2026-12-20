import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAfterSave } from '../lib/auto-close';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('closing after Save', () => {
  it('closes one second later', () => {
    const close = vi.fn();
    const stay = vi.fn();
    closeAfterSave(new EventTarget(), { close, stay });
    vi.advanceTimersByTime(999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledOnce();
    expect(stay).not.toHaveBeenCalled();
  });

  it.each(['keydown', 'pointermove', 'pointerdown'])('stays open after a %s', (type) => {
    const page = new EventTarget();
    const close = vi.fn();
    const stay = vi.fn();
    closeAfterSave(page, { close, stay });
    vi.advanceTimersByTime(500);
    page.dispatchEvent(new Event(type));
    page.dispatchEvent(new Event(type));
    vi.advanceTimersByTime(5000);
    expect(close).not.toHaveBeenCalled();
    expect(stay).toHaveBeenCalledOnce();
  });

  it('stops listening once it has closed', () => {
    const page = new EventTarget();
    const close = vi.fn();
    const stay = vi.fn();
    closeAfterSave(page, { close, stay });
    vi.advanceTimersByTime(1000);
    page.dispatchEvent(new Event('keydown'));
    expect(stay).not.toHaveBeenCalled();
  });
});
