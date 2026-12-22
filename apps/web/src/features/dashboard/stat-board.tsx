'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { Children, type ReactNode } from 'react';

import { cn } from '@munaxa/ui';

/**
 * Home's figures in the owner's look — Docs "Reading desk", 22 Dec 2026.
 *
 * The same cards as Work and School: one big dark card for the figure that needs doing, and light
 * shadowed cards with a thin bar for the rest. Every figure is the caller's; nothing is worked out
 * here, and a figure the reader may not see stays "—" with the reason as its second line.
 */

/** One light card: label and a short second line on one side, the figure on the other. */
export function DeskStat({
  label,
  hint,
  value,
  href,
  alert = false,
}: {
  readonly label: ReactNode;
  readonly hint?: ReactNode;
  readonly value: ReactNode;
  readonly href?: Route | undefined;
  /** A figure above zero that is a problem (overdue), drawn in the warning colour. */
  readonly alert?: boolean;
}): ReactNode {
  const body = (
    <div className="docs-stat flex h-full min-h-[5.25rem] items-center justify-between gap-4 px-5 py-4">
      <span className="flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden className="docs-stat-bar h-9 w-1 shrink-0 rounded-full" />
        <span className="flex min-w-0 flex-col">
          <span className="text-[15px] leading-snug font-semibold">{label}</span>
          {hint === undefined ? null : (
            <span className="text-muted-foreground text-[13px] leading-snug">{hint}</span>
          )}
        </span>
      </span>
      <span
        className={cn(
          'shrink-0 text-3xl font-semibold whitespace-nowrap tabular-nums',
          alert ? 'text-destructive-strong' : 'docs-stat-value',
        )}
      >
        {value}
      </span>
    </div>
  );

  if (href === undefined) {
    return body;
  }
  return (
    <Link
      href={href}
      className="focus-visible:ring-ring block h-full rounded-[1.25rem] transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none"
    >
      {body}
    </Link>
  );
}

/** The big dark card, for the one figure on Home that needs doing. */
export function DeskLead({
  label,
  hint,
  value,
  action,
}: {
  readonly label: ReactNode;
  readonly hint?: ReactNode;
  readonly value: ReactNode;
  readonly action?: { readonly label: string; readonly href: Route } | undefined;
}): ReactNode {
  return (
    <div className="docs-lead flex h-full min-h-48 flex-col justify-center gap-5 p-6">
      <div className="flex flex-col gap-2">
        <span className="text-5xl leading-none font-semibold tabular-nums">
          <bdi>{value}</bdi>
        </span>
        <span className="text-xl font-semibold">{label}</span>
        {hint === undefined ? null : <span className="text-sm text-white/85">{hint}</span>}
      </div>
      {action === undefined ? null : (
        <Link href={action.href} className="docs-lead-button">
          {action.label}
          <span aria-hidden className="inline-block rtl:-scale-x-100">
            →
          </span>
        </Link>
      )}
    </div>
  );
}

/**
 * The big card beside the light cards. Four cards go two to a row; three, or more than four, go
 * three to a row on wide screens, so the big card stays the height of its own text and lines up
 * with the cards.
 */
export function DeskBoard({
  lead,
  children,
}: {
  readonly lead: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  const count = Children.count(children);
  const many = count > 4;
  // Three cards stand in one row beside the big card, each its full height, rather than two and a
  // gap.
  const three = count === 3;
  return (
    <section
      className={cn(
        'grid gap-4',
        many || three
          ? 'lg:grid-cols-[1fr_2fr] xl:grid-cols-[1fr_3fr]'
          : 'lg:grid-cols-[1.25fr_2fr]',
      )}
    >
      {lead}
      <div
        className={cn(
          'grid gap-4 sm:grid-cols-2',
          many && 'xl:grid-cols-3',
          three && 'xl:grid-cols-3',
        )}
      >
        {children}
      </div>
    </section>
  );
}
