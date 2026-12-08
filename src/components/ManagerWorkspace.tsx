import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Download, FileSpreadsheet, RefreshCw, Search, Trash2, UserPlus, Wrench } from 'lucide-react'
import type { DateFilters, Directory, PageResult, PageSize, ManagerTicketRow, HistoryRow, AuditRow, PrintRow, AssignmentRow, StaffRow, ServiceRow, SettingRow, SystemHealth } from '../lib/managerData'
import { managerData } from '../lib/managerData'
import { exportManagerWorkbook } from '../lib/exportExcel'
import { PHONE_BRANDS } from '../domain/types'
import type { PhoneBrand, TellerMode } from '../domain/types'

type Tab = 'tickets' | 'history' | 'audit' | 'prints' | 'assignments' | 'staff' | 'services' | 'settings'
type Row = ManagerTicketRow | HistoryRow | AuditRow | PrintRow | AssignmentRow | StaffRow | ServiceRow | SettingRow

const tabs: Array<{ key: Tab; label: string }> = [
  { key: 'tickets', label: 'Tickets' }, { key: 'history', label: 'Ticket history' }, { key: 'audit', label: 'Audit logs' }, { key: 'prints', label: 'Print jobs' },
  { key: 'assignments', label: 'Assignments' }, { key: 'staff', label: 'Staff profiles' }, { key: 'services', label: 'Services' }, { key: 'settings', label: 'System settings' },
]
const emptyFilters = (pageSize: PageSize = 5): DateFilters => ({ from: '', to: '', search: '', page: 1, pageSize })
const loadTab = async (nextTab: Tab, nextFilters: DateFilters): Promise<PageResult<Row>> => {
  const data = nextTab === 'tickets' ? await managerData.tickets(nextFilters) : nextTab === 'history' ? await managerData.history(nextFilters) : nextTab === 'audit' ? await managerData.audit(nextFilters) : nextTab === 'prints' ? await managerData.printJobs(nextFilters) : nextTab === 'assignments' ? await managerData.assignments(nextFilters) : nextTab === 'staff' ? await managerData.staff(nextFilters) : nextTab === 'services' ? await managerData.services(nextFilters) : await managerData.settings(nextFilters)
  return data as PageResult<Row>
}
const exportRow = (row: Row): Record<string, unknown> => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? '']))
const rowValue = (row: Row, key: string): string => {
  const value = (row as Record<string, unknown>)[key]
  if (value === null || value === undefined) return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}
const serviceName = (row: ManagerTicketRow) => { const service = Array.isArray(row.service) ? row.service[0] : row.service; return service?.name ?? service?.key ?? '—' }

export function ManagerWorkspace() {
  const [tab, setTab] = useState<Tab>('tickets')
  const [filters, setFilters] = useState<DateFilters>(emptyFilters())
  const [result, setResult] = useState<PageResult<Row>>({ rows: [], total: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [invitePhone, setInvitePhone] = useState('')
  const [inviteStaffNumber, setInviteStaffNumber] = useState('')
  const [inviteRole, setInviteRole] = useState<'RISK-OFFICER' | 'RISK-MANAGER'>('RISK-OFFICER')
  const [directory, setDirectory] = useState<Directory>({ profiles: [], tickets: [] })
  const [health, setHealth] = useState<SystemHealth | null>(null)
  const [healthBusy, setHealthBusy] = useState(false)
  const [healthError, setHealthError] = useState('')
  const [exporting, setExporting] = useState(false)
  const profileName = (id: string | null | undefined) => directory.profiles.find((profile) => profile.id === id)?.full_name ?? (id ? `Staff (${id.slice(0, 8)})` : 'System')
  const ticketName = (id: string | null | undefined) => directory.tickets.find((ticket) => ticket.id === id)?.display_number ?? (id ? `Ticket (${id.slice(0, 8)})` : '—')

  const load = async (nextFilters = filters, nextTab = tab) => {
    setLoading(true); setError('')
    try {
      setResult(await loadTab(nextTab, nextFilters))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load manager data.') } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [tab, filters.page, filters.pageSize])
  useEffect(() => { void managerData.directory().then(setDirectory).catch(() => undefined) }, [])
  useEffect(() => { void checkHealth() }, [])
  const totalPages = filters.pageSize === 'all' ? 1 : Math.max(1, Math.ceil(result.total / filters.pageSize))
  const update = (values: Partial<DateFilters>) => setFilters((current) => ({ ...current, ...values, page: values.page ?? 1 }))
  const invite = async (event: React.FormEvent) => { event.preventDefault(); setNotice(''); try { await managerData.inviteStaff(inviteEmail, inviteName, invitePhone, inviteStaffNumber, inviteRole); setNotice(`Invitation sent to ${inviteEmail}.`); setInviteEmail(''); setInviteName(''); setInvitePhone(''); setInviteStaffNumber(''); setInviteOpen(false); await load() } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invitation failed.') } }
  const checkHealth = async () => { setHealthBusy(true); setHealthError(''); try { setHealth(await managerData.systemHealth()) } catch (cause) { setHealthError(cause instanceof Error ? cause.message : 'Health check failed.') } finally { setHealthBusy(false) } }
  const repairDatabase = async () => { setHealthBusy(true); setHealthError(''); setNotice(''); try { setHealth(await managerData.repairSafeDatabase()); setNotice('Safe database repair completed and was recorded in the audit log.') } catch (cause) { setHealthError(cause instanceof Error ? cause.message : 'Safe repair failed.') } finally { setHealthBusy(false) } }
  const exportFiltered = () => {
    try {
      const label = tabs.find((item) => item.key === tab)?.label ?? tab
      exportManagerWorkbook([{ name: label, rows: result.rows.map(exportRow) }], `onfon-${tab}-filtered-${new Date().toISOString().slice(0, 10)}.xlsx`)
      setNotice(`${label} export downloaded.`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to create the Excel export.') }
  }
  const exportAllTables = async () => {
    setExporting(true); setError(''); setNotice('')
    try {
      const exportFilters: DateFilters = { ...filters, page: 1, pageSize: 'all' }
      const sheets = await Promise.all(tabs.map(async (item) => {
        const data = await loadTab(item.key, exportFilters)
        return { name: item.label, rows: data.rows.map(exportRow) }
      }))
      exportManagerWorkbook(sheets, `onfon-manager-workbook-${new Date().toISOString().slice(0, 10)}.xlsx`)
      setNotice('Complete manager workbook downloaded with one worksheet per table.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to create the complete Excel workbook.') } finally { setExporting(false) }
  }
  const hardDelete = async (entityType: 'ticket' | 'print_job' | 'teller_assignment' | 'system_setting', entityId: string, label: string) => {
    const reason = window.prompt(`Permanent deletion reason for ${label}:`, 'Removed by Risk Manager after verification.')?.trim()
    if (!reason) return
    if (!window.confirm(`FIRST CONFIRMATION\n\nPermanently delete ${label}? This cannot be undone. The action will be audited.`)) return
    if (!window.confirm(`SECOND CONFIRMATION\n\nType of action: PERMANENT DELETE\nRecord: ${label}\n\nContinue only if you are certain.`)) return
    setLoading(true); setError(''); setNotice('')
    try { await managerData.hardDelete(entityType, entityId, reason); setNotice(`${label} was permanently deleted and recorded in Audit logs.`); await load() } catch (cause) { setError(cause instanceof Error ? cause.message : 'Permanent deletion failed.'); setLoading(false) }
  }

  return <section className="manager-workspace panel">
    <div className="workspace-toolbar"><div><p className="eyebrow">MANAGER CONTROL CENTRE</p><h2>Historical records & administration</h2><p>Search every operational table, including previous business days. Internal staff views show the full phone number. Excel exports include the active filters.</p></div><div className="workspace-toolbar-actions"><button className="button secondary" onClick={exportFiltered} disabled={loading || exporting}><Download size={16} /> Export filtered</button><button className="button secondary" onClick={() => void exportAllTables()} disabled={loading || exporting}><FileSpreadsheet size={16} /> {exporting ? 'Building workbook…' : 'Export all tables'}</button><button className="button primary" onClick={() => setInviteOpen(!inviteOpen)}><UserPlus size={17} /> Invite staff</button></div></div>
    {inviteOpen && <form className="invite-form" onSubmit={invite}><label>Staff email<input type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="name@onfonmobile.com" /></label><label>Full name<input required value={inviteName} onChange={(event) => setInviteName(event.target.value)} placeholder="Full name" /></label><label>Staff phone number<input type="tel" value={invitePhone} onChange={(event) => setInvitePhone(event.target.value)} placeholder="e.g. 0712345678" /></label><label>Staff number<input value={inviteStaffNumber} onChange={(event) => setInviteStaffNumber(event.target.value)} placeholder="Employee/staff ID (optional)" /></label><label>Role<select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as typeof inviteRole)}><option value="RISK-OFFICER">Risk Officer</option><option value="RISK-MANAGER">Risk Manager</option></select></label><button className="button primary" type="submit">Send invitation</button></form>}
    <SystemHealthPanel health={health} busy={healthBusy} error={healthError} onCheck={() => void checkHealth()} onRepair={() => void repairDatabase()} />
    <div className="manager-tabs">{tabs.map((item) => <button className={tab === item.key ? 'active' : ''} key={item.key} onClick={() => { setTab(item.key); setFilters(emptyFilters(filters.pageSize)); setNotice('') }}>{item.label}</button>)}</div>
    <div className="manager-filters"><label>Search<div className="search-input"><Search size={15} /><input value={filters.search} onChange={(event) => update({ search: event.target.value })} placeholder="Ticket, phone, action, name…" onKeyDown={(event) => { if (event.key === 'Enter') void load() }} /></div></label><label>From<input type="date" value={filters.from} onChange={(event) => update({ from: event.target.value })} /></label><label>To<input type="date" value={filters.to} onChange={(event) => update({ to: event.target.value })} /></label><label>Rows<select value={String(filters.pageSize)} onChange={(event) => update({ pageSize: event.target.value === 'all' ? 'all' : Number(event.target.value) as 5 | 100 })}><option value="5">5</option><option value="100">100</option><option value="all">All</option></select></label><button className="button secondary filter-button" onClick={() => void load()}>Apply filters</button></div>
    {notice && <div className="form-success">{notice}</div>}{error && <div className="form-error">{error}</div>}
    {loading ? <div className="loading-panel">Loading records…</div> : <ManagerTable tab={tab} rows={result.rows} profileName={profileName} ticketName={ticketName} onDelete={hardDelete} onStaffSaved={async () => { await load(); setDirectory(await managerData.directory()) }} onTicketSaved={() => load()} />}
    <div className="pagination"><span>{result.total} records</span><button className="button quiet" disabled={filters.page <= 1 || loading} onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}><ArrowLeft size={15} /> Previous</button><strong>Page {filters.page} of {totalPages}</strong><button className="button quiet" disabled={filters.page >= totalPages || loading} onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}>Next <ArrowRight size={15} /></button></div>
  </section>
}

function SystemHealthPanel({ health, busy, error, onCheck, onRepair }: { health: SystemHealth | null; busy: boolean; error: string; onCheck: () => void; onRepair: () => void }) {
  const confirmRepair = () => { if (window.confirm('DEVOPS-ONLY DANGER ZONE\n\nThis changes the database search path used by the ticket-creation function and writes an audit entry. It can affect new customer ticket registration if misused, but it does not delete tickets, change staff roles, or alter queue history. Continue only with DevOps approval.')) onRepair() }
  return <section className="system-health-card"><div className="system-health-head"><div><p className="eyebrow">SHORT TROUBLESHOOTING</p><h3>Supabase system health</h3><p>Check the database, ticket RPC, hashing setup, and live counter updates in one click.</p></div><div className="system-health-actions"><button className="button secondary" onClick={onCheck} disabled={busy}><RefreshCw size={15} /> {busy ? 'Checking…' : 'Check system'}</button><button className="button danger-zone-button" onClick={confirmRepair} disabled={busy}><Wrench size={15} /> DEVOPS ONLY: repair</button></div></div><div className="danger-zone-warning"><strong>Danger zone — DevOps only</strong><span>The repair action changes only the ticket-creation function configuration. It may affect new registrations if applied incorrectly. It does not delete tickets, reset counters, change roles, or remove audit history. Run the read-only check first.</span></div>{error && <div className="form-error">{error}</div>}{health && <div className="health-check-list">{health.checks.map((check) => <div className={`health-check ${check.ok ? 'ok' : 'bad'}`} key={check.key}><span>{check.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}</span><div><strong>{check.label}</strong><small>{check.detail}</small></div></div>)}</div>}<p className="system-health-note">Shortest troubleshooting path: 1) Check system. 2) Read the red check. 3) Only DevOps confirms and uses repair. 4) If still red, apply the named migration in Supabase SQL editor and recheck.</p></section>
}

function ManagerTable({ tab, rows, profileName, ticketName, onDelete, onStaffSaved, onTicketSaved }: { tab: Tab; rows: Row[]; profileName: (id: string | null | undefined) => string; ticketName: (id: string | null | undefined) => string; onDelete: (entityType: 'ticket' | 'print_job' | 'teller_assignment' | 'system_setting', entityId: string, label: string) => Promise<void>; onStaffSaved: () => Promise<void>; onTicketSaved: () => Promise<void> }) {
  if (!rows.length) return <div className="empty-table">No records match the current filters.</div>
  if (tab === 'tickets') return <ManagerTicketTable rows={rows as ManagerTicketRow[]} profileName={profileName} onDelete={onDelete} onSaved={onTicketSaved} />
  if (tab === 'history') return <TableShell headers={['Ticket', 'From', 'To', 'Event', 'Actor', 'Created']} rows={rows.map((row) => { const item = row as HistoryRow; return [item.ticket?.display_number ?? ticketName(item.ticket_id), item.from_status ?? '—', item.to_status, item.event_type, profileName(item.actor_id), new Date(item.created_at).toLocaleString('en-GB')] })} />
  if (tab === 'audit') return <TableShell headers={['Action', 'Entity', 'Reference', 'Actor', 'Reason', 'Created']} rows={rows.map((row) => { const item = row as AuditRow; const reference = item.entity_type === 'ticket' ? ticketName(item.entity_id) : item.entity_id ? `Record (${item.entity_id.slice(0, 8)})` : '—'; return [item.action, item.entity_type ?? '—', reference, profileName(item.actor_id), item.reason ?? '—', new Date(item.created_at).toLocaleString('en-GB')] })} />
  if (tab === 'prints') return <TableShell headers={['Job', 'Ticket', 'Status', 'Attempts', 'Error', 'Requested by', 'Created', 'Manager action']} rows={rows.map((row) => { const item = row as PrintRow; return [item.id.slice(0, 8), ticketName(item.ticket_id), item.status, String(item.attempt_count), item.error_message ?? '—', profileName(item.requested_by), new Date(item.created_at).toLocaleString('en-GB'), <DeleteButton key={`delete-${item.id}`} label={`print job ${item.id.slice(0, 8)}`} onClick={() => void onDelete('print_job', item.id, `print job ${item.id.slice(0, 8)}`)} />] })} />
  if (tab === 'assignments') return <TableShell headers={['Assignment', 'Ticket', 'Teller / counter', 'Assigned', 'Released', 'Reason', 'Manager action']} rows={rows.map((row) => { const item = row as AssignmentRow; return [String(item.id), ticketName(item.ticket_id), `${profileName(item.teller_id)}${item.counter_name ? ` / Counter ${item.counter_name}` : ''}`, new Date(item.assigned_at).toLocaleString('en-GB'), item.released_at ? new Date(item.released_at).toLocaleString('en-GB') : 'Active', item.assignment_reason ?? '—', <DeleteButton key={`delete-${item.id}`} label={`assignment ${item.id}`} onClick={() => void onDelete('teller_assignment', String(item.id), `assignment ${item.id}`)} />] })} />
  if (tab === 'services') return <TableShell headers={['Service', 'Key', 'Prefix', 'Active', 'Order']} rows={rows.map((row) => { const item = row as ServiceRow; return [item.name, item.key, item.prefix, item.is_active ? 'Yes' : 'No', String(item.display_order)] })} />
  if (tab === 'settings') return <TableShell headers={['Key', 'Value', 'Updated by', 'Updated', 'Manager action']} rows={rows.map((row) => { const item = row as SettingRow; return [item.key, JSON.stringify(item.value), profileName(item.updated_by), new Date(item.updated_at).toLocaleString('en-GB'), <DeleteButton key={`delete-${item.key}`} label={`setting ${item.key}`} onClick={() => void onDelete('system_setting', item.key, `setting ${item.key}`)} />] })} />
  return <StaffTable rows={rows as StaffRow[]} onSaved={onStaffSaved} />
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) { return <button className="button quiet danger-action" title={`Permanently delete ${label}`} onClick={onClick}><Trash2 size={14} /> Delete</button> }

function ManagerTicketTable({ rows, profileName, onDelete, onSaved }: { rows: ManagerTicketRow[]; profileName: (id: string | null | undefined) => string; onDelete: (entityType: 'ticket', entityId: string, label: string) => Promise<void>; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ deviceImei: string; phoneBrand: PhoneBrand | ''; tellerComments: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const edit = (ticket: ManagerTicketRow) => { setEditing(ticket.id); setDraft({ deviceImei: ticket.device_imei ?? '', phoneBrand: (ticket.phone_brand as PhoneBrand | null) ?? '', tellerComments: ticket.teller_comments ?? '' }) }
  const save = async (ticket: ManagerTicketRow) => { if (!draft) return; setSaving(true); try { await managerData.updateTicketServiceDetails(ticket.id, draft); setEditing(null); setDraft(null); await onSaved() } finally { setSaving(false) } }
  return <div className="data-table-wrap"><table className="data-table manager-ticket-table"><thead><tr>{['Ticket', 'Phone', 'Service', 'Business date', 'Registered', 'Status', 'Assigned teller / counter', 'IMEI', 'Brand', 'Comments', 'Started', 'Completed', 'Print', 'Manager action'].map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((ticket) => { const isEditing = editing === ticket.id && draft; return <tr key={ticket.id}><td>{ticket.display_number}</td><td>{ticket.phone_canonical}</td><td>{serviceName(ticket)}</td><td>{ticket.business_date}</td><td>{new Date(ticket.registered_at).toLocaleString('en-GB')}</td><td>{ticket.status}</td><td>{`${profileName(ticket.teller_id)}${ticket.counter_name ? ` / Counter ${ticket.counter_name}` : ''}`}</td><td>{isEditing ? <input value={draft.deviceImei} onChange={(event) => setDraft({ ...draft, deviceImei: event.target.value })} maxLength={32} /> : ticket.device_imei ?? '—'}</td><td>{isEditing ? <select value={draft.phoneBrand} onChange={(event) => setDraft({ ...draft, phoneBrand: event.target.value as PhoneBrand | '' })}><option value="">—</option>{PHONE_BRANDS.map((brand) => <option key={brand}>{brand}</option>)}</select> : ticket.phone_brand ?? '—'}</td><td>{isEditing ? <textarea value={draft.tellerComments} onChange={(event) => setDraft({ ...draft, tellerComments: event.target.value })} maxLength={2000} /> : ticket.teller_comments ?? '—'}</td><td>{ticket.service_started_at ? new Date(ticket.service_started_at).toLocaleString('en-GB') : '—'}</td><td>{ticket.service_completed_at ? new Date(ticket.service_completed_at).toLocaleString('en-GB') : '—'}</td><td>{ticket.print_status}</td><td><div className="manager-ticket-actions">{isEditing ? <><button className="button quiet" onClick={() => void save(ticket)} disabled={saving}><Check size={14} /> Save</button><button className="button quiet" onClick={() => { setEditing(null); setDraft(null) }} disabled={saving}>Cancel</button></> : <button className="button quiet" onClick={() => edit(ticket)}>Edit details</button>}<DeleteButton label={`ticket ${ticket.display_number}`} onClick={() => void onDelete('ticket', ticket.id, `ticket ${ticket.display_number}`)} /></div></td></tr> })}</tbody></table></div>
}

function TableShell({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) { return <div className="data-table-wrap"><table className="data-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={`${index}-${String(row[0])}`}>{row.map((cell, cellIndex) => <td key={`${index}-${cellIndex}`}>{cell}</td>)}</tr>)}</tbody></table></div> }

function StaffTable({ rows, onSaved }: { rows: StaffRow[]; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<StaffRow | null>(null)
  const edit = (row: StaffRow) => { setEditing(row.id); setDraft(row) }
  const save = async () => { if (!draft) return; setSaving(true); try { const oldRole = Array.isArray(rows.find((item) => item.id === draft.id)?.role) ? (rows.find((item) => item.id === draft.id)?.role as Array<{ name: string }>)[0]?.name : (rows.find((item) => item.id === draft.id)?.role as { name: string } | null)?.name; const role = Array.isArray(draft.role) ? draft.role[0]?.name : draft.role?.name; const nextRole = role === 'RISK-MANAGER' ? 'RISK-MANAGER' : 'RISK-OFFICER'; const oldActive = rows.find((item) => item.id === draft.id)?.is_active ?? true; if (oldRole !== nextRole) await managerData.manageStaffAccount(draft.id, nextRole === 'RISK-MANAGER' ? 'promote' : 'demote', `Manager updated ${draft.full_name}'s role.`); if (oldActive !== draft.is_active) await managerData.manageStaffAccount(draft.id, draft.is_active ? 'reactivate' : 'suspend', `Manager updated ${draft.full_name}'s access.`); await managerData.updateStaff(draft.id, { full_name: draft.full_name, counter_name: draft.counter_name, service_mode: draft.service_mode as TellerMode, is_active: draft.is_active, role: nextRole }); setEditing(null); setDraft(null); await onSaved() } finally { setSaving(false) } }
  const quickUpdate = async (row: StaffRow, values: { is_active: boolean; role: 'RISK-MANAGER' | 'RISK-OFFICER' }) => { setSaving(true); try { const role = Array.isArray(row.role) ? row.role[0]?.name : row.role?.name; if (role !== values.role) await managerData.manageStaffAccount(row.id, values.role === 'RISK-MANAGER' ? 'promote' : 'demote', `Manager changed ${row.full_name}'s role.`); if (row.is_active !== values.is_active) await managerData.manageStaffAccount(row.id, values.is_active ? 'reactivate' : 'suspend', `Manager changed ${row.full_name}'s access.`); await onSaved() } finally { setSaving(false) } }
  const archive = async (row: StaffRow) => { const reason = window.prompt(`Reason for removing ${row.full_name}'s access:`, 'Staff access removed by Risk Manager')?.trim(); if (!reason) return; setSaving(true); try { await managerData.manageStaffAccount(row.id, 'archive', reason); await onSaved() } finally { setSaving(false) } }
  return <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Name</th><th>Account ID</th><th>Staff number</th><th>Phone</th><th>Role</th><th>Counter</th><th>Mode</th><th>Status</th><th>Created</th><th>Updated</th><th>Manager actions</th></tr></thead><tbody>{rows.map((row) => { const current = editing === row.id && draft ? draft : row; const role = Array.isArray(current.role) ? current.role[0]?.name : current.role?.name; return <tr key={row.id}><td>{editing === row.id ? <input value={current.full_name} onChange={(event) => setDraft({ ...current, full_name: event.target.value })} /> : current.full_name}</td><td title={current.id}>{current.id.slice(0, 8)}</td><td>{current.staff_number ?? '—'}</td><td>{current.phone_number ?? '—'}</td><td>{editing === row.id ? <select value={role ?? 'RISK-OFFICER'} onChange={(event) => setDraft({ ...current, role: { name: event.target.value } })}><option>RISK-OFFICER</option><option>RISK-MANAGER</option></select> : role}</td><td>{editing === row.id ? <input value={current.counter_name ?? ''} onChange={(event) => setDraft({ ...current, counter_name: event.target.value })} /> : current.counter_name ?? '—'}</td><td>{editing === row.id ? <select value={current.service_mode} onChange={(event) => setDraft({ ...current, service_mode: event.target.value })}><option>ALL SERVICES</option><option>repair</option><option>customer-care</option><option>miniloan</option></select> : current.service_mode}</td><td>{editing === row.id ? <input type="checkbox" checked={current.is_active} onChange={(event) => setDraft({ ...current, is_active: event.target.checked })} /> : current.is_active ? 'Active' : 'Suspended'}</td><td>{new Date(current.created_at).toLocaleString('en-GB')}</td><td>{new Date(current.updated_at).toLocaleString('en-GB')}</td><td><div className="staff-actions">{editing === row.id ? <button className="button quiet" onClick={() => void save()} disabled={saving}><Check size={14} /> Save</button> : <button className="button quiet" onClick={() => edit(row)}>Edit details</button>}{role === 'RISK-MANAGER' ? <button className="button quiet" onClick={() => void quickUpdate(row, { is_active: row.is_active, role: 'RISK-OFFICER' })} disabled={saving}>Make officer</button> : <button className="button quiet" onClick={() => void quickUpdate(row, { is_active: row.is_active, role: 'RISK-MANAGER' })} disabled={saving}>Promote manager</button>}<button className="button quiet" onClick={() => void quickUpdate(row, { is_active: !row.is_active, role: role === 'RISK-MANAGER' ? 'RISK-MANAGER' : 'RISK-OFFICER' })} disabled={saving}>{row.is_active ? 'Suspend access' : 'Reactivate'}</button>{row.is_active && <button className="button quiet danger-action" onClick={() => void archive(row)} disabled={saving}>Remove access</button>}</div></td></tr> })}</tbody></table></div>
}
