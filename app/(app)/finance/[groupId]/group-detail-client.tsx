"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import {
  ArrowLeft,
  Loader2,
  Plus,
  Trash2,
  UserPlus,
  Pencil,
  FileSpreadsheet,
  Wallet,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { downloadBlob } from "@/lib/download";
import {
  formatMoney,
  PAYMENT_METHOD_LABELS,
  type FinanceStanding,
} from "@/lib/finance";
import {
  addGroupMembers,
  createCollection,
  deleteFinanceGroup,
  deletePayment,
  recordPayment,
  removeGroupMember,
  searchGroupCandidates,
  setCollectionStatus,
  updateFinanceGroup,
} from "../actions";
import { financeErrorMessage } from "../messages";
import type {
  CollectionDetail,
  CollectionMemberStatus,
  GroupDetailData,
} from "../queries";

const STANDING_BADGE: Record<
  FinanceStanding,
  { label: string; variant: "published" | "draft" | "secondary" | "destructive" }
> = {
  PAID: { label: "Paid", variant: "published" },
  PARTIAL: { label: "Partial", variant: "draft" },
  UNPAID: { label: "Not paid", variant: "secondary" },
  OVERDUE: { label: "Overdue", variant: "destructive" },
};

const METHOD_ITEMS = Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({
  value,
  label,
}));

function todayInput(): string {
  return new Date().toISOString().slice(0, 10);
}

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-lg border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-xl font-semibold ${
          tone === "bad" ? "text-destructive" : tone === "good" ? "text-green-600" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export function GroupDetailClient({
  group,
  canManage,
}: {
  group: GroupDetailData;
  canManage: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(group.collections[0]?.id ?? "");
  const selected: CollectionDetail | undefined =
    group.collections.find((c) => c.id === selectedId) ?? group.collections[0];

  // dialogs
  const [newCollectionOpen, setNewCollectionOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<CollectionMemberStatus | null>(null);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [editGroupOpen, setEditGroupOpen] = useState(false);

  const canEditGroup = canManage && group.isCreator;

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      toast.success(success);
      router.refresh();
      return true;
    } catch (error) {
      toast.error(financeErrorMessage(error));
      return false;
    }
  }

  // Group-level totals across every collection.
  const totals = useMemo(() => {
    let expected = 0;
    let collected = 0;
    for (const c of group.collections) {
      expected += c.expected;
      collected += c.collected;
    }
    return { expected, collected, outstanding: Math.max(0, expected - collected) };
  }, [group.collections]);

  // ---- Excel export of the selected collection -----------------------
  const [exporting, setExporting] = useState(false);
  async function exportExcel() {
    if (!selected) return;
    setExporting(true);
    try {
      const { Workbook } = await import("exceljs");
      const workbook = new Workbook();
      const sheet = workbook.addWorksheet("Payments");
      sheet.addRow([`${group.name} — ${selected.title}`]).font = { bold: true, size: 13 };
      sheet.addRow([
        `Class ${group.className} · ${formatMoney(selected.amount)} each` +
          (selected.dueDate ? ` · due ${selected.dueDate}` : ""),
      ]);
      sheet.addRow([]);
      const header = sheet.addRow([
        "Student ID",
        "Name",
        "Owed",
        "Paid",
        "Remaining",
        "Status",
        "Last payment",
      ]);
      header.font = { bold: true };
      for (const m of selected.members) {
        sheet.addRow([
          m.studentNo,
          m.fullName,
          selected.amount,
          m.paid,
          m.remaining,
          STANDING_BADGE[m.standing].label,
          m.lastPaidAt ? m.lastPaidAt.slice(0, 10) : "",
        ]);
      }
      sheet.addRow([]);
      const total = sheet.addRow([
        "",
        "Total",
        selected.expected,
        selected.collected,
        Math.max(0, selected.expected - selected.collected),
      ]);
      total.font = { bold: true };
      [14, 30, 12, 12, 12, 12, 14].forEach((w, i) => (sheet.getColumn(i + 1).width = w));
      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `${group.name}-${selected.title}.xlsx`.replace(/[\\/:*?"<>|]/g, "-")
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/finance"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All groups
      </Link>

      <PageHeader
        title={group.name}
        description={`${group.className} · Leader: ${group.leaderName}`}
        action={
          canEditGroup ? (
            <Button variant="outline" onClick={() => setEditGroupOpen(true)}>
              <Pencil className="size-4" />
              Edit group
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Members" value={String(group.members.length)} />
        <StatTile label="Expected" value={formatMoney(totals.expected)} />
        <StatTile label="Collected" value={formatMoney(totals.collected)} tone="good" />
        <StatTile
          label="Still owed"
          value={formatMoney(totals.outstanding)}
          tone={totals.outstanding > 0 ? "bad" : undefined}
        />
      </div>

      {/* ---------------- Collections ---------------- */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Collections</CardTitle>
              <CardDescription>
                Each collection is one round of money every member owes.
              </CardDescription>
            </div>
            <Button onClick={() => setNewCollectionOpen(true)}>
              <Plus className="size-4" />
              New collection
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {group.collections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No collections yet. Create one (for example &ldquo;December
              subscription — $5 each&rdquo;) to start collecting.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {group.collections.map((c) => (
                  <Button
                    key={c.id}
                    size="sm"
                    variant={c.id === selected?.id ? "default" : "outline"}
                    onClick={() => setSelectedId(c.id)}
                  >
                    {c.title}
                    {c.status === "CLOSED" && " (closed)"}
                  </Button>
                ))}
              </div>

              {selected && (
                <CollectionPanel
                  collection={selected}
                  exporting={exporting}
                  onExport={exportExcel}
                  onPay={setPayTarget}
                  onToggleStatus={() =>
                    run(
                      () =>
                        setCollectionStatus(
                          selected.id,
                          selected.status === "OPEN" ? "CLOSED" : "OPEN"
                        ),
                      selected.status === "OPEN"
                        ? "Collection closed."
                        : "Collection reopened."
                    )
                  }
                  onDeletePayment={(id) => {
                    if (window.confirm("Delete this payment record?")) {
                      run(() => deletePayment(id), "Payment deleted.");
                    }
                  }}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* ---------------- Members ---------------- */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Members ({group.members.length})</CardTitle>
              <CardDescription>
                Students of {group.className} who contribute to this group.
              </CardDescription>
            </div>
            <Button variant="outline" onClick={() => setAddMembersOpen(true)}>
              <UserPlus className="size-4" />
              Add students
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="w-20 text-right">Remove</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {group.members.map((m) => (
                <TableRow key={m.studentId}>
                  <TableCell>{m.studentNo}</TableCell>
                  <TableCell>
                    {m.fullName}{" "}
                    {m.isLeader && <Badge variant="secondary">Leader</Badge>}
                  </TableCell>
                  <TableCell className="text-right">
                    {!m.isLeader && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${m.fullName}`}
                        onClick={() => {
                          if (window.confirm(`Remove ${m.fullName} from the group?`)) {
                            run(
                              () => removeGroupMember(group.id, m.studentId),
                              "Member removed."
                            );
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <NewCollectionDialog
        open={newCollectionOpen}
        onOpenChange={setNewCollectionOpen}
        onCreate={async (values) => {
          try {
            const res = await createCollection({ groupId: group.id, ...values });
            toast.success("Collection created.");
            setSelectedId(res.id);
            setNewCollectionOpen(false);
            router.refresh();
          } catch (error) {
            toast.error(financeErrorMessage(error));
          }
        }}
      />

      <PaymentDialog
        key={payTarget?.studentId ?? "none"}
        target={payTarget}
        collection={selected}
        onClose={() => setPayTarget(null)}
        onSubmit={async (values) => {
          if (!selected || !payTarget) return;
          const ok = await run(
            () =>
              recordPayment({
                collectionId: selected.id,
                studentId: payTarget.studentId,
                ...values,
              }),
            "Payment recorded."
          );
          if (ok) setPayTarget(null);
        }}
      />

      <AddMembersDialog
        open={addMembersOpen}
        onOpenChange={setAddMembersOpen}
        groupId={group.id}
        onAdd={async (ids) => {
          const ok = await run(() => addGroupMembers(group.id, ids), "Students added.");
          if (ok) setAddMembersOpen(false);
        }}
      />

      {canEditGroup && (
        <EditGroupDialog
          open={editGroupOpen}
          onOpenChange={setEditGroupOpen}
          group={group}
          onSave={async (values) => {
            const ok = await run(
              () => updateFinanceGroup({ id: group.id, ...values }),
              "Group updated."
            );
            if (ok) setEditGroupOpen(false);
          }}
          onDelete={async () => {
            if (!window.confirm("Delete this group? This can't be undone.")) return;
            try {
              await deleteFinanceGroup(group.id);
              toast.success("Group deleted.");
              router.push("/finance");
              router.refresh();
            } catch (error) {
              toast.error(financeErrorMessage(error));
            }
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------

function CollectionPanel({
  collection: c,
  exporting,
  onExport,
  onPay,
  onToggleStatus,
  onDeletePayment,
}: {
  collection: CollectionDetail;
  exporting: boolean;
  onExport: () => void;
  onPay: (m: CollectionMemberStatus) => void;
  onToggleStatus: () => void;
  onDeletePayment: (id: string) => void;
}) {
  const pct = c.expected > 0 ? Math.min(100, Math.round((c.collected / c.expected) * 100)) : 0;
  const open = c.status === "OPEN";
  const [filter, setFilter] = useState<"all" | "owing">("all");
  useEffect(() => setFilter("all"), [c.id]);
  const rows =
    filter === "owing" ? c.members.filter((m) => m.standing !== "PAID") : c.members;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">
            {c.title}{" "}
            <Badge variant={open ? "published" : "secondary"}>
              {open ? "Open" : "Closed"}
            </Badge>
          </h3>
          <p className="text-sm text-muted-foreground">
            {formatMoney(c.amount)} per member
            {c.dueDate && ` · due ${c.dueDate}`}
            {c.purpose && ` · ${c.purpose}`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onExport} disabled={exporting}>
            {exporting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="size-4" />
            )}
            Export Excel
          </Button>
          <Button variant="outline" size="sm" onClick={onToggleStatus}>
            {open ? "Close collection" : "Reopen"}
          </Button>
        </div>
      </div>

      <div>
        <div className="h-2.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {formatMoney(c.collected)} of {formatMoney(c.expected)} collected ({pct}%)
          </span>
          <span className="flex flex-wrap gap-2">
            <Badge variant="published">{c.paidCount} paid</Badge>
            {c.partialCount > 0 && <Badge variant="draft">{c.partialCount} partial</Badge>}
            <Badge variant="secondary">{c.unpaidCount} not paid</Badge>
            {c.overdueCount > 0 && (
              <Badge variant="destructive">{c.overdueCount} overdue</Badge>
            )}
          </span>
        </div>
      </div>

      <div className="flex gap-2">
        <Button
          size="sm"
          variant={filter === "all" ? "default" : "outline"}
          onClick={() => setFilter("all")}
        >
          Everyone ({c.members.length})
        </Button>
        <Button
          size="sm"
          variant={filter === "owing" ? "default" : "outline"}
          onClick={() => setFilter("owing")}
        >
          Still owing ({c.members.length - c.paidCount})
        </Button>
      </div>

      <div className="rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Remaining</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-32 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((m) => (
              <TableRow key={m.studentId}>
                <TableCell>
                  <span className="font-medium">{m.fullName}</span>
                  <p className="text-xs text-muted-foreground">{m.studentNo}</p>
                </TableCell>
                <TableCell className="text-right">{formatMoney(m.paid)}</TableCell>
                <TableCell className="text-right">{formatMoney(m.remaining)}</TableCell>
                <TableCell>
                  <Badge variant={STANDING_BADGE[m.standing].variant}>
                    {STANDING_BADGE[m.standing].label}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {m.standing === "PAID" ? (
                    <CheckCircle2 className="ml-auto size-4 text-green-600" />
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!open}
                      onClick={() => onPay(m)}
                    >
                      <Wallet className="size-4" />
                      Receive
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  Everyone has paid. 🎉
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {c.payments.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-medium">Payment history</h4>
          <div className="rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-16 text-right"> </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {c.payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-muted-foreground">
                      {p.paidAt.slice(0, 10)}
                    </TableCell>
                    <TableCell>
                      {p.studentName}
                      {(p.reference || p.note) && (
                        <p className="text-xs text-muted-foreground">
                          {[p.reference && `Ref ${p.reference}`, p.note]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ??
                        p.method}
                    </TableCell>
                    <TableCell className="text-right">{formatMoney(p.amount)}</TableCell>
                    <TableCell className="text-right">
                      {open && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Delete payment"
                          onClick={() => onDeletePayment(p.id)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------

function NewCollectionDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreate: (v: {
    title: string;
    purpose?: string;
    amount: number;
    dueDate?: string;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);
  const amt = Number(amount);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New collection</DialogTitle>
          <DialogDescription>
            Every member of the group will owe this amount.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="col-title">Title</Label>
            <Input
              id="col-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. December subscription"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="col-purpose">What is it for? (optional)</Label>
            <Textarea
              id="col-purpose"
              rows={2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="e.g. Buying a shared Claude AI plan"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="col-amount">Amount per student ($)</Label>
              <Input
                id="col-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="col-due">Due date (optional)</Label>
              <Input
                id="col-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>
          <Button
            disabled={saving || !title.trim() || !(amt > 0)}
            onClick={async () => {
              setSaving(true);
              await onCreate({
                title,
                purpose: purpose || undefined,
                amount: amt,
                dueDate: dueDate || undefined,
              });
              setSaving(false);
              setTitle("");
              setPurpose("");
              setAmount("");
              setDueDate("");
            }}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            Create collection
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({
  target,
  collection,
  onClose,
  onSubmit,
}: {
  target: CollectionMemberStatus | null;
  collection: CollectionDetail | undefined;
  onClose: () => void;
  onSubmit: (v: {
    amount: number;
    method: "CASH" | "EVC_PLUS" | "ZAAD" | "EDAHAB" | "BANK" | "OTHER";
    reference?: string;
    note?: string;
    paidAt?: string;
  }) => Promise<void>;
}) {
  const [amount, setAmount] = useState(target ? String(target.remaining) : "");
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [paidAt, setPaidAt] = useState(todayInput());
  const [saving, setSaving] = useState(false);
  const amt = Number(amount);
  const over = !!target && amt > target.remaining + 0.0001;
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Receive payment</DialogTitle>
          <DialogDescription>
            {target?.fullName} ({target?.studentNo}) · {collection?.title} · still owes{" "}
            {target ? formatMoney(target.remaining) : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="pay-amount">Amount ($)</Label>
              <Input
                id="pay-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              {over && (
                <p className="text-xs text-destructive">
                  More than the student still owes.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="pay-date">Date received</Label>
              <Input
                id="pay-date"
                type="date"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Method</Label>
            <SearchableSelect
              value={method}
              onValueChange={setMethod}
              items={METHOD_ITEMS}
              placeholder="Payment method"
              searchPlaceholder="Search…"
              className="w-full"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pay-ref">Reference / phone (optional)</Label>
            <Input
              id="pay-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. EVC transaction ID"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pay-note">Note (optional)</Label>
            <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button
            disabled={saving || !(amt > 0) || over}
            onClick={async () => {
              setSaving(true);
              await onSubmit({
                amount: amt,
                method: method as "CASH",
                reference: reference || undefined,
                note: note || undefined,
                paidAt: paidAt || undefined,
              });
              setSaving(false);
            }}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            Record payment
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AddMembersDialog({
  open,
  onOpenChange,
  groupId,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  groupId: string;
  onAdd: (ids: string[]) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<
    { id: string; studentNo: string; fullName: string }[]
  >([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      searchGroupCandidates(groupId, query)
        .then((r) => !cancelled && setResults(r))
        .catch((e) => !cancelled && toast.error(financeErrorMessage(e)))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, query, groupId]);

  function toggle(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setPicked(new Set());
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add students</DialogTitle>
          <DialogDescription>
            Search the class by ID or name and tick the students to add.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by student ID or name…"
          />
          <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border p-2">
            {loading ? (
              <p className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Searching…
              </p>
            ) : results.length === 0 ? (
              <p className="p-2 text-sm text-muted-foreground">
                No more students to add.
              </p>
            ) : (
              results.map((s) => (
                <label key={s.id} className="flex items-center gap-2 p-1 text-sm">
                  <Checkbox
                    checked={picked.has(s.id)}
                    onCheckedChange={(v) => toggle(s.id, v === true)}
                  />
                  <span>
                    {s.fullName}{" "}
                    <span className="text-muted-foreground">· {s.studentNo}</span>
                  </span>
                </label>
              ))
            )}
          </div>
          <Button
            disabled={saving || picked.size === 0}
            onClick={async () => {
              setSaving(true);
              await onAdd([...picked]);
              setSaving(false);
              setPicked(new Set());
            }}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            Add {picked.size > 0 ? `${picked.size} ` : ""}student
            {picked.size === 1 ? "" : "s"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditGroupDialog({
  open,
  onOpenChange,
  group,
  onSave,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  group: GroupDetailData;
  onSave: (v: { name: string; leaderStudentId: string }) => Promise<void>;
  onDelete: () => void;
}) {
  const [name, setName] = useState(group.name);
  const [leaderId, setLeaderId] = useState(group.leaderStudentId);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit group</DialogTitle>
          <DialogDescription>
            Rename the group or hand leadership to another student of the class.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="eg-name">Group name</Label>
            <Input id="eg-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label>Group leader</Label>
            <SearchableSelect
              value={leaderId}
              onValueChange={setLeaderId}
              items={group.classStudents.map((s) => ({
                value: s.id,
                label: `${s.studentNo} — ${s.fullName}`,
                keywords: [s.studentNo, s.fullName],
              }))}
              placeholder="Select the leader"
              searchPlaceholder="Search students…"
              className="w-full"
            />
          </div>
          <div className="flex justify-between gap-2">
            <Button variant="ghost" className="text-destructive" onClick={onDelete}>
              <Trash2 className="size-4" />
              Delete group
            </Button>
            <Button
              disabled={saving || !name.trim() || !leaderId}
              onClick={async () => {
                setSaving(true);
                await onSave({ name, leaderStudentId: leaderId });
                setSaving(false);
              }}
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              Save changes
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
