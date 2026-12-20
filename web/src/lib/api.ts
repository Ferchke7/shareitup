export interface NotifPrefs {
  invites: boolean
  tasks: boolean
  progress: boolean
  docs: boolean
  sound: boolean
}

export interface User {
  id: string
  username: string
  email: string
  name: string
  bio?: string
  timezone?: string
  avatar_color?: string
  avatar_url?: string
  notif_prefs?: NotifPrefs
  locale: 'en' | 'ru' | 'ko'
  totp_enabled: boolean
}

export interface LoginChallengeResponse {
  requires_2fa: true
  challenge_token: string
  email: string
}

export interface TOTPSetupResponse {
  secret: string
  formatted_secret: string
  otpauth_url: string
  issuer: string
  account: string
}

export interface Team {
  id: string
  slug: string
  name: string
  invite_code?: string
  allow_link_join?: boolean
  require_admin_2fa?: boolean
  members_can_create_tracks?: boolean
  member_count: number
  my_role: string
}

export interface TeamMember {
  user_id: string
  username?: string
  email: string
  name: string
  avatar_color?: string
  avatar_url?: string
  role: string
  totp_enabled: boolean
  joined_at: string
}

export interface TeamAuditLog {
  id: string
  team_id: string
  actor_id: string
  actor_name: string
  action: string
  target: string
  created_at: string
}

export interface TeamAdminSnapshot {
  team: Team
  members: TeamMember[]
  audit_logs: TeamAuditLog[]
  stats: {
    member_count: number
    admin_count: number
    totp_count: number
    track_count: number
    doc_count: number
  }
}

export interface Track {
  id: string
  team_id: string
  owner_id: string
  title: string
  description: string
  kind: 'together' | 'individual' | 'tasks'
  planning_unit: 'hours' | 'pages' | 'lectures' | 'problems'
  item_policy: string
  due_date: string
  status: string
  participant_count: number
  item_count: number
  my_progress: number
}

export interface BundleStep {
  label: string
  weight: number
  done: boolean
}

export interface TrackItem {
  id: string
  track_id: string
  group_name: string
  title: string
  description: string
  item_mode: 'shared_progress' | 'assigned_task'
  unit_size: number
  norm_hours: number
  priority: number
  difficulty: string
  task_status: 'todo' | 'in_progress' | 'in_review' | 'done' | string
  assignee_id: string
  assignee_name: string
  added_by_name: string
  depends_on: string[]
  planned_start?: string
  due_date?: string
  study_bundle: BundleStep[]
  my_percent: number
  team_percents: Record<string, number>
}

export interface TrackEvent {
  id: string
  track_id: string
  actor_id: string
  actor_name: string
  actor_avatar_url?: string
  category: 'track' | 'plan' | 'item' | 'progress' | 'member' | 'doc' | string
  action: string
  target_id?: string
  target_title?: string
  details?: string
  created_at: string
}

export interface NoteCategory {
  id: string
  team_id: string
  name: string
  color: string
  description: string
  created_by: string
  note_count: number
  created_at: string
}

export interface ProgressChange {
  id: string
  track_id: string
  item_id: string
  item_title: string
  user_id: string
  user_name: string
  from_percent: number
  to_percent: number
  actual_hours: number
  comment: string
  note_id?: string
  note_title?: string
  revision_num?: number
  created_at: string
}

export interface TrackSnapshot {
  track: Track
  my_role?: 'owner' | 'admin' | 'editor' | 'guest' | string
  participants: { user_id: string; username?: string; user_name: string; user_email: string; avatar_url?: string; role: string; overall: number }[]
  items: TrackItem[]
  history: ProgressChange[]
  events?: TrackEvent[]
}

export interface TrackInvite {
  id: string
  track_id: string
  track_title: string
  track_kind: string
  inviter_name: string
  invitee_email: string
  role?: string
  message: string
  status: string
  created_at: string
}

export interface PlanTemplateChapter {
  group_name: string
  title: string
  description?: string
  unit_size: number
  norm_hours: number
  priority: number
  sequential_prev: boolean
}

export interface PlanTemplate {
  id: string
  category: 'book' | 'course' | 'exam' | 'goal' | string
  title: string
  author_or_meta: string
  description: string
  planning_unit: 'pages' | 'lectures' | 'problems' | 'hours' | string
  total_units: number
  total_hours: number
  suggested_days: number
  chapters: PlanTemplateChapter[]
}

export interface ScheduleResult {
  track_id: string
  planning_unit?: string
  today: string
  due_date: string
  projected_finish: string
  weekly_hours: number
  required_weekly_hours?: number
  total_units?: number
  completed_units?: number
  today_available: number
  remaining_hours: number
  load_percent: number
  deficit_hours: number
  is_overloaded: boolean
  pace_factor: number
  wip_limit: number
  safety_buffer_pct: number
  quick_fixes: { kind: string; label: string; value: string }[]
  items: {
    item_id: string
    title: string
    group_name: string
    chapter_index?: number
    total_chapters?: number
    unit_size: number
    book_start_unit?: number
    book_end_unit?: number
    norm_hours: number
    priority?: number
    remaining_hours: number
    my_percent: number
    depends_on: string[]
    planned_start: string
    planned_end: string
    custom_start?: string
    custom_due?: string
    must_start_by: string
    buffer_days: number
    is_critical: boolean
    start_day_index: number
    end_day_index: number
    day_slices?: {
      date: string
      day_index: number
      hours: number
      from_unit: number
      to_unit: number
    }[]
  }[]
  todays_focus: {
    item_id: string
    title: string
    group_name?: string
    chapter_index?: number
    total_chapters?: number
    from_percent: number
    target_percent: number
    from_unit?: number
    target_unit?: number
    book_from_unit?: number
    book_target_unit?: number
    book_end_unit?: number
    unit_size?: number
    unit_name?: string
    hours_today: number
    is_critical: boolean
  }[]
  pace_board: {
    user_id: string
    user_name: string
    role: string
    overall_percent: number
    days_delta: number
    bucket: string
    current_item: string
    at_risk: boolean
  }[]
  bottleneck?: {
    item_id: string
    title: string
    stuck_count: number
    total_team: number
    avg_progress: number
  }
}

export interface CalendarSettings {
  weekly_hours: Record<string, number>
  wip_limit: number
  safety_buffer_pct: number
  pace_factor: number
  auto_replan: boolean
  days_off: { date: string; available_hours: number; reason: string }[]
}

export interface PlanningProfile {
  steady_pace_pct: number
  rhythm_14_days: number[]
  pace_factor: number
  optimal_wip: number
  unit_speeds: { unit: string; label: string; speed_value: string; units_per_hour: number; sample_count: number }[]
  weekly_rhythm: { day: string; planned: number; actual: number; hit_pct: number }[]
}

export interface Note {
  id: string
  team_id: string
  author_id: string
  author_name: string
  author_avatar_url?: string
  collection: string
  track_id?: string
  item_id?: string
  item_title?: string
  title: string
  markdown: string
  visibility: 'private' | 'track' | 'team'
  links: string[]
  backlinks?: { id: string; title: string; snippet: string }[]
  revision_count: number
  latest_rev_id?: string
  latest_rev_num: number
  last_commit_msg?: string
  last_added: number
  last_removed: number
  folder_id?: string
  folder_name?: string
  published_rev_num?: number
  published_topic?: string
  updated_at: string
}

export interface ProjectFolder {
  id: string
  team_id: string
  track_id: string
  name: string
  normalized_name: string
  note_count: number
  created_at: string
}

export interface NotePublication {
  id: string
  team_id: string
  note_id: string
  revision_id: string
  rev_num: number
  topic: string
  title: string
  markdown: string
  published_by: string
  published_by_name: string
  track_id?: string
  status: 'active' | 'revoked' | string
  published_at: string
  updated_at: string
}

export interface SearchResultItem {
  type: 'note' | 'publication' | 'folder' | 'task' | 'project'
  id: string
  title: string
  path: string
  snippet: string
  track_id?: string
  item_id?: string
  rev_num?: number
  updated_at: string
}

export interface NoteRevision {
  id: string
  note_id: string
  rev_num: number
  author_id: string
  author_name: string
  commit_message: string
  title: string
  markdown: string
  added_lines: number
  removed_lines: number
  progress_label?: string
  created_at: string
}

export interface DiffResult {
  from_rev: number
  to_rev: number
  added: number
  removed: number
  lines: { type: 'ctx' | 'add' | 'del'; old_num?: number; new_num?: number; text: string }[]
}

export interface AppNotification {
  id: string
  user_id: string
  user_email: string
  kind:
    | 'invite'
    | 'invite_accepted'
    | 'invite_declined'
    | 'item_added'
    | 'task_assigned'
    | 'task_updated'
    | 'progress'
    | 'doc_created'
    | 'doc_updated'
    | string
  title: string
  body: string
  actor_name: string
  track_id?: string
  item_id?: string
  note_id?: string
  invite_id?: string
  is_read: boolean
  created_at: string
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error(err.error || `HTTP ${res.status}`)
  }
  return res.json()
}

export const api = {
  me: () => req<User>('/api/v1/auth/me'),
  login: (login: string, password: string) =>
    req<User | LoginChallengeResponse>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ login, password }) }),
  login2FA: (challenge_token: string, code: string, trust_device = true) =>
    req<User>('/api/v1/auth/login/2fa', { method: 'POST', body: JSON.stringify({ challenge_token, code, trust_device }) }),
  signup: (username: string, name: string, password: string, locale: string) =>
    req<User>('/api/v1/auth/signup', { method: 'POST', body: JSON.stringify({ username, name, password, locale }) }),
  logout: () => req('/api/v1/auth/logout', { method: 'POST' }),
  setLocale: (locale: string) => req('/api/v1/auth/locale', { method: 'PATCH', body: JSON.stringify({ locale }) }),
  updateProfile: (patch: Record<string, unknown>) => req<User>('/api/v1/auth/profile', { method: 'PATCH', body: JSON.stringify(patch) }),
  uploadAvatar: (data_url: string) => req<User>('/api/v1/auth/avatar', { method: 'POST', body: JSON.stringify({ data_url }) }),
  deleteAvatar: () => req<User>('/api/v1/auth/avatar', { method: 'DELETE' }),
  changePassword: (current_password: string, new_password: string) =>
    req('/api/v1/auth/password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) }),
  deleteAccount: (password: string) =>
    req('/api/v1/auth/account', { method: 'DELETE', body: JSON.stringify({ password }) }),
  sessions: () => req<{ id: string; user_agent: string; ip: string; is_current?: boolean; created_at: string }[]>('/api/v1/auth/sessions'),
  revokeSession: (id: string) => req(`/api/v1/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => req('/api/v1/auth/sessions', { method: 'DELETE' }),

  setup2FA: () => req<TOTPSetupResponse>('/api/v1/auth/2fa/setup', { method: 'POST' }),
  confirm2FA: (code: string) =>
    req<{ totp_enabled: boolean; recovery_codes: string[] }>('/api/v1/auth/2fa/confirm', { method: 'POST', body: JSON.stringify({ code }) }),
  disable2FA: (password: string, code: string) =>
    req<{ totp_enabled: boolean }>('/api/v1/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password, code }) }),

  teams: () => req<Team[]>('/api/v1/teams'),
  createTeam: (name: string) => req<Team>('/api/v1/teams', { method: 'POST', body: JSON.stringify({ name }) }),
  teamAdmin: (teamId: string) => req<TeamAdminSnapshot>(`/api/v1/teams/${teamId}/admin`),
  updateTeam: (teamId: string, patch: Record<string, unknown>) =>
    req<Team>(`/api/v1/teams/${teamId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  resetInviteLink: (teamId: string) => req<{ invite_code: string }>(`/api/v1/teams/${teamId}/invite-link/reset`, { method: 'POST' }),
  joinTeam: (code: string) => req<Team>(`/api/v1/teams/join/${encodeURIComponent(code)}`, { method: 'POST' }),
  deleteTeam: (teamId: string) => req(`/api/v1/teams/${teamId}`, { method: 'DELETE' }),
  transferOwnership: (teamId: string, to_user_id: string) =>
    req(`/api/v1/teams/${teamId}/transfer`, { method: 'POST', body: JSON.stringify({ to_user_id }) }),
  members: (teamId: string) => req<TeamMember[]>(`/api/v1/teams/${teamId}/members`),
  addMember: (teamId: string, identifier: string, role: string) =>
    req<TeamMember>(`/api/v1/teams/${teamId}/members`, { method: 'POST', body: JSON.stringify({ identifier, role }) }),
  updateMemberRole: (teamId: string, userId: string, role: string) =>
    req(`/api/v1/teams/${teamId}/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  removeMember: (teamId: string, userId: string) =>
    req(`/api/v1/teams/${teamId}/members/${userId}`, { method: 'DELETE' }),

  tracks: (teamId: string) => req<Track[]>(`/api/v1/tracks?team_id=${teamId}`),
  createTrack: (payload: Record<string, unknown>) => req<Track>('/api/v1/tracks', { method: 'POST', body: JSON.stringify(payload) }),
  updateTrack: (trackId: string, payload: Record<string, unknown>) =>
    req<Track>(`/api/v1/tracks/${trackId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  trackSnapshot: (trackId: string) => req<TrackSnapshot>(`/api/v1/tracks/${trackId}`),
  trackEvents: (trackId: string, category = '') =>
    req<TrackEvent[]>(`/api/v1/tracks/${trackId}/events${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  createItem: (trackId: string, payload: Record<string, unknown>) =>
    req<TrackItem>(`/api/v1/tracks/${trackId}/items`, { method: 'POST', body: JSON.stringify(payload) }),
  importBlueprint: (trackId: string, chapters: PlanTemplateChapter[]) =>
    req<TrackItem[]>(`/api/v1/tracks/${trackId}/import`, { method: 'POST', body: JSON.stringify({ chapters }) }),
  patchItem: (trackId: string, itemId: string, payload: Record<string, unknown>) =>
    req(`/api/v1/tracks/${trackId}/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteItem: (trackId: string, itemId: string) =>
    req(`/api/v1/tracks/${trackId}/items/${itemId}`, { method: 'DELETE' }),
  updateProgress: (trackId: string, itemId: string, payload: Record<string, unknown>) =>
    req<ProgressChange>(`/api/v1/tracks/${trackId}/items/${itemId}/progress`, { method: 'POST', body: JSON.stringify(payload) }),
  claimTask: (trackId: string, itemId: string, status = 'in_progress') =>
    req(`/api/v1/tracks/${trackId}/items/${itemId}/claim`, { method: 'POST', body: JSON.stringify({ status }) }),
  inviteToTrack: (trackId: string, identifier: string, message: string, role = 'editor') =>
    req(`/api/v1/tracks/${trackId}/invites`, { method: 'POST', body: JSON.stringify({ identifier, message, role }) }),
  updateParticipantRole: (trackId: string, userId: string, role: string) =>
    req(`/api/v1/tracks/${trackId}/participants/${userId}`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  removeParticipant: (trackId: string, userId: string) =>
    req(`/api/v1/tracks/${trackId}/participants/${userId}`, { method: 'DELETE' }),
  invites: () => req<TrackInvite[]>('/api/v1/invites'),
  respondInvite: (inviteId: string, status: 'accepted' | 'declined') =>
    req<TrackInvite>(`/api/v1/invites/${inviteId}/respond`, { method: 'POST', body: JSON.stringify({ status }) }),
  activity: (teamId: string) => req<ProgressChange[]>(`/api/v1/activity?team_id=${teamId}`),
  notifications: () => req<AppNotification[]>('/api/v1/notifications'),
  markNotificationRead: (id: string) => req(`/api/v1/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () => req('/api/v1/notifications/read-all', { method: 'POST' }),

  schedule: (trackId: string) => req<ScheduleResult>(`/api/v1/aps/tracks/${trackId}/schedule`),
  templates: () => req<PlanTemplate[]>('/api/v1/aps/templates'),
  calendar: () => req<CalendarSettings>('/api/v1/aps/calendar'),
  saveCalendar: (cal: CalendarSettings) => req<CalendarSettings>('/api/v1/aps/calendar', { method: 'PUT', body: JSON.stringify(cal) }),
  profile: () => req<PlanningProfile>('/api/v1/aps/profile'),

  notes: (teamId: string, opts: { collection?: string; trackId?: string; itemId?: string; q?: string } = {}) => {
    const p = new URLSearchParams()
    if (teamId) p.set('team_id', teamId)
    if (opts.collection) p.set('collection', opts.collection)
    if (opts.trackId) p.set('track_id', opts.trackId)
    if (opts.itemId) p.set('item_id', opts.itemId)
    if (opts.q) p.set('q', opts.q)
    return req<Note[]>(`/api/v1/notes?${p.toString()}`)
  },
  getNote: (id: string) => req<Note>(`/api/v1/notes/${id}`),
  createNote: (payload: Record<string, unknown>) => req<Note>('/api/v1/notes', { method: 'POST', body: JSON.stringify(payload) }),
  updateNote: (id: string, payload: Record<string, unknown>, extra?: RequestInit) =>
    req<Note>(`/api/v1/notes/${id}`, { method: 'PUT', body: JSON.stringify(payload), ...extra }),
  deleteNote: (id: string) => req(`/api/v1/notes/${id}`, { method: 'DELETE' }),
  noteRevisions: (id: string) => req<NoteRevision[]>(`/api/v1/notes/${id}/revisions`),
  noteDiff: (id: string, fromRev?: number, toRev?: number) => {
    const p = new URLSearchParams()
    if (fromRev !== undefined) p.set('from', String(fromRev))
    if (toRev !== undefined) p.set('to', String(toRev))
    return req<DiffResult>(`/api/v1/notes/${id}/diff?${p.toString()}`)
  },
  restoreNote: (id: string, revNum: number) =>
    req<Note>(`/api/v1/notes/${id}/restore`, { method: 'POST', body: JSON.stringify({ rev_num: revNum }) }),
  categories: (teamId: string) => req<NoteCategory[]>(`/api/v1/categories?team_id=${encodeURIComponent(teamId)}`),
  createCategory: (payload: { team_id: string; name: string; color?: string; description?: string }) =>
    req<NoteCategory>('/api/v1/categories', { method: 'POST', body: JSON.stringify(payload) }),
  updateCategory: (id: string, payload: { name?: string; color?: string; description?: string }) =>
    req<NoteCategory>(`/api/v1/categories/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteCategory: (id: string) => req(`/api/v1/categories/${id}`, { method: 'DELETE' }),
  folders: (teamId: string, trackId: string) => {
    const p = new URLSearchParams()
    if (teamId) p.set('team_id', teamId)
    if (trackId) p.set('track_id', trackId)
    return req<ProjectFolder[]>(`/api/v1/folders?${p.toString()}`)
  },
  createFolder: (payload: { team_id: string; track_id: string; name: string }) =>
    req<ProjectFolder>('/api/v1/folders', { method: 'POST', body: JSON.stringify(payload) }),
  renameFolder: (id: string, name: string) =>
    req<ProjectFolder>(`/api/v1/folders/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteFolder: (id: string) =>
    req<{ deleted: boolean; affected_notes: number }>(`/api/v1/folders/${id}`, { method: 'DELETE' }),
  publications: (teamId: string, opts: { topic?: string; q?: string } = {}) => {
    const p = new URLSearchParams()
    if (teamId) p.set('team_id', teamId)
    if (opts.topic) p.set('topic', opts.topic)
    if (opts.q) p.set('q', opts.q)
    return req<NotePublication[]>(`/api/v1/publications?${p.toString()}`)
  },
  publishNote: (noteId: string, payload: { revision_id?: string; topic?: string }) =>
    req<NotePublication>(`/api/v1/notes/${noteId}/publish`, { method: 'POST', body: JSON.stringify(payload) }),
  revokePublication: (noteId: string) =>
    req<{ revoked: boolean }>(`/api/v1/notes/${noteId}/publish`, { method: 'DELETE' }),
  searchNotes: (
    opts: { teamId?: string; trackId?: string; q?: string; limit?: number; offset?: number },
    extra?: RequestInit,
  ) => {
    const p = new URLSearchParams()
    if (opts.teamId) p.set('team_id', opts.teamId)
    if (opts.trackId) p.set('track_id', opts.trackId)
    if (opts.q) p.set('q', opts.q)
    if (opts.limit) p.set('limit', String(opts.limit))
    if (opts.offset) p.set('offset', String(opts.offset))
    return req<{ results: SearchResultItem[]; offset: number; limit: number }>(`/api/v1/search?${p.toString()}`, extra)
  },
  graph: (teamId: string) => req<{ nodes: { id: string; label: string; collection: string }[]; edges: { source: string; target: string }[] }>(`/api/v1/graph?team_id=${teamId}`),
}
