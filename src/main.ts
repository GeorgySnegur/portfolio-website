import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/fraunces/wght-italic.css';
import './style.css';
import { setupPlayers } from './video';
import {
  applyLang,
  detectLang,
  readSavedLang,
  saveLang,
  type Lang,
} from './i18n';

// Language: pick on load, switch on click.
applyLang(document, detectLang(navigator.languages ?? [], readSavedLang()));

document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const lang = btn.dataset.lang as Lang;
    saveLang(lang);
    applyLang(document, lang);
  });
});

// Mobile menu: the button opens and closes the link list.
const toggle = document.querySelector<HTMLButtonElement>('.nav-toggle');
const menu = document.getElementById('nav-menu');

function setMenu(open: boolean): void {
  toggle?.setAttribute('aria-expanded', String(open));
  menu?.classList.toggle('is-open', open);
}

toggle?.addEventListener('click', () => {
  setMenu(toggle.getAttribute('aria-expanded') !== 'true');
});

// Close after picking a link, or on Escape.
menu?.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => setMenu(false));
});

document.addEventListener('keydown', (event) => {
  if (
    event.key === 'Escape' &&
    toggle?.getAttribute('aria-expanded') === 'true'
  ) {
    setMenu(false);
    toggle.focus();
  }
});

// Demo videos on project pages.
setupPlayers();

// Featured card glow: intensifies as the mouse approaches.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const cards = document.querySelectorAll<HTMLElement>('.card--featured');
  const reach = 300;
  let cardFrame = 0;
  document.addEventListener('pointermove', (event) => {
    cancelAnimationFrame(cardFrame);
    cardFrame = requestAnimationFrame(() => {
      for (const card of cards) {
        const box = card.getBoundingClientRect();
        const dx = Math.max(
          box.left - event.clientX,
          0,
          event.clientX - box.right,
        );
        const dy = Math.max(
          box.top - event.clientY,
          0,
          event.clientY - box.bottom,
        );
        const distance = Math.hypot(dx, dy);
        const glow = Math.max(0, 1 - distance / reach);
        card.style.setProperty('--glow', glow.toFixed(3));
      }
    });
  });
  document.documentElement.addEventListener('pointerleave', () => {
    for (const card of cards) card.style.setProperty('--glow', '0');
  });
}

// Testimonial quote links to its project card. Clicking it, or arriving
// with the hash already set, pulses the card so it's easy to spot.
function highlightCard(id: string): void {
  const card = document.getElementById(id);
  if (!card) return;
  card.classList.remove('card--highlight');
  void card.offsetWidth; // Restart the animation even on repeat clicks.
  card.classList.add('card--highlight');
}

document.addEventListener('animationend', (event) => {
  const target = event.target as HTMLElement;
  if (target.classList?.contains('card--highlight')) {
    target.classList.remove('card--highlight');
  }
});

document
  .querySelectorAll<HTMLAnchorElement>('a[href$="#project-gina"]')
  .forEach((link) => {
    link.addEventListener('click', () => highlightCard('project-gina'));
  });

if (location.hash === '#project-gina') highlightCard('project-gina');

// Name pop: touch screens have no hover, so a tap pops the word briefly.
document.querySelectorAll<HTMLElement>('.name-word').forEach((word) => {
  let timer = 0;
  word.addEventListener('click', () => {
    word.classList.add('is-popped');
    clearTimeout(timer);
    timer = window.setTimeout(() => word.classList.remove('is-popped'), 700);
  });
});

// Name halo: glow fades in as the mouse comes within 250px of the name,
// and switches off once the mouse is on the name (the pop takes over).
// Only on devices with a real mouse.
const heroName = document.querySelector<HTMLElement>('.hero-name');
if (heroName && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const reach = 250;
  let frame = 0;
  document.addEventListener('pointermove', (event) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const box = heroName.getBoundingClientRect();
      const dx = Math.max(
        box.left - event.clientX,
        0,
        event.clientX - box.right,
      );
      const dy = Math.max(
        box.top - event.clientY,
        0,
        event.clientY - box.bottom,
      );
      const distance = Math.hypot(dx, dy);
      const glow = distance === 0 ? 0 : Math.max(0, 1 - distance / reach);
      heroName.style.setProperty('--glow', glow.toFixed(3));
    });
  });
  document.documentElement.addEventListener('pointerleave', () => {
    heroName.style.setProperty('--glow', '0');
  });
}
