'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Gavel } from 'lucide-react';
import { api } from '@/lib/ui/api';
import { useFacilityId } from '@/lib/ui/facility';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DataTable, type Column } from '@/components/app/data-table';
import { Field } from '@/components/app/field';
import { FilterBar } from '@/components/app/filter-bar';
import { EmptyState, PageHeader } from '@/components/app/page-shell';
import { ErrorState, FilteredEmpty, TableSkeleton } from '@/components/app/states';
import { StatusBadge, humanise } from '@/components/app/status-badge';
import { PartyCaseDialog, type PartyCase } from '@/components/app/dispute-case';
import { formatAgo, formatWhen } from '@/components/app/format';

interface Case extends PartyCase {
  practitionerName: string;
  shiftStartsAt: string;
  raisedByFacility: boolean;
  /** The practitioner raised it, nobody here has replied, and it is still live. */
  youMustReply: boolean;
}

const LIVE = ['OPEN', 'UNDER_REVIEW'];

const STATUS_FILTERS = [
  ['all', 'Every case'],
  ['live', 'Still open'],
  ['RESOLVED', 'Decided'],
  ['WITHDRAWN', 'Withdrawn'],
] as const;

/**
 * Disputes over this facility's shifts.
 *
 * A case is an argument between the facility and a practitioner about a shift,
 * decided by somebody at Medilink. The facility was one of its two sides in the
 * rules and in nothing else: no screen, and every route a party needs asked for
 * the practitioner's own standing. Here the facility reads the case, sees what the
 * practitioner attached, adds its own and, if it raised the case, takes it back.
 * What it cannot do is edit or remove evidence, or decide anything.
 *
 * The list is every case the facility is a side of, the open ones first. The API has no
 * filters, so "Still open" and the rest narrow what is already here, which is why there is no
 * search: a facility does not have so many disputes that it needs one.
 *
 * When the practitioner raised the case the facility is the side asked to reply, by a date the
 * case carries. The date is a marker, not a lock: a reply can still be written after it.
 */
export default function FacilityDisputesPage() {
  const facilityId = useFacilityId();
  const [open, setOpen] = useState<Case | null>(null);
  const [filter, setFilter] = useState<string>('all');

  const cases = useQuery({
    queryKey: ['facility-disputes', facilityId],
    queryFn: () => api.get<{ disputes: Case[] }>(`/api/v1/disputes?facilityId=${facilityId}`),
    enabled: Boolean(facilityId),
  });
  const all = cases.data?.disputes ?? [];
  const live = all.filter((row) => LIVE.includes(row.status));
  const awaiting = all.filter((row) => row.youMustReply);
  const rows = all
    .filter((row) =>
      filter === 'all'
        ? true
        : filter === 'live'
          ? LIVE.includes(row.status)
          : row.status === filter,
    )
    // Open cases are the ones waiting on somebody, so they come first; the order within each
    // group is the one the server gave.
    .sort((a, b) => Number(LIVE.includes(b.status)) - Number(LIVE.includes(a.status)));

  const activeCount = filter === 'all' ? 0 : 1;

  const columns: Column<Case>[] = [
    {
      id: 'case',
      header: 'Case',
      role: 'identity',
      cell: (row) => (
        <>
          {humanise(row.category)} · {row.practitionerName}
        </>
      ),
    },
    {
      id: 'shift',
      header: 'Shift',
      cell: (row) => formatWhen(row.shiftStartsAt),
    },
    {
      id: 'raised',
      header: 'Raised',
      cell: (row) => (
        <>
          {formatAgo(row.createdAt)} by {row.raisedByFacility ? 'you' : 'the practitioner'}
        </>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      role: 'status',
      cell: (row) => (
        <span className="flex flex-wrap gap-1.5">
          <StatusBadge status={row.status} />
          {row.youMustReply ? (
            <Badge variant={row.responseOverdue ? 'destructive' : 'warning'}>
              {row.responseOverdue ? 'Reply overdue' : `Reply by ${formatWhen(row.respondBy)}`}
            </Badge>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Disputes"
        description="Cases over your shifts, from either side. A person at Medilink decides each one; until then you can read it, reply to one a practitioner raised, add what you have, and take back one you raised."
      />

      {!facilityId || cases.isPending ? (
        <TableSkeleton label="Loading disputes" columns={4} rows={3} />
      ) : cases.isError && !cases.data ? (
        <ErrorState
          error={cases.error}
          onRetry={() => void cases.refetch()}
          retrying={cases.isFetching}
        />
      ) : all.length === 0 ? (
        <EmptyState
          icon={<Gavel />}
          title="No disputes"
          description="A case appears here when you or a practitioner raise one over a shift."
        />
      ) : (
        <>
          {awaiting.length > 0 ? (
            <Alert variant="warning" className="mb-4">
              <AlertDescription>
                {awaiting.length} {awaiting.length === 1 ? 'case is' : 'cases are'} waiting for your
                reply. Open {awaiting.length === 1 ? 'it' : 'each'} and say what happened from your
                side; the officer reads it before deciding.
              </AlertDescription>
            </Alert>
          ) : null}
          {live.length > 0 ? (
            <Alert variant="info" className="mb-4">
              <AlertDescription>
                {live.length} {live.length === 1 ? 'case is' : 'cases are'} still open. The money
                for a shift in dispute is held back from the practitioner until it is decided.
              </AlertDescription>
            </Alert>
          ) : null}

          <FilterBar
            activeCount={activeCount}
            onClear={() => setFilter('all')}
            busy={cases.isFetching}
            summary={`${rows.length} of ${all.length} ${all.length === 1 ? 'case' : 'cases'}`}
          >
            <Field label="Show" className="md:min-w-[12rem]">
              {(a11y) => (
                <Select value={filter} onValueChange={setFilter}>
                  <SelectTrigger {...a11y}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_FILTERS.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </FilterBar>

          {rows.length === 0 ? (
            <FilteredEmpty
              noun="cases"
              activeCount={activeCount}
              onClear={() => setFilter('all')}
            />
          ) : (
            <DataTable
              caption="Disputes over your shifts"
              rows={rows}
              columns={columns}
              getKey={(row) => row.id}
              actionHeader="Next step"
              action={(row) => (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Open case: ${humanise(row.category)}, ${row.practitionerName}`}
                  onClick={() => setOpen(row)}
                >
                  Open
                </Button>
              )}
            />
          )}
        </>
      )}

      {open && facilityId ? (
        <PartyCaseDialog
          viewer={{ side: 'FACILITY', facilityId }}
          row={open}
          title={`${humanise(open.category)} · ${open.practitionerName}`}
          description={`Shift ${formatWhen(open.shiftStartsAt)} · raised by ${open.raisedByFacility ? 'you' : 'the practitioner'}`}
          listKey={['facility-disputes']}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
