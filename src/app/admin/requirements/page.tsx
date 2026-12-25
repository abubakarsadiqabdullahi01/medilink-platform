'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/ui/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ConfirmDialog } from '@/components/app/confirm-dialog';
import { Field } from '@/components/app/field';
import { EmptyState, PageHeader } from '@/components/app/page-shell';
import { ErrorState, ListSkeleton } from '@/components/app/states';

interface Overview {
  categories: { id: string; name: string; regulator: string | null; practitioners: number }[];
  types: {
    id: string;
    key: string;
    name: string;
    issuer: string;
    expires: boolean;
    reviewDays: number;
    verificationMethod: string;
  }[];
  requirements: {
    id: string;
    professionalCategoryId: string;
    credentialTypeId: string;
    isMandatory: boolean;
  }[];
}

/** How an officer checks a document, in their words. Each is a different review on the credentials queue. */
const METHODS: [string, string][] = [
  ['document_review', 'An officer reads the uploaded document'],
  ['nimc_verification', 'The NIN is checked (identity)'],
  ['mdcn_status_check', "The number is checked against the regulator's register"],
];
const methodWords = (method: string) => METHODS.find(([value]) => value === method)?.[1] ?? method;

type Pending =
  | { kind: 'set'; categoryId: string; typeId: string; isMandatory: boolean }
  | { kind: 'remove'; requirementId: string; categoryId: string; typeId: string };

/**
 * Which documents each profession must have verified before it can be offered work (CRE-01, CFG-01).
 *
 * These were seeded for doctors only and could be changed only by a developer, so every other
 * profession could be approved with no document at all. What each profession needs is the
 * regulators' to say; this is where compliance enters it, and every change is on the audit trail.
 */
export default function RequirementsPage() {
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: ['credential-requirements'],
    queryFn: () => api.get<Overview>('/api/v1/credential-types'),
  });

  const [pending, setPending] = useState<Pending | null>(null);
  const [adding, setAdding] = useState<Record<string, { typeId: string; mandatory: string }>>({});
  // Adding a type, or (with an id) changing one.
  const [newType, setNewType] = useState<null | {
    id?: string;
    name: string;
    issuer: string;
    expires: string;
    reviewDays: string;
    verificationMethod: string;
  }>(null);

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['credential-requirements'] });
    // Practitioners' forms and the eligibility rule read these through the reference data.
    void queryClient.invalidateQueries({ queryKey: ['reference'] });
  }

  const setRequirement = useMutation({
    mutationFn: (input: { categoryId: string; typeId: string; isMandatory: boolean }) =>
      api.post('/api/v1/credential-requirements', {
        professionalCategoryId: input.categoryId,
        credentialTypeId: input.typeId,
        isMandatory: input.isMandatory,
      }),
    onSuccess: (_data, input) => {
      toast.success(input.isMandatory ? 'Now required' : 'Now optional');
      setAdding((was) => ({ ...was, [input.categoryId]: { typeId: '', mandatory: 'yes' } }));
      setPending(null);
      refresh();
    },
    onError: (error) => toast.error('Could not save it', { description: errorMessage(error) }),
  });

  const removeRequirement = useMutation({
    mutationFn: (id: string) => api.del(`/api/v1/credential-requirements/${id}`),
    onSuccess: () => {
      toast.success('No longer asked for');
      setPending(null);
      refresh();
    },
    onError: (error) => toast.error('Could not remove it', { description: errorMessage(error) }),
  });

  const createType = useMutation({
    mutationFn: (input: NonNullable<typeof newType>) => {
      const fields = {
        name: input.name,
        issuer: input.issuer,
        expires: input.expires === 'yes',
        reviewDays: Number(input.reviewDays),
      };
      return input.id
        ? api.patch(`/api/v1/credential-types/${input.id}`, fields)
        : api.post('/api/v1/credential-types', {
            ...fields,
            verificationMethod: input.verificationMethod,
          });
    },
    onSuccess: (_data, input) => {
      if (input.id) toast.success('Document type changed');
      else
        toast.success('Document type added', {
          description: 'Ask a profession for it below to make it count.',
        });
      setNewType(null);
      refresh();
    },
    onError: (error) => toast.error('Could not save it', { description: errorMessage(error) }),
  });

  const data = overview.data;
  const typeOf = (id: string) => data?.types.find((type) => type.id === id);
  const categoryOf = (id: string) => data?.categories.find((category) => category.id === id);

  return (
    <>
      <PageHeader
        title="Documents required"
        description="What each profession must have verified before it can be offered a shift. Required documents stop anybody without them from being matched; optional ones are offered on their form but do not."
        action={
          <Button
            variant="outline"
            onClick={() =>
              setNewType({
                name: '',
                issuer: '',
                expires: 'yes',
                reviewDays: '365',
                verificationMethod: 'document_review',
              })
            }
          >
            <Plus />
            Add a document type
          </Button>
        }
      />

      {overview.isPending ? (
        <ListSkeleton rows={4} label="Loading the requirements" />
      ) : overview.isError ? (
        <ErrorState
          error={overview.error}
          onRetry={() => void overview.refetch()}
          retrying={overview.isFetching}
        />
      ) : !data || data.categories.length === 0 ? (
        <EmptyState icon={<FileCheck2 />} title="No professions are set up" />
      ) : (
        <div className="space-y-4">
          {data.categories.map((category) => {
            const asked = data.requirements
              .filter((row) => row.professionalCategoryId === category.id)
              .sort((a, b) => Number(b.isMandatory) - Number(a.isMandatory));
            const notAsked = data.types.filter(
              (type) => !asked.some((row) => row.credentialTypeId === type.id),
            );
            const draft = adding[category.id] ?? { typeId: '', mandatory: 'yes' };
            const required = asked.filter((row) => row.isMandatory).length;
            return (
              <Card key={category.id}>
                <CardHeader className="pb-3">
                  <h2 className="text-lg font-semibold leading-none tracking-tight">
                    {category.name}
                  </h2>
                  <CardDescription>
                    {category.regulator ? `${category.regulator} · ` : ''}
                    {category.practitioners}{' '}
                    {category.practitioners === 1 ? 'practitioner' : 'practitioners'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {required === 0 ? (
                    <Alert variant="warning">
                      <AlertDescription>
                        Nothing is required. Anybody in this profession can be approved with no
                        document verified.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  {asked.length > 0 ? (
                    <ul className="divide-y rounded-lg border">
                      {asked.map((row) => {
                        const type = typeOf(row.credentialTypeId);
                        return (
                          <li
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                          >
                            <div className="min-w-0">
                              <p className="font-medium">{type?.name}</p>
                              <p className="text-sm text-muted-foreground">
                                {type?.issuer} · {type ? methodWords(type.verificationMethod) : ''}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={row.isMandatory ? 'warning' : 'secondary'}>
                                {row.isMandatory ? 'Required' : 'Optional'}
                              </Badge>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  row.isMandatory
                                    ? setRequirement.mutate({
                                        categoryId: category.id,
                                        typeId: row.credentialTypeId,
                                        isMandatory: false,
                                      })
                                    : setPending({
                                        kind: 'set',
                                        categoryId: category.id,
                                        typeId: row.credentialTypeId,
                                        isMandatory: true,
                                      })
                                }
                                aria-label={`${row.isMandatory ? 'Make optional' : 'Make required'}: ${type?.name} for ${category.name}`}
                              >
                                {row.isMandatory ? 'Make optional' : 'Make required'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setPending({
                                    kind: 'remove',
                                    requirementId: row.id,
                                    categoryId: category.id,
                                    typeId: row.credentialTypeId,
                                  })
                                }
                                aria-label={`Stop asking ${category.name} for ${type?.name}`}
                              >
                                Remove
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}

                  {notAsked.length > 0 ? (
                    <div className="flex flex-col gap-3 md:flex-row md:items-end">
                      <Field label="Ask for a document" className="min-w-0 md:flex-1">
                        {(a11y) => (
                          <Select
                            value={draft.typeId}
                            onValueChange={(value) =>
                              setAdding((was) => ({
                                ...was,
                                [category.id]: { ...draft, typeId: value },
                              }))
                            }
                          >
                            <SelectTrigger {...a11y}>
                              <SelectValue placeholder="Choose a document type" />
                            </SelectTrigger>
                            <SelectContent>
                              {notAsked.map((type) => (
                                <SelectItem key={type.id} value={type.id}>
                                  {type.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </Field>
                      <Field label="As" className="md:w-40">
                        {(a11y) => (
                          <Select
                            value={draft.mandatory}
                            onValueChange={(value) =>
                              setAdding((was) => ({
                                ...was,
                                [category.id]: { ...draft, mandatory: value },
                              }))
                            }
                          >
                            <SelectTrigger {...a11y}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="yes">Required</SelectItem>
                              <SelectItem value="no">Optional</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </Field>
                      <Button
                        disabled={!draft.typeId}
                        loading={setRequirement.isPending}
                        onClick={() =>
                          draft.mandatory === 'yes'
                            ? setPending({
                                kind: 'set',
                                categoryId: category.id,
                                typeId: draft.typeId,
                                isMandatory: true,
                              })
                            : setRequirement.mutate({
                                categoryId: category.id,
                                typeId: draft.typeId,
                                isMandatory: false,
                              })
                        }
                      >
                        Add
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}

          <Card>
            <CardHeader className="pb-3">
              <h2 className="text-lg font-semibold leading-none tracking-tight">Document types</h2>
              <CardDescription>
                Every kind of document the platform knows. A type counts for a profession only once
                that profession is asked for it above.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y rounded-lg border">
                {data.types.map((type) => (
                  <li
                    key={type.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{type.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {type.issuer} · {methodWords(type.verificationMethod)} ·{' '}
                        {type.expires
                          ? `reviewed every ${type.reviewDays} days`
                          : 'does not expire'}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${type.name}`}
                      onClick={() =>
                        setNewType({
                          id: type.id,
                          name: type.name,
                          issuer: type.issuer,
                          expires: type.expires ? 'yes' : 'no',
                          reviewDays: String(type.reviewDays),
                          verificationMethod: type.verificationMethod,
                        })
                      }
                    >
                      Edit
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Making a document required is immediate for everybody in the profession: said before it is done. */}
      <ConfirmDialog
        open={pending?.kind === 'set'}
        onOpenChange={(next) => !next && setPending(null)}
        title="Make this document required"
        object={
          pending
            ? `${typeOf(pending.typeId)?.name ?? ''} · ${categoryOf(pending.categoryId)?.name ?? ''}`
            : ''
        }
        consequence={
          pending ? (
            <>
              Every {categoryOf(pending.categoryId)?.name ?? 'practitioner'} who has not had it
              verified stops being offered shifts until they submit it and an officer verifies it.
              There {categoryOf(pending.categoryId)?.practitioners === 1 ? 'is' : 'are'}{' '}
              {categoryOf(pending.categoryId)?.practitioners ?? 0} in this profession now.
            </>
          ) : null
        }
        reversible={{
          tone: 'open',
          label: 'Can be undone',
          detail: 'Make it optional again here.',
        }}
        confirmLabel="Make it required"
        cancelLabel="Not yet"
        loading={setRequirement.isPending}
        onConfirm={() =>
          pending?.kind === 'set' &&
          setRequirement.mutate({
            categoryId: pending.categoryId,
            typeId: pending.typeId,
            isMandatory: true,
          })
        }
      />

      <ConfirmDialog
        open={pending?.kind === 'remove'}
        onOpenChange={(next) => !next && setPending(null)}
        title="Stop asking for this document"
        object={
          pending
            ? `${typeOf(pending.typeId)?.name ?? ''} · ${categoryOf(pending.categoryId)?.name ?? ''}`
            : ''
        }
        consequence="It is no longer asked of this profession or needed to be offered work. Anything already submitted or verified stays on record."
        reversible={{ tone: 'open', label: 'Can be undone', detail: 'Ask for it again here.' }}
        confirmLabel="Stop asking for it"
        cancelLabel="Keep it"
        loading={removeRequirement.isPending}
        onConfirm={() =>
          pending?.kind === 'remove' && removeRequirement.mutate(pending.requirementId)
        }
      />

      <Dialog open={newType !== null} onOpenChange={(next) => !next && setNewType(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {newType?.id ? 'Change a document type' : 'Add a document type'}
            </DialogTitle>
            <DialogDescription>
              {newType?.id
                ? 'Practitioners and officers see the new name straight away. How it is checked cannot change: submissions already made were checked that way.'
                : 'For example the NMCN licence to practise. It counts for a profession once that profession is asked for it.'}
            </DialogDescription>
          </DialogHeader>
          {newType ? (
            <div className="space-y-4">
              <Field label="Name">
                <Input
                  value={newType.name}
                  maxLength={120}
                  onChange={(event) => setNewType({ ...newType, name: event.target.value })}
                />
              </Field>
              <Field label="Issued by" hint="The body that issues it, for example NMCN.">
                <Input
                  value={newType.issuer}
                  maxLength={120}
                  onChange={(event) => setNewType({ ...newType, issuer: event.target.value })}
                />
              </Field>
              <Field label="How an officer checks it">
                {(a11y) => (
                  <Select
                    disabled={Boolean(newType.id)}
                    value={newType.verificationMethod}
                    onValueChange={(value) => setNewType({ ...newType, verificationMethod: value })}
                  >
                    <SelectTrigger {...a11y}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {METHODS.map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Expires">
                  {(a11y) => (
                    <Select
                      value={newType.expires}
                      onValueChange={(value) => setNewType({ ...newType, expires: value })}
                    >
                      <SelectTrigger {...a11y}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="yes">Yes, it is renewed</SelectItem>
                        <SelectItem value="no">No, it is for life</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </Field>
                <Field label="Reviewed every (days)">
                  <Input
                    inputMode="numeric"
                    value={newType.reviewDays}
                    onChange={(event) =>
                      setNewType({ ...newType, reviewDays: event.target.value.replace(/\D/g, '') })
                    }
                  />
                </Field>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewType(null)}>
              Cancel
            </Button>
            <Button
              loading={createType.isPending}
              disabled={
                !newType || newType.name.trim().length < 2 || newType.issuer.trim().length < 2
              }
              onClick={() => newType && createType.mutate(newType)}
            >
              {newType?.id ? 'Save' : 'Add it'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
