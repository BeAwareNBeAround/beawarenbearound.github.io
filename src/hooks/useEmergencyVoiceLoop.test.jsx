import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { resetCachedAudioBlobUrls } from '../services/audio';
import { useEmergencyVoiceLoop } from './useEmergencyVoiceLoop';

function VoiceProbe({ locale = 'zh-HK', isOver5Min = false }) {
  const voice = useEmergencyVoiceLoop({ locale, isOver5Min, gapMs: 3800, alertGapMs: 4000 });
  return (
    <div>
      <div data-testid="looping">{String(voice.isLooping)}</div>
      <div data-testid="step">{String(voice.activeStepId ?? '')}</div>
      <div data-testid="phase">{voice.phase}</div>
      <div data-testid="time">{voice.currentTime}</div>
      <div data-testid="duration">{Number.isFinite(voice.duration) ? voice.duration : 'NaN'}</div>
      <button type="button" onClick={() => voice.startLoop(1)}>startLoop1</button>
      <button type="button" onClick={() => voice.startLoop()}>startLoop</button>
      <button type="button" onClick={() => voice.stopLoop()}>stopLoop</button>
      <button type="button" onClick={() => voice.toggleLoop()}>toggleLoop</button>
      <button type="button" onClick={() => voice.togglePlayPause()}>togglePlayPause</button>
      <button type="button" onClick={() => voice.seek(12.5)}>seek12.5</button>
      <button type="button" onClick={() => voice.playStep(1)}>step1</button>
      <button type="button" onClick={() => voice.playStep(3)}>step3</button>
      <button type="button" onClick={() => voice.suspend()}>suspend</button>
      <button type="button" onClick={() => voice.resumeIfSuspended()}>resume</button>
      <button type="button" onClick={() => voice.reset()}>reset</button>
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('loops recorded tracks 1 -> 2 -> 3 -> 4 -> 1 with a calm pause between tracks', () => {
  render(<VoiceProbe locale="zh-HK" />);

  fireEvent.click(screen.getByText('startLoop1'));
  expect(screen.getByTestId('looping')).toHaveTextContent('true');
  expect(screen.getByTestId('step')).toHaveTextContent('1');
  expect(window.MockAudioInstances).toHaveLength(1);
  const audio = window.MockAudioInstances[0];
  expect(audio.src).toContain('resources/track1-zh-HK.mp3');

  // Track 1 ends -> waits 3800ms -> plays Track 2
  act(() => { audio.emit('ended'); });
  expect(screen.getByTestId('step')).toHaveTextContent('1');
  act(() => { vi.advanceTimersByTime(3799); });
  expect(audio.src).toContain('resources/track1-zh-HK.mp3');
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.getByTestId('step')).toHaveTextContent('2');
  expect(audio.src).toContain('resources/track2-zh-HK.mp3');

  // Advance through 3, 4, and wrap back to 1
  for (const expected of [3, 4, 1]) {
    act(() => { audio.emit('ended'); });
    act(() => { vi.advanceTimersByTime(3800); });
    expect(screen.getByTestId('step')).toHaveTextContent(String(expected));
    expect(audio.src).toContain(`resources/track${expected}-zh-HK.mp3`);
  }
});

test('tracks currentTime and duration, supports seeking, and toggles play/pause without losing loop state', () => {
  render(<VoiceProbe locale="zh-HK" />);

  // From idle, togglePlayPause starts Track 1
  fireEvent.click(screen.getByText('togglePlayPause'));
  const audio = window.MockAudioInstances[0];
  expect(screen.getByTestId('phase')).toHaveTextContent('playing');
  expect(screen.getByTestId('step')).toHaveTextContent('1');

  // Media metadata and timeupdate update duration and currentTime
  act(() => {
    audio.duration = 25;
    audio.emit('durationchange');
    audio.currentTime = 5;
    audio.emit('timeupdate');
  });
  expect(screen.getByTestId('duration')).toHaveTextContent('25');
  expect(screen.getByTestId('time')).toHaveTextContent('5');

  // Seek updates audio.currentTime and state
  fireEvent.click(screen.getByText('seek12.5'));
  expect(audio.currentTime).toBe(12.5);
  expect(screen.getByTestId('time')).toHaveTextContent('12.5');

  // Turn loop ON, then pause and resume via togglePlayPause
  fireEvent.click(screen.getByText('toggleLoop'));
  expect(screen.getByTestId('looping')).toHaveTextContent('true');

  fireEvent.click(screen.getByText('togglePlayPause'));
  expect(screen.getByTestId('phase')).toHaveTextContent('paused');
  expect(screen.getByTestId('looping')).toHaveTextContent('true');
  expect(audio.pause).toHaveBeenCalled();

  audio.play.mockClear();
  fireEvent.click(screen.getByText('togglePlayPause'));
  expect(screen.getByTestId('phase')).toHaveTextContent('playing');
  expect(audio.play).toHaveBeenCalledTimes(1);
});

test('playStep plays once when loop is off, and jumps the loop cleanly when loop is on', () => {
  render(<VoiceProbe locale="en" />);

  fireEvent.click(screen.getByText('step3'));
  const audio = window.MockAudioInstances[0];
  expect(screen.getByTestId('looping')).toHaveTextContent('false');
  expect(screen.getByTestId('step')).toHaveTextContent('3');
  expect(audio.src).toContain('resources/track3-en.mp3');

  act(() => { audio.emit('ended'); });
  act(() => { vi.advanceTimersByTime(5000); });
  expect(screen.getByTestId('step')).toHaveTextContent('3');
  expect(screen.getByTestId('phase')).toHaveTextContent('idle');

  // Start loop from step 3 -> then tap step 1 -> advances to step 2
  fireEvent.click(screen.getByText('startLoop'));
  expect(screen.getByTestId('step')).toHaveTextContent('3');
  fireEvent.click(screen.getByText('step1'));
  expect(screen.getByTestId('step')).toHaveTextContent('1');
  act(() => { audio.emit('ended'); });
  act(() => { vi.advanceTimersByTime(3800); });
  expect(screen.getByTestId('step')).toHaveTextContent('2');
});

test('loops Track 4 with alertGapMs when isOver5Min is true', () => {
  render(<VoiceProbe locale="zh-CN" isOver5Min />);

  fireEvent.click(screen.getByText('startLoop1'));
  const audio = window.MockAudioInstances[0];
  expect(screen.getByTestId('step')).toHaveTextContent('4');
  expect(audio.src).toContain('resources/track4-zh-CN.mp3');

  act(() => { audio.emit('ended'); });
  act(() => { vi.advanceTimersByTime(3999); });
  expect(audio.play).toHaveBeenCalledTimes(1);
  act(() => { vi.advanceTimersByTime(1); });
  expect(audio.play).toHaveBeenCalledTimes(2);
  expect(audio.src).toContain('resources/track4-zh-CN.mp3');
});

test('suspend pauses active playback and resumeIfSuspended resumes the loop', () => {
  render(<VoiceProbe locale="zh-HK" />);

  fireEvent.click(screen.getByText('startLoop1'));
  const audio = window.MockAudioInstances[0];
  audio.pause.mockClear();

  fireEvent.click(screen.getByText('suspend'));
  expect(audio.pause).toHaveBeenCalled();
  expect(screen.getByTestId('looping')).toHaveTextContent('true');

  fireEvent.click(screen.getByText('resume'));
  expect(audio.src).toContain('resources/track2-zh-HK.mp3');
});

test('switches audio source on locale change and cleans up on unmount', () => {
  const { rerender, unmount } = render(<VoiceProbe locale="zh-HK" />);

  fireEvent.click(screen.getByText('startLoop1'));
  const audio = window.MockAudioInstances[0];
  expect(audio.src).toContain('resources/track1-zh-HK.mp3');

  rerender(<VoiceProbe locale="en" />);
  expect(audio.src).toContain('resources/track1-en.mp3');

  audio.pause.mockClear();
  unmount();
  expect(audio.pause).toHaveBeenCalled();
});

test('falls back once to Cache Storage blob URL on error in emergency voice loop', async () => {
  const fakeBlob = new Blob(['mp3'], { type: 'audio/mpeg' });
  const match = vi.fn(async () => ({ ok: true, blob: async () => fakeBlob }));
  vi.stubGlobal('caches', { match });
  const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/emergency-track1');
  const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

  try {
    render(<VoiceProbe locale="zh-HK" />);
    fireEvent.click(screen.getByText('startLoop1'));
    const audio = window.MockAudioInstances[0];
    expect(audio.src).toContain('resources/track1-zh-HK.mp3');

    audio.error = { code: 4 };
    await act(async () => { audio.emit('error'); });

    expect(audio.src).toBe('blob:http://localhost/emergency-track1');
    expect(screen.getByTestId('phase')).toHaveTextContent('playing');

    // Second error on blob URL stops retrying and drops to idle.
    await act(async () => { audio.emit('error'); });
    expect(screen.getByTestId('phase')).toHaveTextContent('idle');
  } finally {
    resetCachedAudioBlobUrls();
    createObjectURLSpy.mockRestore();
    revokeSpy.mockRestore();
    vi.unstubAllGlobals();
  }
});
