import { useEffect, useState } from 'react';

/**
 * Which of these page sections the reader is in: the last one whose top has scrolled above
 * a line a third of the way down the window. At the very bottom of the page the last section
 * counts, since a short final section could never reach that line.
 *
 * Driven by scroll position rather than IntersectionObserver so it behaves the same everywhere
 * and can be tested without a browser.
 */
export function pickActiveSection(
  tops: Array<{ id: string; top: number }>,
  viewportHeight: number,
  atBottom: boolean,
): string | undefined {
  if (tops.length === 0) {
    return undefined;
  }
  if (atBottom) {
    return tops[tops.length - 1].id;
  }
  const line = viewportHeight / 3;
  let active = tops[0].id;
  for (const section of tops) {
    if (section.top <= line) {
      active = section.id;
    }
  }
  return active;
}

export function useActiveSection(ids: string[]): string {
  const [active, setActive] = useState(ids[0]);
  const key = ids.join('|');

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const tops = ids
        .map((id) => ({ id, element: document.getElementById(id) }))
        .filter((entry): entry is { id: string; element: HTMLElement } => entry.element !== null)
        .map(({ id, element }) => ({ id, top: element.getBoundingClientRect().top }));
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      // Scrolled-to-bottom is meaningless on a page too short to scroll.
      const scrollable = document.documentElement.scrollHeight > window.innerHeight + 2;
      const next = pickActiveSection(tops, window.innerHeight, atBottom && scrollable);
      if (next) {
        setActive(next);
      }
    };
    const schedule = () => {
      if (frame === 0) {
        frame = window.requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
      }
    };
    // `ids` is covered by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return active;
}
