import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeftRight, CalendarDays, CheckCircle2, ClipboardList, FileText,
  LogOut, RefreshCw, ShieldCheck, Users, XCircle, Menu, X, Search, Download,
  ChevronLeft, ChevronRight, Plus, Pencil, Trash2, Sun, Sunset, Moon, CalendarClock,
  Building2, Ambulance, Stethoscope, Clock3, UserCog, UserPlus, KeyRound, Save, Phone, MessageCircle, UserRound,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import PushSetup, { disablePush } from './PushSetup'
import { MEMO_PREFIXES } from './data/memoPrefixes'

type SessionState = 'checking' | 'signed-in' | 'signed-out' | 'not-configured'
type UserProfile = { full_name: string | null; username?: string | null; role: string; org_role?: string | null; staff_directory_id: number | null }
type StaffOption = {
  staff_directory_id: number
  full_name: string
  position: string | null
  unit_name: string | null
  nursing_group: string | null
  org_role: string | null
  has_account: boolean
}
type ManagedUser = {
  staff_directory_id: number
  full_name: string
  position: string | null
  org_role: string | null
  unit_name: string | null
  nursing_group: string | null
  has_account: boolean
  user_id: string | null
  username: string | null
  display_name: string | null
  role: string | null
}
type Approval = {
  step_code: string
  approver_name: string
  approver_org_role: string | null
  decision: string
  comment: string | null
  acted_at?: string | null
  approver_staff_directory_id?: number | null
}
type ShiftRequest = {
  id: string
  requester_name: string
  requester_unit_name: string
  requester_staff_directory_id?: number
  group_name?: string | null
  created_at?: string
  updated_at?: string
  recipient_name: string
  request_type: string
  shift_date: string
  shift_period: string
  status: string
  requester_note: string | null
  recipient_decision?: string | null
  recipient_comment?: string | null
  recipient_staff_directory_id?: number | null
  recipient_acted_at?: string | null
  replacement_required: boolean
  replacement_date: string | null
  replacement_period: string | null
  approvals?: Approval[]
  document?: { document_number: string; document_date: string } | null
  approval?: Approval
}

type MonthlyMemoSnapshot = {
  reportMonth: string
  profileName: string
  reportStaff: StaffOption | null
  reportOfficeLine: string
  reportBodyOfficeLine: string
  reportOrderText: string
  requests: ShiftRequest[]
  staff: StaffOption[]
}
type ShiftScheduleEntry = {
  id: string
  staff_directory_id: number
  shift_date: string
  shift_period: 'morning' | 'afternoon' | 'night'
  shift_type: 'unit' | 'refer' | 'supervision'
  note: string | null
  source: 'manual' | 'exchange'
  exchange_request_id: string | null
  exchange_status?: string | null
}
type ShiftEditorState = {
  id: string | null
  shift_date: string
  shift_period: 'morning' | 'afternoon' | 'night'
  shift_type: 'unit' | 'refer' | 'supervision'
  note: string
}
type MonthlyMemoHistory = {
  id: string
  report_month: string
  document_number: string
  document_date: string
  order_document_number?: string | null
  order_document_date?: string | null
  snapshot: MonthlyMemoSnapshot
  created_at: string
}

const APP_VERSION = '2027.01.02.6'

const navigation = [
  { label: 'ภาพรวม', icon: ClipboardList },
  { label: 'ตารางเวรของฉัน', icon: CalendarClock },
  { label: 'ขอเปลี่ยนเวร', icon: ArrowLeftRight },
  { label: 'รายการคำขอของฉัน', icon: FileText },
  { label: 'รายการที่มอบหมายให้ฉัน', icon: Users },
  { label: 'อนุมัติคำขอ', icon: ShieldCheck },
  { label: 'รายงานประจำเดือน', icon: CalendarDays },
  { label: 'สืบค้นประวัติการแลกเวร', icon: Search },
]

const statusLabels: Record<string, string> = {
  waiting_recipient: 'รอผู้รับตอบรับ',
  waiting_unit_head: 'รอหัวหน้างานอนุมัติ',
  waiting_group_head: 'รอหัวหน้ากลุ่มงานอนุมัติ',
  waiting_refer_head: 'รอหัวหน้าทีมการพยาบาลส่งต่ออนุมัติ',
  waiting_nursing_head: 'รอหัวหน้าพยาบาลอนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกแล้ว',
}
const periodLabels: Record<string, string> = { morning: 'เช้า', afternoon: 'บ่าย', night: 'ดึก' }
const typeLabels: Record<string, string> = { unit: 'เวรหน่วยงาน', refer: 'เวร Refer', supervision: 'เวรตรวจการ' }

function toThaiDigits(value: string | number | null | undefined) {
  return String(value ?? '').replace(/[0-9]/g, digit => '๐๑๒๓๔๕๖๗๘๙'[Number(digit)])
}

function thaiDate(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return date.toLocaleDateString('th-TH-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' })
}

function thaiDateFull(value: string | null | undefined) {
  if (!value) return '................................'
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return toThaiDigits(date.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }))
}

function thaiDateShort(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return toThaiDigits(date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }))
}

function officeUnitName(value: string | null | undefined, prefix: 'งาน' | 'กลุ่มงาน') {
  const name = String(value || '').trim().replace(/^(?:(?:กลุ่มงาน|งาน)\s*)+/u, '').trim()
  return name ? `${prefix}${name}` : ''
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Bangkok' }).format(new Date()))
  if (hour >= 5 && hour < 11) return 'สวัสดีตอนเช้า'
  if (hour >= 11 && hour < 13) return 'สวัสดีตอนเที่ยง'
  if (hour >= 13 && hour < 16) return 'สวัสดีตอนบ่าย'
  if (hour >= 16 && hour < 19) return 'สวัสดีตอนเย็น'
  return 'สวัสดีตอนค่ำ'
}

function statusClass(status: string) {
  if (status === 'approved') return 'status-approved'
  if (status === 'rejected' || status === 'cancelled') return 'status-closed'
  return 'status-pending'
}

function sortShiftEntries(entries: ShiftScheduleEntry[]) {
  const periodOrder: Record<ShiftScheduleEntry['shift_period'], number> = { night: 0, morning: 1, afternoon: 2 }
  const typeOrder: Record<ShiftScheduleEntry['shift_type'], number> = { unit: 0, refer: 1, supervision: 2 }
  return [...entries].sort((a, b) => periodOrder[a.shift_period] - periodOrder[b.shift_period] || typeOrder[a.shift_type] - typeOrder[b.shift_type])
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function periodIcon(period: ShiftScheduleEntry['shift_period'], size = 12) {
  if (period === 'night') return <Moon size={size} />
  if (period === 'afternoon') return <Sunset size={size} />
  return <Sun size={size} />
}

function shiftTypeIcon(type: ShiftScheduleEntry['shift_type'], size = 13) {
  if (type === 'refer') return <Ambulance size={size} />
  if (type === 'supervision') return <Stethoscope size={size} />
  return <Building2 size={size} />
}

export default function App() {
  const [sessionState, setSessionState] = useState<SessionState>(
    isSupabaseConfigured ? 'checking' : 'not-configured',
  )
  const [activePage, setActivePage] = useState('ภาพรวม')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [contactModalOpen, setContactModalOpen] = useState(false)
  const [lineLinked, setLineLinked] = useState(false)
  const [linePromptDismissed, setLinePromptDismissed] = useState(false)
  const [lineEnabled, setLineEnabled] = useState(false)
  const [lineCode, setLineCode] = useState('')
  const [lineCodeExpiresAt, setLineCodeExpiresAt] = useState('')
  const [lineConnectBusy, setLineConnectBusy] = useState(false)
  const [lineStatusLoading, setLineStatusLoading] = useState(false)
  const [lineConnectError, setLineConnectError] = useState('')
  const [lineCopied, setLineCopied] = useState(false)
  const [lineTestBusy, setLineTestBusy] = useState(false)
  const [lineTestResult, setLineTestResult] = useState('')
  const [forceUpdateRequired, setForceUpdateRequired] = useState(false)
  const [latestAppVersion, setLatestAppVersion] = useState('')
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [authUserId, setAuthUserId] = useState<string | null>(null)
  const [isCentralAdmin, setIsCentralAdmin] = useState(false)
  const [managedUsers, setManagedUsers] = useState<ManagedUser[]>([])
  const [managedUsersLoading, setManagedUsersLoading] = useState(false)
  const [managedUsersError, setManagedUsersError] = useState('')
  const [managedUsersSearch, setManagedUsersSearch] = useState('')
  const [managedUsersFilter, setManagedUsersFilter] = useState('all')
  const [newUserStaffId, setNewUserStaffId] = useState('')
  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newUserBusy, setNewUserBusy] = useState(false)
  const [editingManagedUser, setEditingManagedUser] = useState<ManagedUser | null>(null)
  const [editDisplayName, setEditDisplayName] = useState('')
  const [editUsername, setEditUsername] = useState('')
  const [editPassword, setEditPassword] = useState('')
  const [editUserBusy, setEditUserBusy] = useState(false)
  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [accountUsername, setAccountUsername] = useState('')
  const [accountCurrentPassword, setAccountCurrentPassword] = useState('')
  const [accountNewPassword, setAccountNewPassword] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const [accountError, setAccountError] = useState('')
  const [accountSuccess, setAccountSuccess] = useState('')
  const [impersonation, setImpersonation] = useState<{ active: boolean; target_user_id?: string; target_staff_directory_id?: number; target_name?: string } | null>(null)
  const [impersonationSearch, setImpersonationSearch] = useState('')
  const [impersonationBusy, setImpersonationBusy] = useState(false)
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [myRequests, setMyRequests] = useState<ShiftRequest[]>([])
  const [receivedRequests, setReceivedRequests] = useState<ShiftRequest[]>([])
  const [pendingApprovals, setPendingApprovals] = useState<ShiftRequest[]>([])
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<string[]>([])
  const [bulkApprovalBusy, setBulkApprovalBusy] = useState(false)
  const [historyRequests, setHistoryRequests] = useState<ShiftRequest[]>([])
  const [scheduleMonth, setScheduleMonth] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` })
  const [scheduleEntries, setScheduleEntries] = useState<ShiftScheduleEntry[]>([])
  const [dashboardShiftEntries, setDashboardShiftEntries] = useState<ShiftScheduleEntry[]>([])
  const [scheduleLoading, setScheduleLoading] = useState(false)
  const [scheduleError, setScheduleError] = useState('')
  const [shiftEditor, setShiftEditor] = useState<ShiftEditorState | null>(null)
  const [shiftSaveBusy, setShiftSaveBusy] = useState(false)
  const [shiftSaveError, setShiftSaveError] = useState('')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyGroup, setHistoryGroup] = useState('')
  const [historyUnit, setHistoryUnit] = useState('')
  const [historyStaffId, setHistoryStaffId] = useState('')
  const [historyFrom, setHistoryFrom] = useState('')
  const [historyTo, setHistoryTo] = useState('')
  const [historyStatuses, setHistoryStatuses] = useState<string[]>([])
  const [historyRequestType, setHistoryRequestType] = useState('')
  const [historySearch, setHistorySearch] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const [workspaceLoading, setWorkspaceLoading] = useState(false)
  const [actionBusy, setActionBusy] = useState('')
  const [selectedRequest, setSelectedRequest] = useState<{ request: ShiftRequest; mode: 'mine' | 'received' | 'approval' | 'history' } | null>(null)
  const [staffSearch, setStaffSearch] = useState('')
  const [mineFrom, setMineFrom] = useState('')
  const [mineTo, setMineTo] = useState('')
  const [receivedFrom, setReceivedFrom] = useState('')
  const [receivedTo, setReceivedTo] = useState('')
  const [approvalFrom, setApprovalFrom] = useState('')
  const [approvalTo, setApprovalTo] = useState('')
  const [reportMonth, setReportMonth] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` })
  const [memoDocumentNumber, setMemoDocumentNumber] = useState('')
  const [memoDocumentDate, setMemoDocumentDate] = useState('')
  const [orderDocumentNumber, setOrderDocumentNumber] = useState('')
  const [orderDocumentDate, setOrderDocumentDate] = useState('')
  const [memoHistory, setMemoHistory] = useState<MonthlyMemoHistory[]>([])
  const [memoHistoryError, setMemoHistoryError] = useState('')
  const [memoSaveBusy, setMemoSaveBusy] = useState(false)
  const [memoSnapshotOverride, setMemoSnapshotOverride] = useState<MonthlyMemoSnapshot | null>(null)
  const [formError, setFormError] = useState('')
  const [formBusy, setFormBusy] = useState(false)
  const [form, setForm] = useState({
    request_type: 'unit',
    shift_date: '',
    shift_period: 'morning',
    document_number: '',
    document_date: '',
    recipient_staff_directory_id: '',
    replacement_required: false,
    replacement_date: '',
    replacement_period: 'morning',
    requester_note: '',
  })

  const isReferApprovalUser = [378, 411].includes(profile?.staff_directory_id ?? -1)
  const canBrowseHistory = Boolean(profile?.staff_directory_id) || isCentralAdmin
  const historyGroupOptions = useMemo(() => [...new Set(staff.map(person => person.nursing_group).filter((value): value is string => Boolean(value?.trim())))].sort((a,b) => a.localeCompare(b, 'th')), [staff])
  const historyUnitOptions = useMemo(() => [...new Set(staff.filter(person => !historyGroup || person.nursing_group === historyGroup).map(person => person.unit_name).filter((value): value is string => Boolean(value?.trim())))].sort((a,b) => a.localeCompare(b, 'th')), [staff, historyGroup])
  const historyStaffOptions = useMemo(() => staff.filter(person =>
    (!historyGroup || person.nursing_group === historyGroup) && (!historyUnit || person.unit_name === historyUnit)
  ).sort((a,b) => a.full_name.localeCompare(b.full_name, 'th')), [staff, historyGroup, historyUnit])

  const selectableStaff = useMemo(
    () => staff.filter(person =>
      person.has_account &&
      person.staff_directory_id !== profile?.staff_directory_id &&
      person.staff_directory_id !== (isCentralAdmin && impersonation?.active ? impersonation.target_staff_directory_id : null) &&
      `${person.full_name} ${person.position ?? ''} ${person.unit_name ?? ''}`.toLowerCase().includes(staffSearch.trim().toLowerCase()),
    ),
    [staff, profile, staffSearch, isCentralAdmin, impersonation],
  )

  const pendingReceivedCount = receivedRequests.filter(request => request.status === 'waiting_recipient').length
  const unregisteredStaff = managedUsers.filter(person => !person.has_account)
  const filteredManagedUsers = useMemo(() => managedUsers.filter(person => {
    const term = managedUsersSearch.trim().toLocaleLowerCase()
    const matchesText = !term || `${person.full_name} ${person.username ?? ''} ${person.unit_name ?? ''} ${person.nursing_group ?? ''}`.toLocaleLowerCase().includes(term)
    const matchesFilter = managedUsersFilter === 'all' || (managedUsersFilter === 'with' ? person.has_account : !person.has_account)
    return matchesText && matchesFilter
  }), [managedUsers, managedUsersSearch, managedUsersFilter])
  const calendarDays = useMemo(() => {
    const [year, month] = scheduleMonth.split('-').map(Number)
    const count = new Date(year, month, 0).getDate()
    const offset = new Date(year, month - 1, 1).getDay()
    return [...Array(offset).fill(null), ...Array.from({ length: count }, (_, index) => index + 1)] as (number | null)[]
  }, [scheduleMonth])
  const scheduleMonthLabel = new Date(`${scheduleMonth}-01T00:00:00`).toLocaleDateString('th-TH-u-nu-latn', { month: 'long', year: 'numeric' })
  const filterByDate = (items: ShiftRequest[], from: string, to: string) =>
    items.filter(request => (!from || request.shift_date >= from) && (!to || request.shift_date <= to))
  const filteredMine = useMemo(() => filterByDate(myRequests, mineFrom, mineTo), [myRequests, mineFrom, mineTo])
  const filteredReceived = useMemo(() => filterByDate(receivedRequests, receivedFrom, receivedTo), [receivedRequests, receivedFrom, receivedTo])
  const filteredApprovals = useMemo(() => filterByDate(pendingApprovals, approvalFrom, approvalTo), [pendingApprovals, approvalFrom, approvalTo])
  useEffect(() => { setSelectedApprovalIds(current => current.filter(id => pendingApprovals.some(request => request.id === id))) }, [pendingApprovals])
  const monthlyApprovedRequests = useMemo(() => myRequests
    .filter(request => request.status === 'approved'
      && (request.approvals ?? []).some(approval => approval.step_code === 'unit_head' || approval.step_code === 'refer_head')
      && (request.approvals ?? []).some(approval => approval.step_code === 'nursing_head')
      && (request.approvals ?? []).every(approval => approval.decision === 'approved' || approval.decision === 'skipped')
      && request.shift_date.slice(0, 7) === reportMonth)
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || a.id.localeCompare(b.id)), [myRequests, reportMonth])
  const reportStaff = staff.find(person => person.staff_directory_id === profile?.staff_directory_id)
  const reportPrefixName = reportStaff?.unit_name || reportStaff?.nursing_group || ''
  const reportPrefixData = MEMO_PREFIXES.find(item => item.name === reportPrefixName)
    || MEMO_PREFIXES.find(item => item.name === reportStaff?.nursing_group)
  const reportOfficeName = reportStaff?.unit_name
    ? officeUnitName(reportStaff.unit_name, 'งาน')
    : officeUnitName(reportStaff?.nursing_group, 'กลุ่มงาน')
  const reportOfficeLine = ['โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน', reportOfficeName, reportPrefixData?.phone ? `โทร. ${toThaiDigits(reportPrefixData.phone)}` : ''].filter(Boolean).join(' ')
  const reportBodyOfficeLine = [
    reportStaff?.unit_name ? officeUnitName(reportStaff.unit_name, 'งาน') : '',
    reportStaff?.nursing_group ? officeUnitName(reportStaff.nursing_group, 'กลุ่มงาน') : '',
    'ภารกิจด้านการพยาบาล',
  ].filter(Boolean).join(' ')
  const reportMonthLabel = new Date(`${reportMonth}-01T00:00:00`).toLocaleDateString('th-TH-u-nu-latn', { month: 'long', year: 'numeric' })
  useEffect(() => {
    if (!memoDocumentNumber.trim() && reportPrefixData?.prefix) setMemoDocumentNumber(reportPrefixData.prefix)
  }, [reportPrefixData?.prefix, memoDocumentNumber])
  const reportOrderText = orderDocumentNumber.trim() && orderDocumentDate
    ? `ที่ ${toThaiDigits(orderDocumentNumber.trim())} ลงวันที่ ${thaiDateFull(orderDocumentDate)}`
    : 'ตามที่ได้รับมอบหมาย'
  const memoNumberHasSequence = /\/\s*\d+\s*$/u.test(memoDocumentNumber.trim())
  const orderReferenceIsComplete = (!orderDocumentNumber.trim() && !orderDocumentDate) || Boolean(orderDocumentNumber.trim() && orderDocumentDate)
  const canPrintMemo = Boolean(memoNumberHasSequence && memoDocumentDate && orderReferenceIsComplete)
  const printRequests = memoSnapshotOverride?.requests ?? monthlyApprovedRequests
  const printProfileName = memoSnapshotOverride?.profileName ?? profile?.full_name ?? '................................................'
  const printReportStaff = memoSnapshotOverride?.reportStaff ?? reportStaff
  const printOfficeLine = memoSnapshotOverride?.reportOfficeLine ?? reportOfficeLine
  const printBodyOfficeLine = memoSnapshotOverride?.reportBodyOfficeLine ?? reportBodyOfficeLine
  const printOrderText = memoSnapshotOverride?.reportOrderText ?? reportOrderText
  const printStaff = memoSnapshotOverride?.staff ?? staff

  const recentDocuments = useMemo(() => {
    const seen = new Map<string, string>()
    myRequests.forEach(request => {
      if (request.document?.document_number) {
        seen.set(request.document.document_number, request.document.document_date)
      }
    })
    return [...seen.entries()]
  }, [myRequests])

  async function refreshWorkspace() {
    if (!supabase) return
    setWorkspaceLoading(true)
    setWorkspaceError('')
    const [staffResult, mineResult, receivedResult, approvalsResult] = await Promise.all([
      supabase.rpc('get_shift_exchange_staff'),
      supabase.rpc('get_shift_exchange_my_requests'),
      supabase.rpc('get_shift_exchange_received_requests'),
      supabase.rpc('get_shift_exchange_pending_approvals'),
    ])
    const firstError = staffResult.error ?? mineResult.error ?? receivedResult.error ?? approvalsResult.error
    if (firstError) {
      setWorkspaceError(firstError.message.includes('function') || firstError.code === 'PGRST202'
        ? 'ฐานข้อมูลส่วนระบบแลกเวรยังไม่ได้ติดตั้ง RPC workflow กรุณาติดตั้ง Migration ก่อนเปิดใช้งาน'
        : firstError.message)
    } else {
      setStaff((staffResult.data ?? []) as StaffOption[])
      const mineRows = (mineResult.data ?? []) as ShiftRequest[]
      if (mineRows.length) {
        const metaResult = await supabase.from('shift_change_requests')
          .select('id,recipient_staff_directory_id,recipient_acted_at')
          .in('id', mineRows.map(request => request.id))
        const metaById = new Map((metaResult.data ?? []).map((row: any) => [row.id, row]))
        setMyRequests(mineRows.map(request => ({
          ...request,
          ...(metaById.get(request.id) as Pick<ShiftRequest, 'recipient_staff_directory_id' | 'recipient_acted_at'> | undefined),
        })))
      } else {
        setMyRequests(mineRows)
      }
      setReceivedRequests((receivedResult.data ?? []) as ShiftRequest[])
      setPendingApprovals((approvalsResult.data ?? []) as ShiftRequest[])
    }
    setWorkspaceLoading(false)
  }

  async function loadManagedUsers() {
    if (!supabase || !isCentralAdmin) return
    setManagedUsersLoading(true)
    setManagedUsersError('')
    const { data, error } = await supabase.functions.invoke('shift-exchange-admin-users', { body: { action: 'list' } })
    if (error || data?.error) {
      setManagedUsersError(data?.error || error?.message || 'โหลดข้อมูลผู้ใช้งานไม่สำเร็จ')
    } else {
      setManagedUsers((data?.users ?? []) as ManagedUser[])
    }
    setManagedUsersLoading(false)
  }

  async function createManagedUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !isCentralAdmin) return
    if (!newUserStaffId) { setManagedUsersError('กรุณาเลือกบุคลากร'); return }
    setNewUserBusy(true)
    setManagedUsersError('')
    const { data, error } = await supabase.functions.invoke('shift-exchange-admin-users', {
      body: { action: 'create', staff_id: Number(newUserStaffId), username: newUsername.trim(), password: newPassword },
    })
    if (error || data?.error) {
      setManagedUsersError(data?.error || error?.message || 'เพิ่มบัญชีผู้ใช้งานไม่สำเร็จ')
    } else {
      setNewUserStaffId('')
      setNewUsername('')
      setNewPassword('')
      await loadManagedUsers()
      await refreshWorkspace()
    }
    setNewUserBusy(false)
  }

  function openManagedUserEditor(person: ManagedUser) {
    setEditingManagedUser(person)
    setEditDisplayName(person.display_name || person.full_name)
    setEditUsername(person.username || '')
    setEditPassword('')
    setManagedUsersError('')
  }

  async function saveManagedUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !isCentralAdmin || !editingManagedUser) return
    setEditUserBusy(true)
    setManagedUsersError('')
    const { data, error } = await supabase.functions.invoke('shift-exchange-admin-users', {
      body: {
        action: 'update',
        staff_id: editingManagedUser.staff_directory_id,
        display_name: editDisplayName,
        username: editUsername.trim(),
        password: editPassword,
      },
    })
    if (error || data?.error) {
      setManagedUsersError(data?.error || error?.message || 'บันทึกการแก้ไขไม่สำเร็จ')
    } else {
      setEditingManagedUser(null)
      setEditPassword('')
      await loadManagedUsers()
      await refreshWorkspace()
    }
    setEditUserBusy(false)
  }

  async function loadDashboardShifts() {
    if (!supabase || sessionState !== 'signed-in') return
    const client = supabase
    if (isCentralAdmin && !impersonation?.active) {
      setDashboardShiftEntries([])
      return
    }
    const today = new Date()
    const tomorrow = new Date(today)
    tomorrow.setDate(tomorrow.getDate() + 1)
    const monthStarts = [...new Set([today, tomorrow].map(date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`))]
    const results = await Promise.all(monthStarts.map(month => client.rpc('get_my_shift_calendar', { p_month: month })))
    const failed = results.find(result => result.error)
    if (failed?.error) {
      setDashboardShiftEntries([])
      return
    }
    setDashboardShiftEntries(results.flatMap(result => (result.data ?? []) as ShiftScheduleEntry[]))
  }

  async function loadShiftCalendar() {
    if (!supabase || sessionState !== 'signed-in') return
    if (isCentralAdmin && !impersonation?.active) {
      setScheduleEntries([])
      setScheduleError('กรุณาเลือกบุคลากรจากเมนูทดสอบสิทธิ์แทนบุคลากรก่อนดูตารางเวร')
      return
    }
    setScheduleLoading(true)
    setScheduleError('')
    const { data, error } = await supabase.rpc('get_my_shift_calendar', { p_month: `${scheduleMonth}-01` })
    if (error) {
      setScheduleError(error.message)
      setScheduleEntries([])
    } else {
      setScheduleEntries((data ?? []) as ShiftScheduleEntry[])
    }
    setScheduleLoading(false)
  }

  function openShiftEditor(date: string, entry?: ShiftScheduleEntry) {
    setShiftSaveError('')
    setShiftEditor(entry ? {
      id: entry.id, shift_date: entry.shift_date, shift_period: entry.shift_period,
      shift_type: entry.shift_type, note: entry.note ?? '',
    } : {
      id: null, shift_date: date, shift_period: 'morning', shift_type: 'unit', note: '',
    })
  }

  async function saveShiftEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !shiftEditor) return
    setShiftSaveBusy(true)
    setShiftSaveError('')
    const { error } = await supabase.rpc('save_my_shift_entry', {
      p_id: shiftEditor.id,
      p_shift_date: shiftEditor.shift_date,
      p_shift_period: shiftEditor.shift_period,
      p_shift_type: shiftEditor.shift_type,
      p_note: shiftEditor.note.trim() || null,
    })
    if (error) setShiftSaveError(error.message)
    else {
      setShiftEditor(null)
      await loadShiftCalendar()
    }
    setShiftSaveBusy(false)
  }

  async function deleteShiftEntry(entryId: string) {
    if (!supabase || !window.confirm('ยืนยันลบเวรนี้ออกจากตาราง?')) return
    setShiftSaveBusy(true)
    const { error } = await supabase.rpc('delete_my_shift_entry', { p_id: entryId })
    if (error) setScheduleError(error.message)
    else { setShiftEditor(null); await loadShiftCalendar() }
    setShiftSaveBusy(false)
  }

  function moveScheduleMonth(offset: number) {
    const date = new Date(`${scheduleMonth}-01T00:00:00`)
    date.setMonth(date.getMonth() + offset)
    setScheduleMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`)
  }

  async function loadHistoryRequests() {
    const client = supabase
    if (!client || !canBrowseHistory) return
    setHistoryLoading(true)
    setHistoryError('')
    const statusesToSearch: (string | null)[] = historyStatuses.length ? historyStatuses : [null]
    const results = await Promise.all(statusesToSearch.map(p_status => client.rpc('get_shift_exchange_history_search', {
      p_group_name: historyGroup || null, p_unit_name: historyUnit || null,
      p_staff_directory_id: historyStaffId ? Number(historyStaffId) : null,
      p_date_from: historyFrom || null, p_date_to: historyTo || null,
      p_status, p_search: historySearch.trim() || null, p_limit: 5000,
      p_request_type: historyRequestType || null,
    })))
    const failed = results.find(result => result.error)
    if (failed?.error) { setHistoryError(failed.error.message); setHistoryRequests([]) }
    else {
      const unique = new Map<string, ShiftRequest>()
      results.forEach(result => ((result.data ?? []) as ShiftRequest[]).forEach(request => unique.set(request.id, request)))
      setHistoryRequests([...unique.values()].sort((a,b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))).slice(0, 5000))
    }
    setHistoryLoading(false)
  }

  function exportHistoryToExcel() {
    if (!historyRequests.length) return
    const rows = historyRequests.map(request => {
      const approvals = request.approvals ?? []
      const approvalValue = (step: string, field: 'approver_name' | 'approver_org_role' | 'decision' | 'comment' | 'acted_at') => approvals.find(item => item.step_code === step)?.[field] ?? ''
      const requester = staff.find(person => person.staff_directory_id === request.requester_staff_directory_id)
      const recipient = staff.find(person => person.staff_directory_id === request.recipient_staff_directory_id)
      return [
        request.shift_date, request.group_name ?? requester?.nursing_group ?? '', request.requester_unit_name,
        request.requester_name, requester?.position ?? '', request.recipient_name, recipient?.position ?? '',
        typeLabels[request.request_type] ?? request.request_type, periodLabels[request.shift_period] ?? request.shift_period,
        request.replacement_required ? 'ทดแทน' : 'ไม่ทดแทน', request.replacement_date ?? '',
        request.replacement_period ? periodLabels[request.replacement_period] ?? request.replacement_period : '',
        statusLabels[request.status] ?? request.status, request.recipient_decision ?? '',
        request.recipient_comment ?? '', request.recipient_acted_at ?? '',
        approvalValue('refer_head','approver_name') || approvalValue('unit_head','approver_name'), approvalValue('refer_head','approver_org_role') || approvalValue('unit_head','approver_org_role'), approvalValue('refer_head','decision') || approvalValue('unit_head','decision'), approvalValue('refer_head','comment') || approvalValue('unit_head','comment'), approvalValue('refer_head','acted_at') || approvalValue('unit_head','acted_at'),
        approvalValue('group_head','approver_name'), approvalValue('group_head','approver_org_role'), approvalValue('group_head','decision'), approvalValue('group_head','comment'), approvalValue('group_head','acted_at'),
        approvalValue('nursing_head','approver_name'), approvalValue('nursing_head','approver_org_role'), approvalValue('nursing_head','decision'), approvalValue('nursing_head','comment'), approvalValue('nursing_head','acted_at'),
        request.document?.document_number ?? '', request.document?.document_date ?? '', request.requester_note ?? '', request.created_at ?? '', request.updated_at ?? '',
      ]
    })
    const headers = ['วันที่ขอแลกเวร','กลุ่มงาน','หน่วยงาน','ผู้ขอ','ตำแหน่งผู้ขอ','ผู้รับเปลี่ยนเวร','ตำแหน่งผู้รับเปลี่ยนเวร','ประเภทเวร','ช่วงเวร','เงื่อนไขทดแทน','วันที่ทดแทน','ช่วงเวรทดแทน','สถานะคำขอ','การตอบรับของผู้รับ','ความเห็นผู้รับ','วันที่ตอบรับ','ผู้อนุมัติขั้นที่ 1','ตำแหน่งผู้อนุมัติขั้นที่ 1','ผลอนุมัติขั้นที่ 1','ความเห็นขั้นที่ 1','วันที่อนุมัติขั้นที่ 1','ผู้อนุมัติขั้นที่ 2','ตำแหน่งผู้อนุมัติขั้นที่ 2','ผลอนุมัติขั้นที่ 2','ความเห็นขั้นที่ 2','วันที่อนุมัติขั้นที่ 2','ผู้อนุมัติขั้นหัวหน้าพยาบาล','ตำแหน่งผู้อนุมัติขั้นหัวหน้าพยาบาล','ผลอนุมัติขั้นหัวหน้าพยาบาล','ความเห็นขั้นหัวหน้าพยาบาล','วันที่อนุมัติขั้นหัวหน้าพยาบาล','เลขที่หนังสือ/คำสั่ง','วันที่หนังสือ/คำสั่ง','หมายเหตุ','วันที่ยื่นคำขอ','วันที่ปรับปรุงล่าสุด']
    const csvCell = (value: unknown) => { const text = String(value ?? ''); const safe = /^[=+@\\-]/.test(text) ? `'${text}` : text; return `"${safe.replace(/"/g, '""')}"` }
    const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `shift-exchange-history-${new Date().toISOString().slice(0,10)}.csv`
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  useEffect(() => {
    const monthRecord = memoHistory.find(item => item.report_month.slice(0, 7) === reportMonth)
    setOrderDocumentNumber(monthRecord?.order_document_number ?? '')
    setOrderDocumentDate(monthRecord?.order_document_date ?? '')
  }, [reportMonth, memoHistory])

  async function loadMemoHistory(userId: string) {
    if (!supabase) return
    const { data, error } = await supabase.from('shift_exchange_monthly_memos')
      .select('id,report_month,document_number,document_date,order_document_number,order_document_date,snapshot,created_at')
      .eq('owner_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) {
      setMemoHistoryError(error.message)
      return
    }
    setMemoHistory((data ?? []) as MonthlyMemoHistory[])
    setMemoHistoryError('')
  }

  async function saveAndPrintMemo() {
    if (!supabase || !authUserId || !profile || !canPrintMemo || monthlyApprovedRequests.length === 0) return
    setMemoSaveBusy(true)
    setMemoHistoryError('')
    const involvedNames = new Set(monthlyApprovedRequests.flatMap(request => [
      request.recipient_name.trim(),
      ...(request.approvals ?? []).map(item => item.approver_name.trim()),
    ]))
    const snapshot: MonthlyMemoSnapshot = {
      reportMonth,
      profileName: profile.full_name ?? '',
      reportStaff: reportStaff ?? null,
      reportOfficeLine,
      reportBodyOfficeLine,
      reportOrderText,
      requests: monthlyApprovedRequests,
      staff: staff.filter(person =>
        person.staff_directory_id === profile.staff_directory_id || involvedNames.has(person.full_name.trim()),
      ),
    }
    const { data, error } = await supabase.from('shift_exchange_monthly_memos').insert({
      owner_user_id: authUserId,
      owner_staff_directory_id: profile.staff_directory_id,
      report_month: `${reportMonth}-01`,
      document_number: memoDocumentNumber.trim(),
      document_date: memoDocumentDate,
      order_document_number: orderDocumentNumber.trim() || null,
      order_document_date: orderDocumentDate || null,
      snapshot,
    }).select('id,report_month,document_number,document_date,order_document_number,order_document_date,snapshot,created_at').single()
    if (error || !data) {
      setMemoHistoryError(error?.message ?? 'ไม่สามารถบันทึกประวัติเอกสารได้')
      setMemoSaveBusy(false)
      return
    }
    setMemoHistory(current => [data as MonthlyMemoHistory, ...current])
    setMemoSnapshotOverride(snapshot)
    setMemoSaveBusy(false)
    window.setTimeout(() => window.print(), 150)
  }

  function reprintMemoHistory(item: MonthlyMemoHistory) {
    setReportMonth(item.report_month.slice(0, 7))
    setMemoDocumentNumber(item.document_number)
    setMemoDocumentDate(item.document_date)
    setOrderDocumentNumber(item.order_document_number ?? '')
    setOrderDocumentDate(item.order_document_date ?? '')
    setMemoSnapshotOverride(item.snapshot)
    window.setTimeout(() => window.print(), 180)
  }

  useEffect(() => {
    let alive = true
    const checkRelease = async () => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}version.json?check=${Date.now()}`, { cache: 'no-store' })
        if (!response.ok) return
        const release = await response.json() as { version?: string; minimumVersion?: string }
        const minimum = String(release.minimumVersion || release.version || '')
        const currentParts = APP_VERSION.split('.').map(Number)
        const minimumParts = minimum.split('.').map(Number)
        const outdated = minimumParts.length > 0 && minimumParts.some((part, index) => (currentParts[index] || 0) < part && minimumParts.slice(0, index).every((v, i) => (currentParts[i] || 0) === v))
        if (alive && outdated) {
          setLatestAppVersion(minimum)
          setForceUpdateRequired(true)
        }
      } catch {
        // Keep the current app available if the release marker cannot be reached.
      }
    }
    void checkRelease()
    const timer = window.setInterval(() => { void checkRelease() }, 5 * 60 * 1000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])

  async function refreshLineConnection() {
    if (!supabase) return
    setLineStatusLoading(true)
    const { data, error } = await supabase.functions.invoke('line-connect', { body: { action: 'status' } })
    if (error || data?.error) {
      setLineConnectError(data?.error || error?.message || 'ตรวจสอบการเชื่อมต่อ LINE ไม่สำเร็จ')
      setLineEnabled(false)
      setLineLinked(false)
    } else {
      setLineEnabled(Boolean(data?.enabled))
      setLineLinked(Boolean(data?.linked))
      if (data?.linked) {
        setLineCode('')
        setLineConnectError('')
      }
    }
    setLineStatusLoading(false)
  }

  async function sendLineTestNotification() {
    if (!supabase || !lineLinked) return
    setLineTestBusy(true)
    setLineTestResult('')
    const { data, error } = await supabase.functions.invoke('shift-exchange-line-notify', { body: { action: 'test_message' } })
    if (error || data?.error || !data?.success) {
      setLineTestResult(data?.error || error?.message || 'ส่งข้อความทดสอบไม่สำเร็จ')
    } else {
      setLineTestResult('ส่งข้อความทดสอบ LINE สำเร็จ กรุณาตรวจสอบแชต LINE OA')
    }
    setLineTestBusy(false)
  }

  async function startLineConnect() {
    if (!supabase) return
    setLineConnectBusy(true)
    setLineConnectError('')
    setLineCopied(false)
    const { data, error } = await supabase.functions.invoke('line-connect', { body: { action: 'create_code' } })
    if (error || data?.error) {
      setLineConnectError(data?.error || error?.message || 'สร้างรหัสเชื่อมบัญชีไม่สำเร็จ')
    } else if (data?.linked) {
      setLineLinked(true)
    } else {
      setLineCode(String(data.code || ''))
      setLineCodeExpiresAt(String(data.expires_at || ''))
    }
    setLineConnectBusy(false)
  }

  async function loadProfile(userId: string) {
    if (!supabase) return
    const { data, error } = await supabase
      .from('profiles')
      .select('full_name, username, role, org_role, staff_directory_id')
      .eq('user_id', userId)
      .maybeSingle()
    if (error || !data) {
      setAuthError(error?.message ?? 'ไม่พบโปรไฟล์บัญชีผู้ใช้')
      return
    }
    const nextProfile = data as UserProfile
    setAuthUserId(userId)
    setProfile(nextProfile)
    if (nextProfile.staff_directory_id != null) await refreshLineConnection()
    else setLineLinked(true)
    await loadMemoHistory(userId)
    const { data: authData } = await supabase.auth.getUser()
    const accountName = (authData.user?.email ?? '').split('@')[0].toLowerCase()
    const centralAdmin = accountName === '11450'
    setIsCentralAdmin(centralAdmin)
    if (!centralAdmin && nextProfile.staff_directory_id) {
      const { error: staffError } = await supabase.rpc('get_my_staff_directory')
      if (staffError) setAuthError(staffError.message)
    }
    if (centralAdmin) {
      const { data: modeData, error: modeError } = await supabase.rpc('get_shift_exchange_impersonation')
      if (modeError) setWorkspaceError(modeError.message)
      else setImpersonation(modeData as { active: boolean; target_user_id?: string; target_staff_directory_id?: number; target_name?: string })
    }
    await refreshWorkspace()
  }

  useEffect(() => {
    if (!supabase) return
    let alive = true
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!alive) return
      if (error || !data.session) {
        setSessionState('signed-out')
        return
      }
      setSessionState('signed-in')
      await loadProfile(data.session.user.id)
    })
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setSessionState(session ? 'signed-in' : 'signed-out')
      if (session && event === 'SIGNED_IN') setLinePromptDismissed(false)
      if (!session) {
        setProfile(null)
        setLineLinked(false)
        setLinePromptDismissed(false)
        setLineCode('')
        setLineConnectError('')
        setAuthUserId(null)
        setMemoHistory([])
        setMemoSnapshotOverride(null)
        setIsCentralAdmin(false)
        setImpersonation(null)
        setStaff([])
        setMyRequests([])
        setReceivedRequests([])
        setPendingApprovals([])
      }
    })
    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (sessionState !== 'signed-in' || profile?.staff_directory_id == null || (lineEnabled && lineLinked)) return
    void refreshLineConnection()
    const timer = window.setInterval(() => { void refreshLineConnection() }, 5000)
    return () => window.clearInterval(timer)
  }, [sessionState, profile?.staff_directory_id, lineEnabled, lineLinked])

  function openAccountManager() {
    setAccountUsername(profile?.username || '')
    setAccountCurrentPassword('')
    setAccountNewPassword('')
    setAccountError('')
    setAccountSuccess('')
    setAccountModalOpen(true)
  }

  async function saveOwnAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !authUserId) return
    setAccountBusy(true)
    setAccountError('')
    setAccountSuccess('')
    const { data, error } = await supabase.functions.invoke('shift-exchange-admin-users', {
      body: {
        action: 'self_update',
        username: accountUsername.trim().toLowerCase(),
        current_password: accountCurrentPassword,
        password: accountNewPassword,
      },
    })
    if (error || data?.error) {
      setAccountError(data?.error || error?.message || 'บันทึกบัญชีไม่สำเร็จ')
    } else {
      setProfile(current => current ? { ...current, username: data.username } : current)
      setAccountSuccess('บันทึกข้อมูลบัญชีเรียบร้อยแล้ว')
      setAccountCurrentPassword('')
      setAccountNewPassword('')
    }
    setAccountBusy(false)
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setAuthBusy(true)
    setAuthError('')
    const normalizedUsername = username.trim().toLowerCase()
    const { data, error } = await supabase.auth.signInWithPassword({
      email: `${normalizedUsername}@p4p.invalid`,
      password,
    })
    if (error) {
      setAuthError('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง')
    } else if (data.user) {
      setSessionState('signed-in')
      await loadProfile(data.user.id)
    }
    setAuthBusy(false)
  }

  async function handleLogout() {
    await disablePush()
    if (!supabase) return
    await supabase.auth.signOut()
    setProfile(null)
    setAuthUserId(null)
    setMemoHistory([])
    setMemoSnapshotOverride(null)
    setIsCentralAdmin(false)
    setAuthError('')
    setWorkspaceError('')
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (isCentralAdmin && !impersonation?.active) { setFormError('กรุณาเลือกบุคลากรเพื่อทดสอบแทนก่อนสร้างหรือส่งคำขอ'); return }
    if (!form.recipient_staff_directory_id) {
      setFormError('กรุณาค้นหาและเลือกรายชื่อผู้รับเปลี่ยนเวรจากรายการที่แสดง')
      return
    }
    if (!form.shift_date || (form.request_type !== 'refer' && Boolean(form.document_number.trim()) !== Boolean(form.document_date)) || (form.replacement_required && !form.replacement_date)) {
      setFormError('กรุณากรอกวันที่ปฏิบัติงานและข้อมูลที่จำเป็นให้ครบ หากระบุเลขที่หนังสือ/คำสั่งต้องระบุวันที่ด้วย')
      return
    }
    setFormBusy(true)
    setFormError('')
    const { data: createdRequestId, error } = await supabase.rpc('create_shift_change_request', {
      p_recipient_staff_directory_id: Number(form.recipient_staff_directory_id),
      p_request_type: form.request_type,
      p_shift_date: form.shift_date,
      p_shift_period: form.shift_period,
      p_document_number: form.request_type === 'refer' ? null : (form.document_number.trim() || null),
      p_document_date: form.request_type === 'refer' ? null : (form.document_date || null),
      p_replacement_required: form.replacement_required,
      p_replacement_date: form.replacement_required ? form.replacement_date : null,
      p_replacement_period: form.replacement_required ? form.replacement_period : null,
      p_requester_note: form.requester_note.trim() || null,
    })
    if (error) {
      setFormError(error.message)
    } else {
      void supabase.functions.invoke('shift-exchange-line-notify', {
        body: { action: 'request_submitted', request_id: createdRequestId },
      }).then(({ error: notifyError }) => { if (notifyError) console.warn('LINE request notification failed', notifyError) })
      setForm({
        request_type: 'unit', shift_date: '', shift_period: 'morning',
        document_number: '', document_date: '', recipient_staff_directory_id: '',
        replacement_required: false, replacement_date: '', replacement_period: 'morning',
        requester_note: '',
      })
      setStaffSearch('')
      setActivePage('รายการคำขอของฉัน')
      await refreshWorkspace()
    }
    setFormBusy(false)
  }

  async function startImpersonation(staffId: number) {
    if (!supabase || !isCentralAdmin) return
    setImpersonationBusy(true)
    const { data, error } = await supabase.rpc('start_shift_exchange_impersonation', { p_target_staff_directory_id: staffId })
    if (error) setWorkspaceError(error.message)
    else { setImpersonation(data as { active: boolean; target_user_id?: string; target_staff_directory_id?: number; target_name?: string }); setActivePage('ภาพรวม'); await refreshWorkspace() }
    setImpersonationBusy(false)
  }

  async function stopImpersonation() {
    if (!supabase || !isCentralAdmin) return
    setImpersonationBusy(true)
    const { error } = await supabase.rpc('stop_shift_exchange_impersonation')
    if (error) setWorkspaceError(error.message)
    else { setImpersonation({ active: false }); setActivePage('ภาพรวม'); await refreshWorkspace() }
    setImpersonationBusy(false)
  }

  async function approveSelectedRequests() {
    if (!supabase || bulkApprovalBusy) return
    const client = supabase
    const requestIds = filteredApprovals.filter(request => selectedApprovalIds.includes(request.id)).map(request => request.id)
    if (!requestIds.length) return
    if (!window.confirm(`ยืนยันอนุมัติคำขอที่เลือก ${requestIds.length} รายการหรือไม่?`)) return
    setBulkApprovalBusy(true)
    setWorkspaceError('')
    const { error } = await client.rpc('approve_shift_change_requests', { p_request_ids: requestIds })
    if (error) {
      setWorkspaceError(error.message)
    } else {
      await Promise.all(requestIds.map(requestId => client.functions.invoke('shift-exchange-line-notify', {
        body: { action: 'workflow_updated', request_id: requestId },
      }).then(({ error: notifyError }) => { if (notifyError) console.warn('LINE workflow notification failed', notifyError) })))
      setSelectedApprovalIds([])
      await refreshWorkspace()
    }
    setBulkApprovalBusy(false)
  }

  async function runAction(key: string, rpcName: string, params: Record<string, unknown>) {
    if (!supabase) return
    setActionBusy(key)
    setWorkspaceError('')
    const { error } = await supabase.rpc(rpcName, params)
    if (error) setWorkspaceError(error.message)
    else {
      void supabase.functions.invoke('shift-exchange-line-notify', {
        body: { action: 'workflow_updated', request_id: key },
      }).then(({ error: notifyError }) => { if (notifyError) console.warn('LINE workflow notification failed', notifyError) })
      await refreshWorkspace()
    }
    setActionBusy('')
  }

  function requestTable(items: ShiftRequest[], mode: 'mine' | 'received' | 'approval') {
    return (
      <div className="request-table-wrap">
        <table className="request-table">
          <thead><tr>{mode === 'approval' && <th>เลือก</th>}<th>วันที่ปฏิบัติงาน</th><th>ประเภทเวร</th><th>ช่วงเวร</th><th>{mode === 'mine' ? 'ผู้รับเปลี่ยนเวร' : 'ผู้ขอเปลี่ยนเวร'}</th><th>สถานะ</th><th>รายละเอียด</th></tr></thead>
          <tbody>{items.map(request => (
            <tr key={request.id} onClick={() => setSelectedRequest({ request, mode })} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedRequest({ request, mode }) } }}>
              {mode === 'approval' && <td><input type="checkbox" aria-label={`เลือกรายการของ ${request.requester_name} วันที่ ${thaiDate(request.shift_date)}`} checked={selectedApprovalIds.includes(request.id)} onClick={event => event.stopPropagation()} onChange={event => setSelectedApprovalIds(current => event.target.checked ? [...current, request.id] : current.filter(id => id !== request.id))} /></td>}
              <td><strong>{thaiDate(request.shift_date)}</strong></td>
              <td>{typeLabels[request.request_type] ?? request.request_type}</td>
              <td><span className="shift-period">{periodLabels[request.shift_period] ?? request.shift_period}</span></td>
              <td>{mode === 'mine' ? request.recipient_name : <>{request.requester_name}<small>{request.requester_unit_name}</small></>}</td>
              <td><span className={`status-badge ${statusClass(request.status)}`}>{request.status === 'waiting_unit_head' && (request.approvals ?? []).find(item => item.step_code === 'unit_head')?.approver_org_role === 'หัวหน้ากลุ่มงาน' ? 'รอหัวหน้ากลุ่มงานอนุมัติ' : statusLabels[request.status] ?? request.status}</span></td>
              <td><button className="table-detail-button" type="button" onClick={event => { event.stopPropagation(); setSelectedRequest({ request, mode }) }}>ดูรายละเอียด</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    )
  }
  function requestCard(request: ShiftRequest, mode: 'mine' | 'received' | 'approval' | 'history') {
    const approvalLines = request.approvals ?? (request.approval ? [request.approval] : [])
    const firstApproverRole = approvalLines.find(item => item.step_code === 'unit_head')?.approver_org_role
    const displayedStatus = request.status === 'waiting_unit_head' && firstApproverRole === 'หัวหน้ากลุ่มงาน'
      ? 'รอหัวหน้ากลุ่มงานอนุมัติ'
      : statusLabels[request.status] ?? request.status
    return (
      <article className="request-card" key={request.id}>
        <div className="request-card-top">
          <div>
            <span className="request-type">{typeLabels[request.request_type] ?? request.request_type}</span>
            <h4>{thaiDate(request.shift_date)} · เวร{periodLabels[request.shift_period] ?? request.shift_period}</h4>
          </div>
          <span className={`status-badge ${statusClass(request.status)}`}>{displayedStatus}</span>
        </div>
        <div className="request-details">
          {mode !== 'mine' && <p><span>ผู้ขอ</span>{request.requester_name} · {request.requester_unit_name}{request.group_name ? ` · ${request.group_name}` : ''}</p>}
          {mode !== 'received' && <p><span>ผู้รับเปลี่ยนเวร</span>{request.recipient_name}</p>}
          {request.recipient_decision && <p><span>ผลตอบรับผู้รับ</span>{request.recipient_decision === 'accepted' ? 'ตอบรับแล้ว' : request.recipient_decision === 'rejected' ? 'ปฏิเสธ' : request.recipient_decision}</p>}
          {request.recipient_acted_at && <p><span>วันที่ผู้รับดำเนินการ</span>{thaiDate(request.recipient_acted_at)}</p>}
          {request.document && <p><span>หนังสือ/คำสั่ง</span>{request.document.document_number} ลงวันที่ {thaiDate(request.document.document_date)}</p>}
          {request.replacement_required && <p><span>เวรทดแทน</span>{thaiDate(request.replacement_date)} · เวร{periodLabels[request.replacement_period ?? ''] ?? request.replacement_period}</p>}
          {request.requester_note && <p><span>หมายเหตุ</span>{request.requester_note}</p>}
          {(mode === 'received' || mode === 'history') && request.recipient_comment && <p><span>ความเห็นผู้รับ</span>{request.recipient_comment}</p>}
        </div>
        {approvalLines.length > 0 && (
          <div className="approval-track">
            {approvalLines.filter(approval => approval.decision !== 'skipped').map((approval, index) => (
              <div className="approval-line" key={`${approval.step_code}-${index}`}>
                <span>{approval.step_code === 'refer_head' ? 'ขั้นหัวหน้าทีมการพยาบาลส่งต่อ' : approval.step_code === 'unit_head' ? (approval.approver_org_role === 'หัวหน้ากลุ่มงาน' ? 'ขั้นหัวหน้ากลุ่มงาน' : 'ขั้นหัวหน้างาน') : approval.step_code === 'group_head' ? 'ขั้นหัวหน้ากลุ่มงาน' : 'ขั้นหัวหน้าพยาบาล'}</span>
                <strong>{approval.approver_name}</strong>
                <small>{approval.decision === 'approved' ? 'อนุมัติแล้ว' : approval.decision === 'rejected' ? 'ไม่อนุมัติ' : approval.decision === 'skipped' ? 'ข้ามขั้น' : 'รอดำเนินการ'}</small>
                {approval.comment && <small>ความเห็น: {approval.comment}</small>}
                {approval.acted_at && <small>วันที่ดำเนินการ: {thaiDate(approval.acted_at)}</small>}
              </div>
            ))}
          </div>
        )}
        <div className="request-actions">
          {mode === 'received' && request.status === 'waiting_recipient' && (
            <>
              <button className="small-primary" disabled={actionBusy === request.id} onClick={() => runAction(request.id, 'respond_to_shift_change_request', { p_request_id: request.id, p_decision: 'accepted' })} type="button"><CheckCircle2 size={15} /> รับเปลี่ยนเวร</button>
              <button className="small-danger" disabled={actionBusy === request.id} onClick={() => runAction(request.id, 'respond_to_shift_change_request', { p_request_id: request.id, p_decision: 'rejected' })} type="button"><XCircle size={15} /> ปฏิเสธ</button>
            </>
          )}
          {mode === 'approval' && (
            <>
              <button className="small-primary" disabled={actionBusy === request.id || bulkApprovalBusy} onClick={() => runAction(request.id, 'decide_shift_change_approval', { p_request_id: request.id, p_decision: 'approved' })} type="button"><CheckCircle2 size={15} /> อนุมัติ</button>
              <button className="small-danger" disabled={actionBusy === request.id} onClick={() => runAction(request.id, 'decide_shift_change_approval', { p_request_id: request.id, p_decision: 'rejected' })} type="button"><XCircle size={15} /> ไม่อนุมัติ</button>
            </>
          )}
          {mode === 'mine' && ['waiting_recipient', 'waiting_unit_head', 'waiting_refer_head', 'waiting_nursing_head'].includes(request.status) && (
            <button className="small-danger" disabled={actionBusy === request.id} onClick={() => runAction(request.id, 'cancel_shift_change_request', { p_request_id: request.id })} type="button">ยกเลิกคำขอ</button>
          )}
        </div>
      </article>
    )
  }

  useEffect(() => {
    if (activePage === 'ตารางเวรของฉัน' && sessionState === 'signed-in') void loadShiftCalendar()
    if (activePage === 'ภาพรวม' && sessionState === 'signed-in') void loadDashboardShifts()
  }, [activePage, scheduleMonth, sessionState, impersonation?.active, impersonation?.target_staff_directory_id])

  const todayKey = localDateKey(new Date())
  const tomorrowDate = new Date()
  tomorrowDate.setDate(tomorrowDate.getDate() + 1)
  const tomorrowKey = localDateKey(tomorrowDate)
  const todayShiftEntries = sortShiftEntries(dashboardShiftEntries.filter(entry => entry.shift_date === todayKey))
  const tomorrowShiftEntries = sortShiftEntries(dashboardShiftEntries.filter(entry => entry.shift_date === tomorrowKey))

  const dashboardCounts = [
    { label: 'คำขอที่ฉันส่ง', value: myRequests.length, icon: FileText },
    { label: 'คำขอที่ได้รับ', value: receivedRequests.filter(item => item.status === 'waiting_recipient').length, icon: Users },
    { label: 'รอฉันอนุมัติ', value: pendingApprovals.length, icon: ShieldCheck },
  ]

  return (
    <div className="app-shell">
      <aside className={mobileMenuOpen ? "sidebar mobile-menu-open" : "sidebar"}>
        <div className="brand">
          <div className="brand-mark"><img className="brand-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="โลโก้ระบบแลกเปลี่ยนเวร" /></div>
          <div><strong>ระบบแลกเปลี่ยนเวร</strong><span>กลุ่มการพยาบาล</span></div>
          <button className="mobile-menu-toggle" type="button" aria-label={mobileMenuOpen ? "ย่อเมนู" : "ขยายเมนู"} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(open => !open)}>{mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
        <div className="nav-caption">เมนูหลัก</div>
        <nav>
          {navigation.filter(item => item.label !== 'สืบค้นประวัติการแลกเวร' || canBrowseHistory).map(({ label, icon: Icon }) => (
            <button className={activePage === label ? 'nav-item active' : 'nav-item'} key={label} onClick={() => { setActivePage(label); setMobileMenuOpen(false); if (label === 'สืบค้นประวัติการแลกเวร') void loadHistoryRequests() }} type="button">
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {label === 'อนุมัติคำขอ' && pendingApprovals.length > 0 && <i className="nav-count">{pendingApprovals.length}</i>}{label === 'รายการที่มอบหมายให้ฉัน' && pendingReceivedCount > 0 && <i className="nav-count">{pendingReceivedCount}</i>}
            </button>
          ))}
          {isCentralAdmin && <button className={activePage === 'ทดสอบสิทธิ์แทนบุคลากร' ? 'nav-item active' : 'nav-item'} onClick={() => { setActivePage('ทดสอบสิทธิ์แทนบุคลากร'); setMobileMenuOpen(false) }} type="button"><ShieldCheck size={18}/><span>ทดสอบสิทธิ์แทนบุคลากร</span></button>}
          {isCentralAdmin && <button className={activePage === 'จัดการผู้ใช้' ? 'nav-item active' : 'nav-item'} onClick={() => { setActivePage('จัดการผู้ใช้'); setMobileMenuOpen(false); void loadManagedUsers() }} type="button"><UserCog size={18}/><span>จัดการผู้ใช้</span></button>}
        </nav>
        <div className="sidebar-footer">โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</div>
      </aside>

      {mobileMenuOpen && <button className="mobile-menu-backdrop" type="button" aria-label="ปิดเมนู" onClick={() => setMobileMenuOpen(false)} />}
      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu-toggle topbar-menu-toggle" type="button" aria-label={mobileMenuOpen ? "ปิดเมนู" : "เปิดเมนู"} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(open => !open)}>{mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}</button>
          <div className="topbar-title"><div className="eyebrow">NURSING SERVICES</div><h1>{activePage}</h1></div>
          <div className="topbar-actions">
            {profile && <span className="user-name">{profile.full_name ?? 'ผู้ใช้งาน'}</span>}
            {sessionState === 'signed-in' && profile?.staff_directory_id != null && lineEnabled && (
              <span className={lineLinked ? 'line-account-status connected' : 'line-account-status disconnected'} title={lineLinked ? 'บัญชีนี้เชื่อมต่อ LINE OA แล้ว' : 'บัญชีนี้ยังไม่ได้เชื่อมต่อ LINE OA'}>
                <MessageCircle size={14} />
                {lineStatusLoading ? 'กำลังตรวจสอบ LINE' : lineLinked ? 'เชื่อมต่อ LINE แล้ว' : 'ยังไม่เชื่อมต่อ LINE'}
              </span>
            )}
            {sessionState === 'signed-in' && profile && <PushSetup key={authUserId} blocked={lineEnabled && !lineLinked && !linePromptDismissed} />}
            {sessionState === 'signed-in' && <button className="account-manage-button" type="button" onClick={openAccountManager}><UserCog size={15}/> จัดการบัญชี</button>}
            {sessionState === 'signed-in' && <button className="logout-button" onClick={handleLogout} type="button"><LogOut size={15} /> ออกจากระบบ</button>}
            {sessionState === 'signed-in' && <button className="refresh-button" onClick={refreshWorkspace} type="button" disabled={workspaceLoading}><RefreshCw size={14} /> รีเฟรช</button>}
            <div className="session-pill"><span className={sessionState === 'signed-in' ? 'status-dot online' : 'status-dot'} />
              {sessionState === 'checking' ? 'กำลังตรวจสอบบัญชี' : sessionState === 'signed-in' ? 'เข้าสู่ระบบแล้ว' : sessionState === 'not-configured' ? 'รอตั้งค่าเชื่อมต่อ' : 'ยังไม่ได้เข้าสู่ระบบ'}
            </div>
          </div>
        </header>

        {sessionState === 'not-configured' && <div className="notice"><strong>เตรียมการเชื่อมต่อ Supabase</strong><p>กำหนดค่า VITE_SUPABASE_URL และ VITE_SUPABASE_ANON_KEY ใน environment ก่อนเปิดใช้งานระบบ</p></div>}
        {sessionState === 'signed-out' && (
          <form className="login-panel" onSubmit={handleLogin}>
            <div className="login-head"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" /><h3>ระบบแลกเปลี่ยนเวร</h3><strong>กลุ่มการพยาบาล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</strong><p>เข้าสู่ระบบด้วยรหัสเข้าระบบ P4P(โปรแกรมเดิมของกลุ่มการพยาบาล)</p></div>
            <label>ชื่อผู้ใช้<input autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} placeholder="กรอกชื่อผู้ใช้" required /></label>
            <label>รหัสผ่าน<input autoComplete="current-password" type="password" value={password} onChange={event => setPassword(event.target.value)} placeholder="กรอกรหัสผ่าน" required /></label>
            {authError && <p className="form-error">{authError}</p>}
            <button className="primary-button" disabled={authBusy} type="submit">{authBusy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
            <div className="login-support">มีปัญหาการใช้ระบบ <button type="button" onClick={() => setContactModalOpen(true)}>ติดต่อผู้ดูแลระบบ</button></div>
          </form>
        )}
        {contactModalOpen && <div className="modal-backdrop contact-modal-backdrop" onClick={() => setContactModalOpen(false)}>
          <section className="request-detail-modal contact-modal" role="dialog" aria-modal="true" aria-labelledby="contact-modal-title" onClick={event => event.stopPropagation()}>
            <div className="modal-heading"><div><span className="section-kicker">SYSTEM SUPPORT</span><h3 id="contact-modal-title">ติดต่อผู้ดูแลระบบ</h3><p>ช่องทางติดต่อเมื่อพบปัญหาการใช้งานระบบแลกเวร</p></div><button className="modal-close" type="button" onClick={() => setContactModalOpen(false)} aria-label="ปิด"><X size={20}/></button></div>
            <div className="contact-info-list">
              <div className="contact-info-card contact-admin"><span className="contact-icon"><UserRound size={20}/></span><div><small>ผู้ดูแลระบบ</small><strong>นายนัทธ์นรินทร คำนาโฮม</strong><a href="https://line.me/ti/p/VG8tyYIFTS" target="_blank" rel="noreferrer"><MessageCircle size={15}/> Line ID: amvenust</a></div></div>
              <div className="contact-info-card"><span className="contact-icon"><Phone size={20}/></span><div><small>ติดต่อภายในโรงพยาบาล</small><strong>หอสงฆ์อาพาธ</strong><a href="tel:4029">โทร. 4029</a></div></div>
              <div className="contact-info-card"><span className="contact-icon"><Phone size={20}/></span><div><small>ติดต่อภายในโรงพยาบาล</small><strong>พิเศษปาริฉัตร</strong><a href="tel:4027">โทร. 4027</a><a href="tel:4028">โทร. 4028</a></div></div>
            </div>
            <div className="contact-modal-footer">กรุณาแจ้งชื่อผู้ใช้งานและรายละเอียดปัญหาที่พบ เพื่อให้ผู้ดูแลระบบตรวจสอบได้รวดเร็วยิ่งขึ้น</div>
          </section>
        </div>}



        {forceUpdateRequired && (
          <div className="modal-backdrop line-connect-backdrop">
            <section className="request-detail-modal line-connect-modal" role="dialog" aria-modal="true" aria-labelledby="force-update-title">
              <div className="line-connect-brand">
                <div className="line-connect-logo"><RefreshCw size={27}/></div>
                <span className="section-kicker">SYSTEM UPDATE</span>
                <h3 id="force-update-title">มีระบบเวอร์ชันใหม่ กรุณาอัปเดตก่อนใช้งาน</h3>
                <p>เวอร์ชันที่ต้องใช้ {latestAppVersion} · เวอร์ชันปัจจุบัน {APP_VERSION}</p>
              </div>
              <button type="button" className="primary-button line-create-code-button" onClick={() => window.location.reload()}>อัปเดตระบบและเข้าสู่เว็บไซต์อีกครั้ง</button>
            </section>
          </div>
        )}

        {sessionState === 'signed-in' && profile?.staff_directory_id != null && lineEnabled && !lineLinked && !linePromptDismissed && (
          <div className="modal-backdrop line-connect-backdrop">
            <section className="request-detail-modal line-connect-modal" role="dialog" aria-modal="true" aria-labelledby="line-connect-title">
              <div className="line-connect-brand">
                <div className="line-connect-logo"><MessageCircle size={28}/></div>
                <span className="section-kicker">NSO CONNECT | SWD</span>
                <h3 id="line-connect-title">เชื่อมต่อ LINE เพื่อรับแจ้งเตือน</h3>
                <p>เชื่อมต่อ LINE เพื่อรับการแจ้งเตือนคำขอแลกเวรและรายการรออนุมัติ หรือเลือกเชื่อมต่อภายหลังได้ โดยยังใช้งานระบบได้ตามปกติ</p>
              </div>
              <div className="line-connect-steps">
                <div className="line-connect-step">
                  <span className="line-step-number">1</span>
                  <div><strong>เพิ่มเพื่อน LINE OA กลุ่มการพยาบาล</strong><small>NSO Connect | SWD</small></div>
                  <a className="line-add-friend-button" href="https://lin.ee/8pf6yNT" target="_blank" rel="noreferrer">เพิ่มเพื่อน <MessageCircle size={16}/></a>
                </div>
                <div className="line-connect-step line-step-second">
                  <span className="line-step-number">2</span>
                  <div><strong>เชื่อมบัญชี LINE กับระบบแลกเวร</strong><small>เพิ่มเพื่อนแล้วกดสร้างรหัส จากนั้นส่งรหัสให้ OA ทางแชต</small></div>
                </div>
                {lineCode ? (
                  <div className="line-code-panel">
                    <span>รหัสเชื่อมบัญชี (ใช้ได้ 10 นาที)</span>
                    <strong>{lineCode}</strong>
                    <button type="button" className="secondary-button" onClick={() => {
                      void navigator.clipboard.writeText(`LINK ${lineCode}`).then(() => setLineCopied(true)).catch(() => setLineConnectError('ไม่สามารถคัดลอกข้อความได้ กรุณาคัดลอกข้อความ LINK และรหัสด้วยตนเอง'))
                    }}>{lineCopied ? 'คัดลอกข้อความแล้ว' : 'คัดลอกข้อความสำหรับ LINE'}</button>
                    <p>กดคัดลอกข้อความ แล้วเปิดแชต LINE OA วางและส่งข้อความ <b>LINK {lineCode}</b> จากนั้นกลับมาหน้านี้ ระบบจะตรวจสอบและปลดล็อกให้อัตโนมัติ</p>
                    <a href="https://lin.ee/8pf6yNT" target="_blank" rel="noreferrer">เปิด LINE OA เพื่อส่งรหัส</a>
                    {lineCodeExpiresAt && <small>หมดอายุ {new Date(lineCodeExpiresAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</small>}
                  </div>
                ) : (
                  <button type="button" className="primary-button line-create-code-button" disabled={lineConnectBusy || lineStatusLoading} onClick={() => void startLineConnect()}>
                    {lineConnectBusy ? 'กำลังสร้างรหัส…' : 'สร้างรหัสเชื่อมบัญชี LINE'}
                  </button>
                )}
              </div>
              {lineConnectError && <p className="form-error line-connect-error">{lineConnectError}</p>}
              <div className="line-connect-waiting">
                {lineStatusLoading ? <><span className="spinner"/> กำลังตรวจสอบสถานะการเชื่อมต่อ…</> : <><span className="line-waiting-dot"/> รอการยืนยันจาก LINE OA ระบบจะเปิดให้ใช้งานเองเมื่อเชื่อมสำเร็จ</>}
              </div>
              <p className="line-connect-note">หากยังไม่ได้เพิ่มเพื่อน กรุณาเพิ่มเพื่อนก่อนส่งรหัส หากรหัสหมดอายุสามารถสร้างใหม่ได้</p>
              <button type="button" className="secondary-button line-connect-later" onClick={() => setLinePromptDismissed(true)}>เชื่อมต่อภายหลัง</button>
            </section>
          </div>
        )}
        {sessionState === 'signed-in' && (
          <>
            {isCentralAdmin && impersonation?.active && <div className="notice warning impersonation-banner"><strong>กำลังทดสอบสิทธิ์แทน: {impersonation.target_name ?? 'บุคลากร'}</strong><p>การสร้างคำขอ ตอบรับ อนุมัติ และยกเลิก จะเปลี่ยนข้อมูลจริงในนามบุคลากรที่เลือก พร้อมบันทึกว่าแอดมิน 11450 เป็นผู้ดำเนินการทดสอบ</p><button className="small-danger" type="button" disabled={impersonationBusy} onClick={stopImpersonation}>หยุดทดสอบแทนบุคลากร</button></div>}
            {authError && <div className="notice warning"><strong>ข้อมูลบัญชีผู้ใช้</strong><p>{authError}</p></div>}
            {workspaceError && <div className="notice warning"><strong>การเชื่อมต่อข้อมูล</strong><p>{workspaceError}</p></div>}
            {workspaceLoading && <div className="loading-line"><span className="spinner" /> กำลังโหลดข้อมูลระบบแลกเวร…</div>}

            {activePage === 'ทดสอบสิทธิ์แทนบุคลากร' && isCentralAdmin && (
              <section className="content-panel"><div className="panel-heading"><div><span className="section-kicker">ADMIN TEST MODE</span><h3>ทดสอบสิทธิ์แทนบุคลากร</h3><p>เลือกบุคลากรที่มีบัญชีใช้งาน การกระทำที่เปลี่ยนสถานะจะบันทึกประวัติแอดมินและผู้ถูกทดสอบแยกกัน</p></div></div>
                <label>ค้นหาบุคลากร<input value={impersonationSearch} onChange={event => setImpersonationSearch(event.target.value)} placeholder="พิมพ์ชื่อ ตำแหน่ง หรือหน่วยงาน" /></label>
                <div className="staff-search-results">{staff.filter(person => person.has_account && (person.full_name + ' ' + (person.position ?? '') + ' ' + (person.unit_name ?? '')).toLowerCase().includes(impersonationSearch.trim().toLowerCase())).slice(0,30).map(person => <button type="button" key={person.staff_directory_id} disabled={impersonationBusy} onClick={() => startImpersonation(person.staff_directory_id)}><strong>{person.full_name}</strong><small>{person.position ?? 'ไม่ระบุตำแหน่ง'} · {person.unit_name ?? 'ไม่ระบุหน่วยงาน'} · {person.org_role ?? 'ผู้ปฏิบัติงาน'}</small></button>)}</div>
              </section>
            )}

            {activePage === 'ภาพรวม' && (
              <>
                <section className="welcome-panel">
                  <div className="welcome-copy"><h2>{greeting()}{profile?.full_name ? <><br /><span>คุณ{profile.full_name.replace(/^\s*(นางสาว|น\.ส\.|นาง|นาย)\s*/u, '')}</span></> : null}</h2><p>จัดการการเปลี่ยนเวรอย่างเป็นระบบและตรวจสอบได้</p></div>
                </section>
                <div className="stat-grid">
                  {dashboardCounts.map(({ label, value, icon: Icon }) => <div className="stat-card" key={label}><span className="stat-icon"><Icon size={18} /></span><div><strong>{value}</strong><small>{label}</small></div></div>)}
                </div>
                <section className="dashboard-shifts" aria-label="เวรวันนี้และวันพรุ่งนี้">
                  {[{ label: 'เวรวันนี้', date: todayKey, entries: todayShiftEntries, icon: CalendarDays }, { label: 'เวรพรุ่งนี้', date: tomorrowKey, entries: tomorrowShiftEntries, icon: CalendarClock }].map(({ label, date, entries, icon: DateIcon }) => (
                    <article className="dashboard-shift-card" key={date}>
                      <div className="dashboard-shift-heading"><DateIcon size={18}/><div><strong>{label}</strong><small>{thaiDate(date)}</small></div></div>
                      {isCentralAdmin && !impersonation?.active ? <p className="dashboard-shift-empty">เลือกบุคลากรเพื่อดูตารางเวร</p> : entries.length ? (
                        <div className="dashboard-shift-list">{entries.map(entry => (
                          <div className={`dashboard-shift-item ${entry.shift_type} period-${entry.shift_period}`} key={entry.id}>
                            <span className="dashboard-shift-type">{shiftTypeIcon(entry.shift_type, 15)}{typeLabels[entry.shift_type === 'unit' ? 'unit' : entry.shift_type] ?? entry.shift_type}</span>
                            <strong>{periodIcon(entry.shift_period, 15)} เวร{periodLabels[entry.shift_period]}</strong>
                            {entry.note?.trim() && <small className="dashboard-shift-note">หมายเหตุ: {entry.note}</small>}
                          </div>
                        ))}</div>
                      ) : <p className="dashboard-shift-empty">ไม่มีเวรที่บันทึกไว้</p>}
                    </article>
                  ))}
                </section>
                <div className="section-heading"><div><span className="section-kicker">WORKSPACE</span><h3>เมนูการทำงาน</h3></div><span className="muted">ระบบแลกเปลี่ยนเวร</span></div>
                <div className="feature-grid">
                  {navigation.slice(1).filter(item => item.label !== 'สืบค้นประวัติการแลกเวร' || canBrowseHistory).map(({ label, icon: Icon }) => <button className="feature-card" key={label} onClick={() => { setActivePage(label); if (label === 'สืบค้นประวัติการแลกเวร') void loadHistoryRequests() }} type="button"><div className="feature-icon"><Icon size={21} /></div><strong>{label}</strong><span>{{'ตารางเวรของฉัน':'ดูและจัดการตารางเวรประจำเดือนของตนเอง','ขอเปลี่ยนเวร':'สร้างและส่งคำขอเปลี่ยนเวร','รายการคำขอของฉัน':'ติดตามสถานะคำขอที่ส่ง','รายการที่มอบหมายให้ฉัน':'ตอบรับคำขอที่ได้รับมอบหมาย','อนุมัติคำขอ':'ตรวจสอบและอนุมัติตามสิทธิ์','รายงานประจำเดือน':'สรุปข้อมูลและพิมพ์รายงาน','สืบค้นประวัติการแลกเวร':'ค้นประวัติคำขอทุกหน่วยงานและส่งออก Excel'}[label]}</span></button>)}
                </div>
              </>
            )}

            {activePage === 'ตารางเวรของฉัน' && (
              <section className="content-panel personal-schedule-screen">
                <div className="panel-heading schedule-heading">
                  <div><span className="section-kicker">MY DUTY ROSTER</span><h3>ตารางเวรของฉัน</h3><p>ปฏิทินเวรรายเดือน แตะวันที่เพื่อเพิ่มเวร หรือแตะรายการเวรเพื่อแก้ไข</p></div>
                  <div className="schedule-month-controls">
                    <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => moveScheduleMonth(-1)}><ChevronLeft size={18}/></button>
                    <strong>{scheduleMonthLabel}</strong>
                    <button type="button" aria-label="เดือนถัดไป" onClick={() => moveScheduleMonth(1)}><ChevronRight size={18}/></button>
                    <button type="button" className="schedule-today" onClick={() => { const now = new Date(); setScheduleMonth(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`) }}>เดือนนี้</button>
                  </div>
                </div>
                {isCentralAdmin && !impersonation?.active ? (
                  <div className="empty-state">กรุณาเลือกบุคลากรจากเมนูทดสอบสิทธิ์แทนบุคลากรก่อนดูหรือแก้ไขตารางเวร</div>
                ) : (
                  <>
                    <div className="schedule-legend">
                      <span className="schedule-legend-item unit"><Building2 size={15}/> เวรหน่วยงาน</span>
                      <span className="schedule-legend-item refer"><Ambulance size={15}/> เวร Refer</span>
                      <span className="schedule-legend-item supervision"><Stethoscope size={15}/> เวรตรวจการ</span>
                      <span className="schedule-period-legend"><Moon size={14}/> ดึก <Sun size={14}/> เช้า <Sunset size={14}/> บ่าย</span>
                    </div>
                    {scheduleError && <div className="notice warning"><p>{scheduleError}</p></div>}
                    {scheduleLoading ? <div className="loading-line"><span className="spinner"/> กำลังโหลดตารางเวร…</div> : (
                      <div className="shift-calendar-wrap">
                        <div className="shift-calendar-grid">
                          {['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'].map(day => <div className="shift-calendar-weekday" key={day}>{day}</div>)}
                          {calendarDays.map((day, index) => {
                            if (!day) return <div className="shift-calendar-blank" key={`blank-${index}`} />
                            const date = `${scheduleMonth}-${String(day).padStart(2,'0')}`
                            const dayEntries = sortShiftEntries(scheduleEntries.filter(entry => entry.shift_date === date))
                            return <div className={dayEntries.length ? 'shift-calendar-day has-shifts' : 'shift-calendar-day'} key={date}>
                              <div className="shift-calendar-day-head">
                                <strong>{day}</strong>
                                <button type="button" aria-label={`เพิ่มเวรวันที่ ${day}`} onClick={() => openShiftEditor(date)}><Plus size={14}/></button>
                              </div>
                              <div className="shift-calendar-entries">
                                {dayEntries.map(entry => {
                                  const typeMeta = entry.shift_type === 'refer'
                                    ? { label: 'Refer', className: 'refer' }
                                    : entry.shift_type === 'supervision'
                                      ? { label: 'ตรวจการ', className: 'supervision' }
                                      : { label: 'หน่วยงาน', className: 'unit' }
                                  return <button type="button" key={entry.id} className={`shift-entry-chip ${typeMeta.className} period-${entry.shift_period}`} onClick={() => (!entry.exchange_status || entry.exchange_status === 'approved') && openShiftEditor(date, entry)} title={entry.exchange_status && entry.exchange_status !== 'approved' ? (entry.exchange_status === 'waiting_recipient' ? 'รอผู้รับตอบรับ' : 'รออนุมัติ') : (entry.note || typeMeta.label)}>
                                    <span className="shift-chip-title">{shiftTypeIcon(entry.shift_type, 13)}{typeMeta.label}</span>
                                    <span className="shift-chip-period">{periodIcon(entry.shift_period)}{periodLabels[entry.shift_period]}</span>
                                    {entry.source === 'exchange' && <span className={`shift-exchanged-mark ${entry.exchange_status && entry.exchange_status !== 'approved' ? 'pending' : 'completed'}`} title={entry.exchange_status === 'waiting_recipient' ? 'รอผู้รับตอบรับ' : entry.exchange_status && entry.exchange_status !== 'approved' ? 'รออนุมัติ' : 'อนุมัติแลกเวรแล้ว'}>{entry.exchange_status && entry.exchange_status !== 'approved' ? <Clock3 size={11}/> : <ArrowLeftRight size={11}/>}<small>{entry.exchange_status === 'waiting_recipient' ? 'รอรับงาน' : entry.exchange_status && entry.exchange_status !== 'approved' ? 'รออนุมัติ' : 'แลกเวรแล้ว'}</small></span>}
                                  </button>
                                })}
                              </div>
                            </div>
                          })}
                        </div>
                        <div className="schedule-footnote"><Clock3 size={12}/> รอรับงาน / รออนุมัติ · <ArrowLeftRight size={12}/> แลกเวรอนุมัติแล้ว · แตะเวรปกติเพื่อแก้ไข</div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {activePage === 'ขอเปลี่ยนเวร' && isCentralAdmin && !impersonation?.active && <section className="content-panel approval-restricted"><h3>ยังไม่ได้เลือกบุคลากรทดสอบแทน</h3><p>กรุณาเลือกบุคลากรจากเมนูทดสอบสิทธิ์แทนบุคลากรก่อน จึงจะสร้างและส่งคำขอในนามบุคลากรนั้นได้</p></section>}
            {activePage === 'ขอเปลี่ยนเวร' && (!isCentralAdmin || impersonation?.active) && (
              <section className="content-panel">
                <div className="panel-heading"><div><span className="section-kicker">NEW REQUEST</span><h3>แบบฟอร์มขอเปลี่ยนเวร</h3><p>ผู้อนุมัติจะถูกกำหนดจากหน่วยงานของผู้ขอโดยอัตโนมัติ</p></div></div>
                <form className="request-form" onSubmit={submitRequest}>
                  <div className="form-grid">
                    <label>ประเภทเวร<select value={form.request_type} onChange={event => setForm({ ...form, request_type: event.target.value, ...(event.target.value === 'refer' ? { document_number: '', document_date: '' } : {}) })}><option value="unit">เวรหน่วยงาน</option><option value="refer">เวร Refer</option><option value="supervision">เวรตรวจการ</option></select></label>
                    <label>วันที่ปฏิบัติงาน<input type="date" value={form.shift_date} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setForm({ ...form, shift_date: event.target.value })} required /></label>
                    <label>ช่วงเวร<select value={form.shift_period} onChange={event => setForm({ ...form, shift_period: event.target.value })}><option value="morning">เช้า</option><option value="afternoon">บ่าย</option><option value="night">ดึก</option></select></label>
                    {form.request_type !== 'refer' && <>
                      <label>เลขที่หนังสือ/คำสั่ง <span className="optional">(ไม่บังคับ)</span><input list="recent-document-numbers" value={form.document_number} onChange={event => {
                        const match = recentDocuments.find(([number]) => number === event.target.value)
                        setForm({ ...form, document_number: event.target.value, document_date: match?.[1] ?? '' })
                      }} placeholder="กรอกภายหลังได้ เช่น 123/2569" /><datalist id="recent-document-numbers">{recentDocuments.map(([number]) => <option key={number} value={number} />)}</datalist></label>
                      <label>วันที่หนังสือ/คำสั่ง <span className="optional">(ไม่บังคับ)</span><input type="date" value={form.document_date} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setForm({ ...form, document_date: event.target.value })} /></label>
                    </>}
                  </div>
                  <div className="form-section">
                    <h4>ผู้รับเปลี่ยนเวร</h4>
                    <label>ค้นหาและเลือกผู้รับเปลี่ยนเวร<input value={staffSearch} onChange={event => { setStaffSearch(event.target.value); setForm({ ...form, recipient_staff_directory_id: '' }) }} placeholder="พิมพ์ชื่อบุคลากรเพื่อค้นหา" required={!form.recipient_staff_directory_id} /></label>
                    {form.recipient_staff_directory_id ? <div className="selected-recipient"><span>ผู้รับที่เลือก: {staff.find(person => String(person.staff_directory_id) === form.recipient_staff_directory_id)?.full_name ?? ''}</span><button type="button" onClick={() => { setForm({ ...form, recipient_staff_directory_id: '' }); setStaffSearch('') }}>เปลี่ยนผู้รับ</button></div> : staffSearch.trim().length > 0 && <div className="staff-search-results">{selectableStaff.slice(0, 10).map(person => <button type="button" key={person.staff_directory_id} onClick={() => { setForm({ ...form, recipient_staff_directory_id: String(person.staff_directory_id) }); setStaffSearch(person.full_name) }}><strong>{person.full_name}</strong><small>{person.position ?? 'ไม่ระบุตำแหน่ง'} · {person.unit_name ?? 'ไม่ระบุหน่วยงาน'}</small></button>)}{selectableStaff.length === 0 && <p className="muted">ไม่พบรายชื่อที่ตรงกัน หรือบุคลากรยังไม่มีบัญชีผู้ใช้ในระบบ</p>}</div>}
                    <input type="hidden" value={form.recipient_staff_directory_id} required />
                  </div>
                  <div className="form-section">
                    <h4>เงื่อนไขการทดแทนเวร</h4>
                    <div className="choice-row"><label className="radio-label"><input type="radio" checked={!form.replacement_required} onChange={() => setForm({ ...form, replacement_required: false, replacement_date: '' })} /> ไม่ต้องทดแทน</label><label className="radio-label"><input type="radio" checked={form.replacement_required} onChange={() => setForm({ ...form, replacement_required: true })} /> ต้องทดแทน</label></div>
                    {form.replacement_required && <div className="form-grid replacement-grid"><label>วันที่ทดแทน<input type="date" value={form.replacement_date} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setForm({ ...form, replacement_date: event.target.value })} required /></label><label>ช่วงเวรที่ทดแทน<select value={form.replacement_period} onChange={event => setForm({ ...form, replacement_period: event.target.value })}><option value="morning">เช้า</option><option value="afternoon">บ่าย</option><option value="night">ดึก</option></select></label></div>}
                  </div>
                  <label>หมายเหตุ <span className="optional">(ไม่บังคับ)</span><textarea rows={3} value={form.requester_note} onChange={event => setForm({ ...form, requester_note: event.target.value })} placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)" /></label>
                  {formError && <p className="form-error">{formError}</p>}
                  <div className="form-actions"><button className="primary-button" disabled={formBusy} type="submit">{formBusy ? 'กำลังบันทึก…' : 'บันทึกและส่งคำขอ'}</button></div>
                </form>
              </section>
            )}

            {activePage === 'รายการคำขอของฉัน' && <section className="content-panel"><div className="panel-heading"><div><span className="section-kicker">MY REQUESTS</span><h3>รายการคำขอของฉัน</h3></div><span className="muted">{filteredMine.length} / {myRequests.length} รายการ</span></div><div className="date-filter"><label>ตั้งแต่วันที่<input type="date" value={mineFrom} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setMineFrom(event.target.value)} /></label><label>ถึงวันที่<input type="date" value={mineTo} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setMineTo(event.target.value)} /></label><button type="button" onClick={() => { setMineFrom(''); setMineTo('') }}>ล้างตัวกรอง</button></div>{filteredMine.length ? requestTable(filteredMine, 'mine') : <div className="empty-state">ไม่พบรายการในช่วงวันที่ที่เลือก</div>}</section>}

            {activePage === 'รายการที่มอบหมายให้ฉัน' && <section className="content-panel"><div className="panel-heading"><div><span className="section-kicker">ASSIGNED TO ME</span><h3>รายการที่มอบหมายให้ฉัน</h3></div><span className="muted">{filteredReceived.length} / {receivedRequests.length} รายการ · ค้างรับ {pendingReceivedCount}</span></div><div className="date-filter"><label>ตั้งแต่วันที่<input type="date" value={receivedFrom} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setReceivedFrom(event.target.value)} /></label><label>ถึงวันที่<input type="date" value={receivedTo} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => setReceivedTo(event.target.value)} /></label><button type="button" onClick={() => { setReceivedFrom(''); setReceivedTo('') }}>ล้างตัวกรอง</button></div>{filteredReceived.length ? requestTable(filteredReceived, 'received') : <div className="empty-state">ไม่พบรายการในช่วงวันที่ที่เลือก</div>}</section>}

            {activePage === 'อนุมัติคำขอ' && (isCentralAdmin || isReferApprovalUser || ['หัวหน้างาน', 'หัวหน้ากลุ่มงาน', 'หัวหน้าพยาบาล', 'รักษาการหัวหน้าพยาบาล'].includes(staff.find(person => person.staff_directory_id === profile?.staff_directory_id)?.org_role ?? '')) ? <section className="content-panel"><div className="panel-heading"><div><span className="section-kicker">APPROVAL QUEUE</span><h3>รายการรออนุมัติ</h3><p>แสดงเฉพาะคำขอที่อยู่ในขั้นตอนและขอบเขตการอนุมัติของคุณ</p></div><span className="muted">{pendingApprovals.length} รายการ</span></div><div className="date-filter"><label>ตั้งแต่วันที่<input type="date" value={approvalFrom} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => { setApprovalFrom(event.target.value); setSelectedApprovalIds([]) }} /></label><label>ถึงวันที่<input type="date" value={approvalTo} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onChange={event => { setApprovalTo(event.target.value); setSelectedApprovalIds([]) }} /></label><button type="button" onClick={() => { setApprovalFrom(''); setApprovalTo(''); setSelectedApprovalIds([]) }}>ล้างตัวกรอง</button></div>{filteredApprovals.length > 0 && <div className="approval-bulk-toolbar"><label><input type="checkbox" checked={filteredApprovals.length > 0 && filteredApprovals.every(request => selectedApprovalIds.includes(request.id))} onChange={event => setSelectedApprovalIds(event.target.checked ? filteredApprovals.map(request => request.id) : [])} /> เลือกทั้งหมดในรายการที่แสดง</label><span>เลือกแล้ว {filteredApprovals.filter(request => selectedApprovalIds.includes(request.id)).length} / {filteredApprovals.length} รายการ</span><button className="primary-button" type="button" disabled={bulkApprovalBusy || !filteredApprovals.some(request => selectedApprovalIds.includes(request.id))} onClick={approveSelectedRequests}>{bulkApprovalBusy ? 'กำลังอนุมัติ…' : <><CheckCircle2 size={15}/> อนุมัติรายการที่เลือก</>}</button><button className="secondary-button" type="button" disabled={bulkApprovalBusy || selectedApprovalIds.length === 0} onClick={() => setSelectedApprovalIds([])}>ยกเลิกการเลือก</button></div>}{filteredApprovals.length ? requestTable(filteredApprovals, 'approval') : <div className="empty-state">ไม่พบรายการรออนุมัติในช่วงวันที่ที่เลือก</div>}</section> : activePage === 'อนุมัติคำขอ' ? <section className="content-panel approval-restricted"><div className="restricted-icon"><ShieldCheck size={28}/></div><h3>เมนูนี้สำหรับผู้มีสิทธิ์อนุมัติคำขอเท่านั้น</h3><p>บัญชีผู้ใช้งานทั่วไปไม่สามารถเข้าถึงรายการอนุมัติได้</p></section> : null}

            {activePage === 'สืบค้นประวัติการแลกเวร' && canBrowseHistory && (
              <section className="content-panel history-search-screen">
                <div className="panel-heading"><div><span className="section-kicker">SHIFT EXCHANGE AUDIT</span><h3>สืบค้นประวัติคำขอแลกเปลี่ยนเวร</h3><p>ค้นดูประวัติคำขอตามสิทธิ์ของบัญชี พร้อมกรองประเภทเวรและรายละเอียดผู้รับ/ผู้อนุมัติ</p></div><span className="muted">{historyRequests.length.toLocaleString('en-US')} รายการ</span></div>
                <div className="history-filter-grid">
                  <label>กลุ่มงาน<select value={historyGroup} onChange={event => { setHistoryGroup(event.target.value); setHistoryUnit(''); setHistoryStaffId('') }}><option value="">ทุกกลุ่มงาน</option>{historyGroupOptions.map(group => <option key={group} value={group}>{group}</option>)}</select></label>
                  <label>หน่วยงาน<select value={historyUnit} onChange={event => { setHistoryUnit(event.target.value); setHistoryStaffId('') }}><option value="">ทุกหน่วยงาน</option>{historyUnitOptions.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
                  <label>บุคลากรผู้ขอ<select value={historyStaffId} onChange={event => setHistoryStaffId(event.target.value)}><option value="">ทุกคน</option>{historyStaffOptions.map(person => <option key={person.staff_directory_id} value={person.staff_directory_id}>{person.full_name}</option>)}</select></label>
                  <label>ประเภทเวร<select value={historyRequestType} onChange={event => setHistoryRequestType(event.target.value)}><option value="">ทุกประเภทเวร</option>{Object.entries(typeLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <div className="history-status-field"><span className="history-filter-caption">สถานะคำขอ</span><details className="history-status-dropdown"><summary><span>{historyStatuses.length ? `เลือกแล้ว ${historyStatuses.length} สถานะ` : 'ทุกสถานะ'}</span><ChevronRight size={16}/></summary><div className="history-status-menu"><div className="history-status-menu-head"><strong>เลือกสถานะคำขอ</strong><button type="button" onClick={() => setHistoryStatuses([])}>ล้างการเลือก</button></div>{Object.entries(statusLabels).map(([value,label]) => <label className="history-status-option" key={value}><input type="checkbox" checked={historyStatuses.includes(value)} onChange={event => setHistoryStatuses(current => event.target.checked ? [...current, value] : current.filter(status => status !== value))}/><span>{label}</span></label>)}</div></details></div>
                  <label>ตั้งแต่วันที่<input type="date" value={historyFrom} onChange={event => setHistoryFrom(event.target.value)} /></label>
                  <label>ถึงวันที่<input type="date" value={historyTo} onChange={event => setHistoryTo(event.target.value)} /></label>
                  <label className="history-keyword">ค้นหาชื่อ/หมายเหตุ/เลขที่หนังสือ<input value={historySearch} onChange={event => setHistorySearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void loadHistoryRequests() }} placeholder="พิมพ์คำค้นหา" /></label>
                </div>
                <p className="history-result-note">ค้นหาครอบคลุมทุกหน่วยงาน แสดงผลสูงสุด 5,000 รายการต่อการค้นหา · ไฟล์ CSV รองรับการเปิดด้วย Microsoft Excel</p>
                <div className="history-toolbar">
                  <button className="primary-button" type="button" disabled={historyLoading} onClick={loadHistoryRequests}>{historyLoading ? <RefreshCw size={15} className="spin" /> : <Search size={15}/>} ค้นหาประวัติ</button>
                  <button className="secondary-button" type="button" onClick={async () => { setHistoryGroup(''); setHistoryUnit(''); setHistoryStaffId(''); setHistoryFrom(''); setHistoryTo(''); setHistoryStatuses([]); setHistoryRequestType(''); setHistorySearch(''); if (!supabase) return; setHistoryLoading(true); const {data,error}=await supabase.rpc('get_shift_exchange_history_search',{p_group_name:null,p_unit_name:null,p_staff_directory_id:null,p_date_from:null,p_date_to:null,p_status:null,p_search:null,p_limit:5000,p_request_type:null}); if(error){setHistoryError(error.message);setHistoryRequests([])}else{setHistoryError('');setHistoryRequests((data??[]) as ShiftRequest[])} setHistoryLoading(false) }}>ล้างตัวกรอง</button>
                  <button className="secondary-button" type="button" disabled={!historyRequests.length} onClick={exportHistoryToExcel}><Download size={15}/> ส่งออก Excel (CSV)</button>
                </div>
                {historyError && <div className="notice warning"><p>{historyError}</p></div>}
                {historyLoading ? <div className="loading-line"><span className="spinner"/> กำลังค้นหาประวัติคำขอ…</div> : historyRequests.length ? (
                  <div className="request-table-wrap history-table-wrap"><table className="request-table history-table">
                    <thead><tr><th>วันที่ขอแลกเวร</th><th>กลุ่มงาน / หน่วยงาน</th><th>ผู้ขอ</th><th>ผู้รับเปลี่ยนเวร</th><th>ประเภทเวร</th><th>สถานะ</th><th>รายละเอียด</th></tr></thead>
                    <tbody>{historyRequests.map(request => <tr key={request.id} onClick={() => setSelectedRequest({ request, mode: 'history' })} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter') setSelectedRequest({ request, mode: 'history' }) }}>
                      <td><strong>{thaiDate(request.shift_date)}</strong></td><td>{request.group_name ?? '—'}<small>{request.requester_unit_name}</small></td><td>{request.requester_name}</td><td>{request.recipient_name}</td>
                      <td>{typeLabels[request.request_type] ?? request.request_type}<small>เวร{periodLabels[request.shift_period] ?? request.shift_period}</small></td>
                      <td><span className={`status-badge ${statusClass(request.status)}`}>{statusLabels[request.status] ?? request.status}</span></td>
                      <td><button className="table-detail-button" type="button" onClick={event => { event.stopPropagation(); setSelectedRequest({ request, mode: 'history' }) }}>ดูรายละเอียด</button></td>
                    </tr>)}</tbody>
                  </table></div>
                ) : <div className="empty-state">ไม่พบประวัติคำขอที่ตรงกับเงื่อนไข</div>}
              </section>
            )}

            {activePage === 'จัดการผู้ใช้' && isCentralAdmin && (
              <section className="content-panel user-management-screen">
                <div className="panel-heading">
                  <div><span className="section-kicker">CENTRAL ADMINISTRATION</span><h3>จัดการบัญชีผู้ใช้งาน</h3><p>เพิ่มบัญชีให้บุคลากรที่ยังไม่มีบัญชี และแก้ไขชื่อแสดง ชื่อผู้ใช้ หรือกำหนดรหัสผ่านใหม่</p></div>
                  <button className="secondary-button" type="button" onClick={() => void loadManagedUsers()} disabled={managedUsersLoading}><RefreshCw size={15} className={managedUsersLoading ? 'spin' : ''}/> รีเฟรชรายชื่อ</button>
                </div>
                <div className="user-management-stats">
                  <div><span>บุคลากรปฏิบัติงาน</span><strong>{managedUsers.length}</strong></div>
                  <div><span>มีบัญชีแล้ว</span><strong>{managedUsers.filter(person => person.has_account).length}</strong></div>
                  <div><span>ยังไม่มีบัญชี</span><strong>{unregisteredStaff.length}</strong></div>
                </div>
                <div className="user-management-create">
                  <div className="user-management-section-title"><div><UserPlus size={18}/><strong>เพิ่มผู้ใช้งาน</strong></div><span>เลือกจากทะเบียนบุคลากรที่ยังไม่มีบัญชี</span></div>
                  <form className="request-form" onSubmit={createManagedUser}>
                    <div className="form-grid">
                      <label className="user-staff-select">บุคลากร
                        <select value={newUserStaffId} onChange={event => setNewUserStaffId(event.target.value)} required>
                          <option value="">เลือกบุคลากร</option>
                          {unregisteredStaff.map(person => <option key={person.staff_directory_id} value={person.staff_directory_id}>{person.full_name} · {person.unit_name || person.nursing_group || 'ไม่ระบุหน่วยงาน'}</option>)}
                        </select>
                      </label>
                      <label>ชื่อผู้ใช้<input value={newUsername} onChange={event => setNewUsername(event.target.value)} autoComplete="off" placeholder="เช่น nurse001" minLength={3} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}" required /></label>
                      <label>รหัสผ่านเริ่มต้น<input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" minLength={6} maxLength={72} placeholder="อย่างน้อย 6 ตัวอักษร" required /></label>
                    </div>
                    <p className="user-management-hint">ระบบจะเชื่อมบัญชีกับทะเบียนบุคลากรและกำหนดสิทธิ์ตามตำแหน่ง/บทบาทในทะเบียนโดยอัตโนมัติ</p>
                    <div className="form-actions"><button className="primary-button" type="submit" disabled={newUserBusy || unregisteredStaff.length === 0}>{newUserBusy ? 'กำลังสร้างบัญชี…' : <><UserPlus size={15}/> เพิ่มบัญชีผู้ใช้งาน</>}</button></div>
                  </form>
                </div>
                <div className="user-management-list">
                  <div className="user-management-section-title"><div><Users size={18}/><strong>รายชื่อบุคลากรและบัญชี</strong></div><span>{filteredManagedUsers.length} รายการ</span></div>
                  <div className="user-management-toolbar">
                    <label>ค้นหา<input value={managedUsersSearch} onChange={event => setManagedUsersSearch(event.target.value)} placeholder="ค้นหาชื่อ ชื่อผู้ใช้ หรือหน่วยงาน"/></label>
                    <label>สถานะบัญชี<select value={managedUsersFilter} onChange={event => setManagedUsersFilter(event.target.value)}><option value="all">ทั้งหมด</option><option value="with">มีบัญชีแล้ว</option><option value="without">ยังไม่มีบัญชี</option></select></label>
                  </div>
                  {managedUsersError && <div className="notice warning"><p>{managedUsersError}</p></div>}
                  {managedUsersLoading ? <div className="loading-line"><span className="spinner"/> กำลังโหลดรายชื่อผู้ใช้งาน…</div> : filteredManagedUsers.length ? (
                    <div className="request-table-wrap user-management-table-wrap"><table className="request-table user-management-table">
                      <thead><tr><th>บุคลากร</th><th>หน่วยงาน</th><th>ชื่อผู้ใช้</th><th>สถานะ</th><th>จัดการ</th></tr></thead>
                      <tbody>{filteredManagedUsers.map(person => <tr key={person.staff_directory_id}>
                        <td><strong>{person.display_name || person.full_name}</strong><small>{person.position || person.org_role || '—'}</small></td>
                        <td>{person.unit_name || '—'}<small>{person.nursing_group || ''}</small></td>
                        <td>{person.username || '—'}</td>
                        <td><span className={person.has_account ? 'status-badge status-approved' : 'status-badge status-pending'}>{person.has_account ? 'มีบัญชีแล้ว' : 'ยังไม่มีบัญชี'}</span></td>
                        <td>{person.has_account ? <button className="table-detail-button" type="button" onClick={() => openManagedUserEditor(person)}><Pencil size={14}/> แก้ไข</button> : <button className="table-detail-button" type="button" onClick={() => { setNewUserStaffId(String(person.staff_directory_id)); setManagedUsersError('') }}><UserPlus size={14}/> เพิ่มบัญชี</button>}</td>
                      </tr>)}</tbody>
                    </table></div>
                  ) : <div className="empty-state">ไม่พบรายชื่อที่ตรงกับเงื่อนไข</div>}
                </div>
              </section>
            )}
            {activePage === 'จัดการผู้ใช้' && !isCentralAdmin && <section className="content-panel approval-restricted"><h3>ไม่มีสิทธิ์เข้าถึง</h3><p>เมนูนี้สงวนสิทธิ์เฉพาะแอดมิน 11450</p></section>}

            {activePage === 'รายงานประจำเดือน' && (
              <section className="content-panel monthly-report-screen">
                <div className="panel-heading report-screen-heading">
                  <div><span className="section-kicker">MONTHLY REPORT</span><h3>รายงานประจำเดือน</h3><p>แสดงเฉพาะคำขอของคุณที่อนุมัติครบทุกขั้นตอน โดยอ้างอิงเดือนจากวันที่ขอแลกเวร</p></div>
                  <div className="report-toolbar">
                    <label>เลือกเดือน<input type="month" value={reportMonth} onChange={event => { setReportMonth(event.target.value); setMemoSnapshotOverride(null) }} /></label>
                    <button className="primary-button" type="button" disabled={monthlyApprovedRequests.length === 0 || !canPrintMemo || memoSaveBusy} onClick={saveAndPrintMemo}>{memoSaveBusy ? <RefreshCw size={16} className="spin" /> : <FileText size={16} />} {memoSaveBusy ? "กำลังบันทึก..." : "บันทึกประวัติและพิมพ์"}</button>
                  </div>
                </div>
                <div className="report-document-fields">
                  <label>เลขที่หนังสือบันทึกข้อความ<input value={memoDocumentNumber} onChange={event => setMemoDocumentNumber(event.target.value)} placeholder="สน 0033.305....../...." /><a href="https://itnurse-swdcph.github.io/e-office/" target="_blank" rel="noreferrer">ขอเลขหนังสือผ่านระบบ E-office</a></label>
                  <label>วันที่บันทึกข้อความ<input type="date" value={memoDocumentDate} onChange={event => setMemoDocumentDate(event.target.value)} /></label>
                  <label><span className="field-title">เลขที่คำสั่งตารางเวรประจำเดือน <span className="optional">(ไม่บังคับ)</span></span><input value={orderDocumentNumber} onChange={event => setOrderDocumentNumber(event.target.value)} placeholder="เช่น 123/2569" /></label>
                  <label><span className="field-title">วันที่คำสั่งตารางเวร <span className="optional">(ไม่บังคับ)</span></span><input type="date" value={orderDocumentDate} onChange={event => setOrderDocumentDate(event.target.value)} /></label>
                  {!memoNumberHasSequence || !memoDocumentDate ? <p>กรุณากรอกเลขที่และวันที่ของบันทึกข้อความก่อนพิมพ์ หรือขอเลขที่ผ่านระบบ E-office</p> : !orderReferenceIsComplete ? <p>หากกรอกเลขที่คำสั่งตารางเวร ต้องกรอกวันที่คำสั่งด้วย</p> : null}
                </div>
                <div className="memo-history-panel">
                  <div className="memo-history-heading"><strong>ประวัติเอกสารที่บันทึกไว้</strong><span>เลือกพิมพ์ซ้ำได้โดยใช้เลขที่เดิม</span></div>
                  {memoHistoryError && <p className="memo-history-error">{memoHistoryError}</p>}
                  {memoHistory.filter(item => item.report_month.slice(0, 7) === reportMonth).length === 0 ? (
                    <p className="memo-history-empty">ยังไม่มีประวัติเอกสารของเดือนนี้</p>
                  ) : (
                    <div className="memo-history-list">
                      {memoHistory.filter(item => item.report_month.slice(0, 7) === reportMonth).map(item => (
                        <div className="memo-history-item" key={item.id}>
                          <div><strong>{item.document_number}</strong><span>วันที่ {thaiDate(item.document_date)} · บันทึกเมื่อ {new Date(item.created_at).toLocaleString('th-TH-u-nu-latn')}</span></div>
                          <button type="button" onClick={() => reprintMemoHistory(item)}><FileText size={14}/> พิมพ์ซ้ำ</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="report-summary">
                  <div><span>เดือนรายงาน</span><strong>{reportMonthLabel}</strong></div>
                  <div><span>ผู้จัดทำรายงาน</span><strong>{profile?.full_name ?? '—'}</strong></div>
                  <div><span>รายการอนุมัติครบแล้ว</span><strong>{monthlyApprovedRequests.length} รายการ</strong></div>
                </div>
                {monthlyApprovedRequests.length === 0 ? (
                  <div className="empty-state">ไม่พบรายการแลกเวรที่อนุมัติครบแล้วในเดือน{reportMonthLabel}</div>
                ) : (
                  <div className="request-table-wrap monthly-report-preview">
                    <table className="request-table">
                      <thead><tr><th>วันที่ขอแลกเวร</th><th>ประเภทเวร</th><th>ช่วงเวร</th><th>ผู้รับเปลี่ยนเวร</th><th>เงื่อนไขการทดแทน</th><th>ความเห็นผู้อนุมัติ</th></tr></thead>
                      <tbody>{monthlyApprovedRequests.map(request => (
                        <tr key={request.id}>
                          <td><strong>{thaiDate(request.shift_date)}</strong></td>
                          <td>{typeLabels[request.request_type] ?? request.request_type}</td>
                          <td>{periodLabels[request.shift_period] ?? request.shift_period}</td>
                          <td>{request.recipient_name}</td>
                          <td>{request.replacement_required ? `ทดแทนวันที่ ${thaiDate(request.replacement_date)} เวร${periodLabels[request.replacement_period ?? ''] ?? request.replacement_period ?? ''}` : 'ไม่ต้องทดแทน'}</td>
                          <td>{(request.approvals ?? []).filter(item => item.decision === 'approved').map(item => `${item.approver_name} (${item.approver_org_role ?? (item.step_code === 'unit_head' ? 'หัวหน้างาน' : 'หัวหน้าพยาบาล')})`).join(' / ') || 'อนุมัติตามขั้นตอนที่กำหนด'}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                <div className="print-report">
                  <div className="memo-letterhead">
                    <img src="https://raw.githubusercontent.com/itnurse-swdcph/p4pcal/main/app/public/garuda-emblem.png" alt="" className="memo-garuda" />
                    <h1>บันทึกข้อความ</h1>
                  </div>
                  <div className="memo-line memo-official-line"><strong>ส่วนราชการ</strong><span className="memo-line-value">{printOfficeLine}</span></div>
                  <div className="memo-number">
                    <div className="memo-line"><strong>ที่</strong><span className="memo-line-value">{toThaiDigits(memoDocumentNumber)}</span></div>
                    <div className="memo-line"><strong>วันที่</strong><span className="memo-line-value">{thaiDateFull(memoDocumentDate)}</span></div>
                  </div>
                  <div className="memo-line memo-subject"><strong>เรื่อง</strong><span className="memo-line-value">ขอเปลี่ยนแปลงการมอบหมายการปฏิบัติงาน (เปลี่ยนเวร)</span></div>
                  <p className="memo-to"><strong>เรียน</strong> หัวหน้าพยาบาล</p>
                  <p className="memo-intro">ข้าพเจ้า {printProfileName} ตำแหน่ง {printReportStaff?.position ?? '................................'} {printBodyOfficeLine} ได้รับมอบหมายให้ปฏิบัติงานตามคำสั่งโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน {printOrderText} มีความประสงค์ขอเปลี่ยนแปลงการมอบหมายการปฏิบัติงาน ดังนี้</p>
                  <table className="memo-table">
                    <thead><tr><th>วันเดือนปีที่ได้รับมอบหมาย</th><th>ประเภทเวร / ผลัด</th><th>ผู้รับมอบหมายงานแทน</th><th>เงื่อนไขการรับมอบงาน</th><th>ความเห็นผู้อนุมัติ</th><th>ความเห็นหัวหน้าพยาบาล</th></tr></thead>
                    <tbody>{printRequests.map(request => {
                      const unitApproval = (request.approvals ?? []).find(item => item.step_code === 'refer_head') ?? (request.approvals ?? []).find(item => item.step_code === 'unit_head')
                      const nursingApproval = (request.approvals ?? []).find(item => item.step_code === 'nursing_head')
                      const recipientStaff = printStaff.find(person => person.staff_directory_id === request.recipient_staff_directory_id)
                        || printStaff.find(person => person.full_name.trim() === request.recipient_name.trim())
                      const memoPosition = (value: string | null | undefined) => {
                        const position = String(value ?? '').trim()
                        return ['พยาบาลวิชาชีพ', 'พยาบาลวิชาชีพชำนาญการ', 'พยาบาลวิชาชีพชำนาญการพิเศษ'].includes(position) ? position : ''
                      }
                      const opinion = (item: Approval | undefined) => {
                        if (!item) return '—'
                        const approverStaff = printStaff.find(person => person.full_name.trim() === item.approver_name.trim())
                        const position = memoPosition(approverStaff?.position)
                        return <>{item.comment || (item.decision === 'skipped' ? 'ข้ามขั้นตอนการอนุมัติ' : 'เห็นควรอนุญาต')}<br /><span className="memo-approver">{item.approver_name}</span>{position ? <><br />{position}</> : null}{item.acted_at ? <><br />ลงวันที่ {thaiDateShort(item.acted_at)}</> : null}</>
                      }
                      const condition = request.replacement_required
                        ? <><span>□ ไม่ทดแทน</span><br /><span>✓ ทดแทนในวันที่ {thaiDateShort(request.replacement_date)} เวร{periodLabels[request.replacement_period ?? ''] ?? request.replacement_period ?? ''}</span></>
                        : <><span>✓ ไม่ทดแทน</span><br /><span>□ ทดแทนในวันที่ .................... เวร....................</span></>
                      return <tr key={request.id}>
                        <td>{thaiDateShort(request.shift_date)}</td>
                        <td>{typeLabels[request.request_type] ?? request.request_type}<br />เวร{periodLabels[request.shift_period] ?? request.shift_period}</td>
                        <td>{request.recipient_name}{memoPosition(recipientStaff?.position) ? <><br />{memoPosition(recipientStaff?.position)}</> : null}{request.recipient_acted_at ? <><br />ลงวันที่ {thaiDateShort(request.recipient_acted_at)}</> : null}</td>
                        <td>{condition}</td>
                        <td>{opinion(unitApproval)}</td>
                        <td>{opinion(nursingApproval)}</td>
                      </tr>
                    })}</tbody>
                  </table>
                  <p className="memo-closing">จึงเรียนมาเพื่อโปรดพิจารณา</p>
                  <div className="memo-signature"><div>ลงชื่อ ........................................................</div><div>({profile?.full_name ?? '........................................................'})</div><div>ตำแหน่ง {printReportStaff?.position ?? '........................................................'}</div></div>
                </div>
              </section>
            )}
          </>
        )}
        {shiftEditor && <div className="modal-backdrop" onClick={() => !shiftSaveBusy && setShiftEditor(null)}>
          <section className="request-detail-modal shift-editor-modal" role="dialog" aria-modal="true" aria-label="แก้ไขตารางเวร" onClick={event => event.stopPropagation()}>
            <div className="modal-heading"><div><span className="section-kicker">SHIFT ENTRY</span><h3>{shiftEditor.id ? 'แก้ไขเวร' : 'เพิ่มเวร'}</h3></div><button className="modal-close" type="button" disabled={shiftSaveBusy} onClick={() => setShiftEditor(null)} aria-label="ปิด"><X size={20}/></button></div>
            <form className="request-form" onSubmit={saveShiftEntry}>
              <div className="form-grid">
                <label>วันที่ปฏิบัติงาน<input type="date" value={shiftEditor.shift_date} onChange={event => setShiftEditor({ ...shiftEditor, shift_date: event.target.value })} required /></label>
                <label>ประเภทเวร<select value={shiftEditor.shift_type} onChange={event => setShiftEditor({ ...shiftEditor, shift_type: event.target.value as ShiftEditorState['shift_type'] })}><option value="unit">🏥 เวรหน่วยงาน</option><option value="refer">🚑 เวร Refer</option><option value="supervision">🩺 เวรตรวจการ</option></select></label>
                <label>ช่วงเวลาเวร<select value={shiftEditor.shift_period} onChange={event => setShiftEditor({ ...shiftEditor, shift_period: event.target.value as ShiftEditorState['shift_period'] })}><option value="morning">☀️ เช้า</option><option value="afternoon">🌤️ บ่าย</option><option value="night">🌙 ดึก</option></select></label>
                <label className="schedule-note-field">หมายเหตุ <span className="optional">(ไม่บังคับ)</span><input value={shiftEditor.note} onChange={event => setShiftEditor({ ...shiftEditor, note: event.target.value })} placeholder="รายละเอียดเพิ่มเติม" /></label>
              </div>
              {shiftSaveError && <p className="form-error">{shiftSaveError}</p>}
              <div className="form-actions schedule-editor-actions">
                {shiftEditor.id && <button className="small-danger" type="button" disabled={shiftSaveBusy} onClick={() => void deleteShiftEntry(shiftEditor.id!)}><Trash2 size={15}/> ลบเวร</button>}
                <button className="primary-button" type="submit" disabled={shiftSaveBusy}>{shiftSaveBusy ? 'กำลังบันทึก…' : shiftEditor.id ? <><Pencil size={15}/> บันทึกการแก้ไข</> : <><Plus size={15}/> เพิ่มเวร</>}</button>
              </div>
            </form>
          </section>
        </div>}
        {accountModalOpen && <div className="modal-backdrop" onClick={() => !accountBusy && setAccountModalOpen(false)}>
          <section className="request-detail-modal user-editor-modal account-manager-modal" role="dialog" aria-modal="true" aria-label="จัดการบัญชีของฉัน" onClick={event => event.stopPropagation()}>
            <div className="modal-heading"><div><span className="section-kicker">MY ACCOUNT</span><h3>จัดการบัญชี</h3></div><button className="modal-close" type="button" disabled={accountBusy} onClick={() => setAccountModalOpen(false)} aria-label="ปิด"><X size={20}/></button></div>
            <div className="user-editor-identity"><strong>{profile?.full_name || 'ผู้ใช้งาน'}</strong><span>แก้ไขได้เฉพาะบัญชีที่กำลังเข้าสู่ระบบอยู่เท่านั้น</span></div>
            {profile?.staff_directory_id != null && lineEnabled && <section className="account-line-settings">
              <div className="account-line-heading"><div><MessageCircle size={19}/><div><strong>การเชื่อมต่อ LINE OA</strong><small>รับการแจ้งเตือนคำขอแลกเวรและรายการรออนุมัติ</small></div></div>
                <span className={lineLinked ? 'status-badge status-approved' : 'status-badge status-pending'}>{lineStatusLoading ? 'กำลังตรวจสอบ' : lineLinked ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อมต่อ'}</span>
              </div>
              {lineLinked ? <div className="account-line-actions">
                <button type="button" className="secondary-button" onClick={() => void refreshLineConnection()} disabled={lineStatusLoading}><RefreshCw size={14}/> ตรวจสอบสถานะ</button>
                <button type="button" className="primary-button" onClick={() => void sendLineTestNotification()} disabled={lineTestBusy || lineStatusLoading}>{lineTestBusy ? 'กำลังส่ง…' : <><MessageCircle size={15}/> ส่งข้อความทดสอบ LINE</>}</button>
              </div> : <div className="account-line-actions">
                <a className="secondary-button" href="https://lin.ee/8pf6yNT" target="_blank" rel="noreferrer">เพิ่มเพื่อน LINE OA</a>
                {!lineCode ? <button type="button" className="primary-button" onClick={() => void startLineConnect()} disabled={lineConnectBusy || lineStatusLoading}>{lineConnectBusy ? 'กำลังสร้างรหัส…' : 'สร้างรหัสเชื่อมต่อ LINE'}</button> : <div className="account-line-code"><strong>LINK {lineCode}</strong><button type="button" className="secondary-button" onClick={() => {
                  void navigator.clipboard.writeText(`LINK ${lineCode}`).then(() => setLineCopied(true)).catch(() => setLineConnectError('ไม่สามารถคัดลอกข้อความได้ กรุณาคัดลอกข้อความด้วยตนเอง'))
                }}>{lineCopied ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ'}</button><span>คัดลอกข้อความนี้แล้วส่งในแชต LINE OA ภายใน 10 นาที</span><a href="https://lin.ee/8pf6yNT" target="_blank" rel="noreferrer">เปิด LINE OA</a></div>}
              </div>}
              {lineTestResult && <p className={lineTestResult.includes('สำเร็จ') ? 'account-line-feedback success' : 'account-line-feedback error'}>{lineTestResult}</p>}
              {lineConnectError && <p className="account-line-feedback error">{lineConnectError}</p>}
            </section>}
            <form className="request-form" onSubmit={saveOwnAccount}>
              <label>ชื่อผู้ใช้ใหม่<input value={accountUsername} onChange={event => setAccountUsername(event.target.value)} autoComplete="username" minLength={3} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}" required /></label>
              <label>รหัสผ่านปัจจุบัน <span className="optional">(ใช้ยืนยันตัวตน)</span><input type="password" value={accountCurrentPassword} onChange={event => setAccountCurrentPassword(event.target.value)} autoComplete="current-password" maxLength={72} placeholder="กรอกรหัสผ่านปัจจุบัน" required /></label>
              <label>รหัสผ่านใหม่ <span className="optional">(เว้นว่างหากไม่ต้องการเปลี่ยน)</span><input type="password" value={accountNewPassword} onChange={event => setAccountNewPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={72} placeholder="อย่างน้อย 8 ตัวอักษร" /></label>
              <p className="user-management-hint"><KeyRound size={14}/> ต้องยืนยันด้วยรหัสผ่านปัจจุบันทุกครั้ง และระบบจะไม่แสดงหรือเก็บรหัสผ่านเป็นข้อความปกติ</p>
              {accountError && <p className="form-error">{accountError}</p>}
              {accountSuccess && <div className="notice success"><p>{accountSuccess} หากเปลี่ยนชื่อผู้ใช้แล้ว ครั้งถัดไปให้เข้าสู่ระบบด้วยชื่อผู้ใช้ใหม่</p></div>}
              <div className="form-actions"><button className="primary-button" type="submit" disabled={accountBusy}>{accountBusy ? 'กำลังบันทึก…' : <><Save size={15}/> บันทึกบัญชี</>}</button></div>
            </form>
          </section>
        </div>}
        {editingManagedUser && <div className="modal-backdrop" onClick={() => !editUserBusy && setEditingManagedUser(null)}>
          <section className="request-detail-modal user-editor-modal" role="dialog" aria-modal="true" aria-label="แก้ไขบัญชีผู้ใช้งาน" onClick={event => event.stopPropagation()}>
            <div className="modal-heading"><div><span className="section-kicker">EDIT USER ACCOUNT</span><h3>แก้ไขบัญชีผู้ใช้งาน</h3></div><button className="modal-close" type="button" disabled={editUserBusy} onClick={() => setEditingManagedUser(null)} aria-label="ปิด"><X size={20}/></button></div>
            <div className="user-editor-identity"><strong>{editingManagedUser.full_name}</strong><span>{editingManagedUser.position || '—'} · {editingManagedUser.unit_name || editingManagedUser.nursing_group || 'ไม่ระบุหน่วยงาน'}</span><small>สิทธิ์ระบบ: {editingManagedUser.role === 'admin' ? 'ผู้ดูแลระบบ' : editingManagedUser.role === 'group_head' ? 'หัวหน้ากลุ่มงาน' : editingManagedUser.role === 'head' ? 'หัวหน้างาน' : 'บุคลากร'} (อ้างอิงจากทะเบียนบุคลากร)</small></div>
            <form className="request-form" onSubmit={saveManagedUser}>
              <label>ชื่อแสดงในระบบ<input value={editDisplayName} onChange={event => setEditDisplayName(event.target.value)} maxLength={150} required /></label>
              <label>ชื่อผู้ใช้<input value={editUsername} onChange={event => setEditUsername(event.target.value)} autoComplete="off" minLength={3} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}" required /></label>
              <label>ตั้งรหัสผ่านใหม่ <span className="optional">(เว้นว่างหากไม่ต้องการเปลี่ยน)</span><input type="password" value={editPassword} onChange={event => setEditPassword(event.target.value)} autoComplete="new-password" minLength={6} maxLength={72} placeholder="กรอกรหัสผ่านใหม่อย่างน้อย 6 ตัวอักษร" /></label>
              <p className="user-management-hint"><KeyRound size={14}/> ระบบไม่แสดงรหัสผ่านเดิม หากต้องการเปลี่ยนให้กำหนดรหัสผ่านใหม่เท่านั้น</p>
              {managedUsersError && <p className="form-error">{managedUsersError}</p>}
              <div className="form-actions"><button className="primary-button" type="submit" disabled={editUserBusy}>{editUserBusy ? 'กำลังบันทึก…' : <><Save size={15}/> บันทึกการแก้ไข</>}</button></div>
            </form>
          </section>
        </div>}
        {selectedRequest && <div className="modal-backdrop" onClick={() => setSelectedRequest(null)}>
  <section className="request-detail-modal" role="dialog" aria-modal="true" aria-label="รายละเอียดคำขอเปลี่ยนเวร" onClick={event => event.stopPropagation()}>
    <div className="modal-heading"><div><span className="section-kicker">REQUEST DETAILS</span><h3>รายละเอียดคำขอเปลี่ยนเวร</h3></div><button className="modal-close" type="button" onClick={() => setSelectedRequest(null)} aria-label="ปิด"><X size={20}/></button></div>
    {requestCard(selectedRequest.request, selectedRequest.mode)}
  </section>
</div>}
<footer className="page-footer">© 2026 Developed By Natnarinthorn | Nursing Informatics System</footer>
      </main>
    </div>
  )
}
