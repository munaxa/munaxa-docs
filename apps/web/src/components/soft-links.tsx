'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

/**
 * Tabs and filter chips switch without reloading the whole page (owner test, 20 Dec 2026: "when
 * switching between buttons the whole page refreshed, is that practical?" and "this is in all
 * websites").
 *
 * A tab or a chip is a link to the same page with other choices in its address, which keeps it
 * shareable and working without JavaScript. Mounted once in the layout, this listens for a plain
 * click on such a link (same site, same path, only the `?…` part changes) and asks the router for
 * the new address instead: the menu, the heading and everything around the list stay on screen,
 * the scroll position stays, and only what changed is drawn again. Any other click (a new tab, a
 * download, another page, a modifier key) goes on as the browser would. A filter form sent with
 * `method="get"` to the same page (the date period, a search box) is treated the same way.
 */

const plainClick = (event: MouseEvent): boolean =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** A link the browser should follow itself: another window, a download, or marked so. */
const hardLink = (link: HTMLAnchorElement): boolean =>
  link.target !== '' || link.hasAttribute('download') || link.dataset['hardLink'] !== undefined;

// This website checks addresses against its pages (typed routes); a same-page address is one.
const soft = (event: MouseEvent): URL | undefined => {
  if (!plainClick(event)) return undefined;
  const link = (event.target as Element | null)?.closest('a') ?? null;
  if (link === null || hardLink(link)) return undefined;
  const to = new URL(link.href, window.location.href);
  const here = new URL(window.location.href);
  const samePage = to.origin === here.origin && to.pathname === here.pathname;
  return samePage && to.search !== here.search ? to : undefined;
};

/** A filter form (`method="get"`) on the same page: its choices become the new address. */
const softForm = (event: SubmitEvent): URL | undefined => {
  const form = event.target;
  if (event.defaultPrevented || !(form instanceof HTMLFormElement)) return undefined;
  if (form.method.toLowerCase() !== 'get' || form.target !== '') return undefined;
  const to = new URL(form.action || window.location.href, window.location.href);
  if (to.origin !== window.location.origin || to.pathname !== window.location.pathname) {
    return undefined;
  }
  const data = new FormData(form, event.submitter);
  to.search = new URLSearchParams(
    [...data.entries()].flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  ).toString();
  return to;
};

export const SoftLinks = (): ReactNode => {
  const router = useRouter();
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const to = soft(event);
      if (to === undefined) return;
      event.preventDefault();
      router.push(`${to.pathname}${to.search}${to.hash}` as Route, { scroll: false });
    };
    const onSubmit = (event: SubmitEvent): void => {
      const to = softForm(event);
      if (to === undefined) return;
      event.preventDefault();
      router.push(`${to.pathname}${to.search}${to.hash}` as Route, { scroll: false });
    };
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('submit', onSubmit);
    };
  }, [router]);
  return null;
};
