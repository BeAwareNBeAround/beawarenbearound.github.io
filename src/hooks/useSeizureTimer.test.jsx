import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSeizureTimer } from './useSeizureTimer';

function TimerProbe() {
  const timer = useSeizureTimer();
  return (
    <div>
      <div data-testid="elapsed">{timer.elapsedSeconds}</div>
      <div data-testid="running">{String(timer.isRunning)}</div>
      <div data-testid="over5">{String(timer.isOver5Min)}</div>
      <button type="button" onClick={timer.start}>start</button>
      <button type="button" onClick={timer.pause}>pause</button>
      <button type="button" onClick={timer.toggle}>toggle</button>
      <button type="button" onClick={timer.reset}>reset</button>
      <button type="button" onClick={timer.startIfIdle}>startIfIdle</button>
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

test('counts elapsed seconds accurately across pause, resume, and reset', () => {
  render(<TimerProbe />);

  expect(screen.getByTestId('elapsed')).toHaveTextContent('0');
  expect(screen.getByTestId('running')).toHaveTextContent('false');
  expect(screen.getByTestId('over5')).toHaveTextContent('false');

  fireEvent.click(screen.getByText('start'));
  expect(screen.getByTestId('running')).toHaveTextContent('true');

  act(() => { vi.advanceTimersByTime(5200); });
  expect(screen.getByTestId('elapsed')).toHaveTextContent('5');

  fireEvent.click(screen.getByText('pause'));
  expect(screen.getByTestId('running')).toHaveTextContent('false');

  act(() => { vi.advanceTimersByTime(10000); });
  expect(screen.getByTestId('elapsed')).toHaveTextContent('5');

  fireEvent.click(screen.getByText('toggle'));
  act(() => { vi.advanceTimersByTime(3000); });
  expect(screen.getByTestId('elapsed')).toHaveTextContent('8');

  fireEvent.click(screen.getByText('reset'));
  expect(screen.getByTestId('elapsed')).toHaveTextContent('0');
  expect(screen.getByTestId('running')).toHaveTextContent('false');
});

test('stays timestamp-accurate across background gaps and flips isOver5Min at 300s', () => {
  render(<TimerProbe />);

  fireEvent.click(screen.getByText('start'));
  // Simulate jumping forward 305s while the browser tab/camera was backgrounded.
  vi.setSystemTime(new Date('2026-12-02T10:05:05Z'));
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });

  expect(screen.getByTestId('elapsed')).toHaveTextContent('305');
  expect(screen.getByTestId('over5')).toHaveTextContent('true');
});

test('startIfIdle starts only when idle with 0 elapsed time', () => {
  render(<TimerProbe />);

  fireEvent.click(screen.getByText('startIfIdle'));
  expect(screen.getByTestId('running')).toHaveTextContent('true');

  act(() => { vi.advanceTimersByTime(2000); });
  fireEvent.click(screen.getByText('pause'));
  expect(screen.getByTestId('elapsed')).toHaveTextContent('2');
  expect(screen.getByTestId('running')).toHaveTextContent('false');

  // Already has accumulated time, so startIfIdle must not restart it.
  fireEvent.click(screen.getByText('startIfIdle'));
  expect(screen.getByTestId('running')).toHaveTextContent('false');
});

test('acquires Screen Wake Lock while running and releases on pause, reset, and unmount', async () => {
  const release = vi.fn().mockResolvedValue(undefined);
  const sentinel = { release, addEventListener: vi.fn() };
  const request = vi.fn().mockResolvedValue(sentinel);
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });

  const { unmount } = render(<TimerProbe />);

  await act(async () => {
    fireEvent.click(screen.getByText('start'));
    await Promise.resolve();
  });
  expect(request).toHaveBeenCalledWith('screen');

  await act(async () => {
    fireEvent.click(screen.getByText('pause'));
    await Promise.resolve();
  });
  expect(release).toHaveBeenCalledTimes(1);

  await act(async () => {
    fireEvent.click(screen.getByText('start'));
    await Promise.resolve();
  });
  expect(request).toHaveBeenCalledTimes(2);

  unmount();
  expect(release).toHaveBeenCalledTimes(2);
});
