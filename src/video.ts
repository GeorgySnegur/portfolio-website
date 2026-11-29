// Minimal video player: one play/pause button and a thin progress line.
// Autoplay (muted, looping) only when it is visible on screen and the visitor
// has not asked for reduced motion or data saving. If the browser blocks
// autoplay, the video simply stays paused with the play button showing.

import { strings, type Lang } from './i18n';

const MOBILE = '(max-width: 767px)';

function label(key: string): string {
  const lang = (document.documentElement.lang as Lang) || 'en';
  return (strings[lang] ?? strings.en)[key] ?? key;
}

function wantsAutoplay(reduceMotion: MediaQueryList): boolean {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean };
    }
  ).connection;
  return !reduceMotion.matches && connection?.saveData !== true;
}

function setupPlayer(player: HTMLElement): void {
  const video = player.querySelector<HTMLVideoElement>('video');
  const button = player.querySelector<HTMLButtonElement>('.player-toggle');
  const bar = player.querySelector<HTMLElement>('.player-progress span');
  if (!video || !button || !bar) return;

  // With JavaScript we use our own controls instead of the browser ones.
  video.controls = false;
  video.muted = true;
  button.hidden = false;
  player.classList.add('has-js');

  // The poster has to match the video the browser picks.
  const poster = matchMedia(MOBILE).matches
    ? video.dataset.posterMobile
    : video.dataset.posterDesktop;
  if (poster) video.poster = poster;

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let userPaused = false;
  let visible = false;
  let frame = 0;

  const updateButton = () => {
    const playing = !video.paused;
    player.classList.toggle('is-playing', playing);
    const key = playing ? 'video.pause' : 'video.play';
    button.dataset.i18nAttr = `aria-label:${key}`;
    button.setAttribute('aria-label', label(key));
  };

  const drawProgress = () => {
    const ratio = video.duration ? video.currentTime / video.duration : 0;
    bar.style.transform = `scaleX(${ratio})`;
    if (!video.paused) frame = requestAnimationFrame(drawProgress);
  };

  const tryAutoplay = () => {
    if (visible && !userPaused && wantsAutoplay(reduceMotion)) {
      video.play().catch(() => updateButton());
    }
  };

  video.addEventListener('play', () => {
    updateButton();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawProgress);
  });
  video.addEventListener('pause', () => {
    updateButton();
    cancelAnimationFrame(frame);
    drawProgress();
  });

  const toggle = () => {
    if (video.paused) {
      userPaused = false;
      video.play().catch(() => updateButton());
    } else {
      userPaused = true;
      video.pause();
    }
  };
  button.addEventListener('click', toggle);
  video.addEventListener('click', toggle);

  // Play while on screen, pause when scrolled away (saves battery and data).
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (visible) tryAutoplay();
      else if (!video.paused) video.pause();
    },
    { threshold: 0.35 },
  ).observe(player);

  reduceMotion.addEventListener('change', () => {
    if (reduceMotion.matches && !video.paused) video.pause();
  });

  updateButton();
}

export function setupPlayers(): void {
  document.querySelectorAll<HTMLElement>('[data-player]').forEach(setupPlayer);
}
