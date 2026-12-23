import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TriangleAlert } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Card } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Illustration, type IllustrationName } from '@/components/app/illustration';
import { DocumentTitle } from '@/components/app/document-title';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

export interface Crumb {
  label: string;
  /** Omitted on the page you are on. */
  href?: string;
}

/**
 * The top of every page, the same on all of them.
 *
 * `breadcrumbs` is for a page that is somewhere *inside* another — a shift inside Shifts, a
 * record inside a queue. On a wide screen it is the usual trail. On a phone a trail of three
 * wraps over two lines and each crumb is a thin target, so it becomes one large "back to"
 * link to the parent, which is what somebody standing in a corridor wants.
 *
 * `action` is the page's one primary action. A page with two competing primary buttons has
 * not decided what it is for.
 */
export function PageHeader({
  title,
  description,
  action,
  breadcrumbs,
  meta,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  breadcrumbs?: Crumb[];
  /** A status or a reference shown beside the title: a badge, a record number. */
  meta?: ReactNode;
}) {
  const parent =
    breadcrumbs && breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : undefined;

  return (
    <header className="mb-6">
      <DocumentTitle title={title} />
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <>
          {parent?.href ? (
            <Link
              href={parent.href}
              className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline sm:hidden"
            >
              <ArrowLeft className="size-4" aria-hidden="true" /> {parent.label}
            </Link>
          ) : null}
          <Breadcrumb className="mb-2 hidden sm:block">
            <BreadcrumbList>
              {breadcrumbs.map((crumb, index) => {
                const last = index === breadcrumbs.length - 1;
                return (
                  <BreadcrumbItem key={`${crumb.label}-${index}`}>
                    {last || !crumb.href ? (
                      <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink asChild>
                        <Link href={crumb.href}>{crumb.label}</Link>
                      </BreadcrumbLink>
                    )}
                    {last ? null : <BreadcrumbSeparator />}
                  </BreadcrumbItem>
                );
              })}
            </BreadcrumbList>
          </Breadcrumb>
        </>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        {/* On a wide screen the words give way to the actions, which stay on the right however
            many there are; on a narrow one the actions go underneath, as before. */}
        <div className="min-w-0 lg:flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-balance text-h1">
              {title}
            </h1>
            {meta}
          </div>
          {description ? (
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </header>
  );
}

/**
 * Empty is a design state, not an absence.
 *
 * "Nothing waiting" and "this failed to load" look identical if the empty
 * case is a blank area, and the difference matters enormously to somebody
 * whose job is to clear a queue.
 */
export function EmptyState({
  icon,
  illustration,
  title,
  description,
  compact = false,
  action,
}: {
  icon?: ReactNode;
  /**
   * A spot illustration in place of the icon, for the screens a person meets as a first impression
   * or a reward: nothing here yet, or everything done. Falls back to `icon` if the picture is not there.
   */
  illustration?: IllustrationName;
  title: string;
  description?: string;
  /** For a list that sits under a form on the same page, where a tall empty box pushes the next step off screen. */
  compact?: boolean;
  /** What to do about it: the first shift to publish, the filter to clear. */
  action?: ReactNode;
}) {
  return (
    <Card
      className={cn(
        'flex flex-col items-center justify-center gap-3 border-dashed text-center shadow-none',
        compact ? 'py-8' : 'py-16',
      )}
    >
      {illustration ? (
        <Illustration name={illustration} size={compact ? 'sm' : 'md'} fallback={icon} />
      ) : icon ? (
        <div className="text-muted-foreground [&_svg]:size-8">{icon}</div>
      ) : null}
      <div>
        <p className="font-medium">{title}</p>
        {description ? (
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </Card>
  );
}

/**
 * The third state of every list, beside loading and empty: it did not arrive.
 *
 * Said the same way everywhere — what could not be loaded, then a way to try again — because
 * on a weak connection this is a screen people meet weekly, and a bare "could not be
 * loaded" with no next step sends them to support for something a second tap would fix.
 * It is announced, since it appears because something went wrong.
 */
export function ErrorState({
  message,
  onRetry,
  retrying = false,
}: {
  /** What did not arrive, as a sentence: "Your offers could not be loaded." */
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>{message}</span>
        {onRetry ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry} loading={retrying}>
            Try again
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/**
 * Cards the shape of the cards that are coming, not a spinner. The shapes are for the eye; the
 * status line is for a screen reader, which otherwise meets a page of hidden boxes.
 */
export function QueueSkeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-4" aria-busy="true">
      <p role="status" className="sr-only">
        {label}…
      </p>
      {Array.from({ length: rows }).map((_, index) => (
        <Card key={index} className="p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="w-full space-y-2.5">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-5 w-20 shrink-0" />
          </div>
        </Card>
      ))}
    </div>
  );
}

/** A labelled value, used everywhere a record is summarised. */
export function Detail({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      {/* Wraps rather than truncates: an email, a facility name or a reference cut off at an
          ellipsis is a value nobody can read, and a hover title is no use on a phone. */}
      <dd className="mt-0.5 text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function DetailGrid({ children }: { children: ReactNode }) {
  // Sized by the card it is in, not by the screen: `lg:grid-cols-4` counted
  // the viewport, so a card that shares a row with another (half the width)
  // was still cut into four columns and cramped. Auto-fit asks each column for
  // at least 9rem and lets the card decide how many fit.
  return (
    <dl className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))]">
      {children}
    </dl>
  );
}
