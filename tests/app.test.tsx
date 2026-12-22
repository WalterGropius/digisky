// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';

let root: Root;
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
const click = (el: HTMLElement) => act(async () => el.click());

async function open(search = '') {
  history.replaceState(null, '', `/${search}`);
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot($('#root'));
  await act(async () => root.render(<App />));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  HTMLCanvasElement.prototype.getContext = () => null; // no WebGL here: the CSS sky takes over
  vi.stubGlobal('fetch', async (url: string) =>
    String(url).startsWith('/api/geo')
      ? Response.json({ lat: 48.86, lon: 2.35, city: 'Paris', country: 'FR', timezone: 'Europe/Paris' })
      : Promise.reject(new Error('offline')),
  );
  localStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('app', () => {
  it('previews a moment from the URL', async () => {
    await open('?lat=50.08&lon=14.42&tz=Europe/Prague&date=2026-06-21&at=13:00&weather=clear');
    expect($('.phase').textContent).toBe('Midday');
    expect($('.sky-canvas').dataset.failed).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--sky-ink')).toMatch(/^#/);
  });
  it('leaves the focus alone in Settings while the clock ticks', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await open('?lat=50.08&lon=14.42&tz=Europe/Prague');
    await click($('[aria-label=Settings]'));
    expect(document.activeElement).toBe($('.sheet'));
    $('input[type=search]').focus();
    await act(async () => vi.advanceTimersByTime(21_000));
    expect(document.activeElement).toBe($('input[type=search]'));
  });
  it('goes back from the precise location to the automatic one', async () => {
    const getCurrentPosition = (ok: PositionCallback) => ok({ coords: { latitude: 35.68, longitude: 139.69 } } as GeolocationPosition);
    vi.stubGlobal('navigator', Object.create(navigator, {
      geolocation: { value: { getCurrentPosition } },
      permissions: { value: { query: async () => ({ state: 'granted' }) } },
    }));
    await open();
    await click($('[aria-label=Settings]'));
    await click(button('Use precise location'));
    expect($('.place-line').textContent).toContain('Precise location');
    await click(button('Automatic'));
    expect($('.place-line').textContent).toContain('Paris');
  });
  it('moves the walk with the sunset', async () => {
    await open('?lat=50.08&lon=14.42&tz=Europe/Prague&date=2026-12-21&at=12:00');
    const walk = () => document.querySelectorAll('.task-time')[2].textContent!;
    expect(walk()).toMatch(/^15:/);
    await click($('[aria-label=Settings]'));
    await click(button('Midsummer'));
    expect(walk()).toMatch(/^20:/);
  });
  it('does not promise a sunset on a polar day', async () => {
    await open('?lat=78.2&lon=15.6&tz=Arctic/Longyearbyen&date=2026-06-21&at=16:00');
    expect($('.lamp-stage').textContent).toContain('an early wind-down');
  });
  it('ignores cached weather older than its forecast', async () => {
    const old = Date.now() - 5 * 86_400_000;
    const sample = { cloudCover: 0, precipitation: 0, weatherCode: 0, temperature: 31 };
    localStorage.setItem('digisky:wx:50.08,14.42', JSON.stringify({
      current: { ...sample, time: old }, hourly: { time: [old, old + 86_400_000], samples: [sample, sample] }, fetchedAt: old,
    }));
    await open('?lat=50.08&lon=14.42&tz=Europe/Prague');
    expect($('.lede').textContent).not.toContain('31 °C');
    expect($('.lede').textContent).toContain('Weather unavailable');
  });
});
