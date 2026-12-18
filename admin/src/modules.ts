// Each admin module is described once. The generic screen renders the list, the
// create form and the row actions from this description. Permission checks happen on
// the server; the `roles` list here only controls what the navigation shows.
type Row = Record<string, unknown>;

export interface Field {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'datetime' | 'select' | 'textarea' | 'email';
  options?: { value: string; label: string }[];
  required?: boolean;
  /** Convert the input to the value the API expects. */
  parse?: (raw: string) => unknown;
  /** Load the choices from another list, keeping only rows that pass `where`. */
  optionsFrom?: { path: string; list: string; value: string; label: (row: Row) => string; where?: (row: Row) => boolean };
}

export interface Column {
  key: string;
  label: string;
  format?: (value: unknown, row: Record<string, unknown>) => string;
}

export interface Action {
  label: string;
  /** Path relative to the module path, with the row id appended. */
  path: (row: Record<string, unknown>) => string;
  body?: (row: Record<string, unknown>) => unknown;
  confirm?: string;
  /** Ask for a reason first (for revocations). */
  promptReason?: string;
  /** Ask for a value first, then send it. */
  prompt?: { label: string; default?: (row: Record<string, unknown>) => string; toBody: (value: string, row: Record<string, unknown>) => unknown };
  /** Only shown to these roles. The server enforces the same rule. */
  requiresRoles?: string[];
  method?: 'POST' | 'PUT';
  hideWhen?: (row: Record<string, unknown>) => boolean;
}

export interface ModuleConfig {
  id: string;
  title: string;
  path: string;
  listKey: string;
  roles: string[];
  columns: Column[];
  create?: { path: string; fields: Field[]; submitLabel: string; toBody?: (values: Record<string, unknown>) => unknown };
  actions?: Action[];
  /** Optional query string appended to the list request, e.g. ?status=pending. */
  listQuery?: string;
  /** Roles that may create, edit and act. Others see the list only. Defaults to every role in `roles`. */
  writeRoles?: string[];
  /** Adds an Edit button that reuses the create fields and saves with PUT. */
  edit?: boolean;
  /** Maps a list row into editable field values when API and form field names differ. */
  fromRow?: (row: Record<string, unknown>) => Record<string, string>;
  /** Adds a Files button: PDF attachments for each record. */
  attachments?: boolean;
  /** The files panel can create a report PDF from approved records. */
  generate?: boolean;
}

const when = (ts: unknown) => (typeof ts === 'number' ? new Date(ts * 1000).toLocaleDateString('en-IN') : '');
const rupees = (paise: unknown) => (typeof paise === 'number' ? `₹${(paise / 100).toLocaleString('en-IN')}` : '');

const reviewLabel = (v: unknown) =>
  ({ draft: 'Draft', submitted: 'Waiting for approval', approved: 'Approved' } as Record<string, string>)[String(v)] ?? String(v ?? '');

/** Send, approve and return actions shared by every centre. The server checks the same roles. */
function reviewActions(base: string, approverRoles: string[] = ['admin']): Action[] {
  return [
    {
      label: 'Send for approval',
      path: (r) => `${base}/${String(r.id)}/submit`,
      requiresRoles: ['admin', 'editor'],
      hideWhen: (r) => r.review_status !== 'draft',
    },
    {
      label: 'Approve',
      path: (r) => `${base}/${String(r.id)}/approve`,
      confirm: 'Approve this? It will be marked approved. You need your authenticator code.',
      requiresRoles: approverRoles,
      hideWhen: (r) => r.review_status !== 'submitted',
    },
    {
      label: 'Return',
      path: (r) => `${base}/${String(r.id)}/return`,
      promptReason: 'What should the author change?',
      requiresRoles: approverRoles,
      hideWhen: (r) => r.review_status !== 'submitted',
    },
  ];
}

const withCount = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('en-IN') : '');

const STORY_FIELDS: Field[] = [
  { name: 'slug', label: 'Address (lowercase, hyphens)', required: true },
  { name: 'titleEn', label: 'Title (English)', required: true },
  { name: 'titleHi', label: 'Title (Hindi)' },
  { name: 'summaryEn', label: 'Summary (English)', type: 'textarea', required: true },
  { name: 'summaryHi', label: 'Summary (Hindi)', type: 'textarea' },
  { name: 'bodyEn', label: 'Story (English; a blank line starts a new paragraph)', type: 'textarea' },
  { name: 'bodyHi', label: 'Story (Hindi)', type: 'textarea' },
  {
    name: 'heroMediaId',
    label: 'Photo (consented library only)',
    type: 'select',
    optionsFrom: { path: '/api/editorial/media', list: 'media', value: 'id', label: (r) => String(r.label) },
  },
];

const PERSON_FIELDS: Field[] = [
  { name: 'nameEn', label: 'Name (English)', required: true },
  { name: 'nameHi', label: 'Name (Hindi)' },
  { name: 'roleEn', label: 'Role (English)', required: true },
  { name: 'roleHi', label: 'Role (Hindi)' },
  { name: 'bioEn', label: 'Short bio (English)', type: 'textarea' },
  { name: 'bioHi', label: 'Short bio (Hindi)', type: 'textarea' },
  {
    name: 'photoMediaId',
    label: 'Photo (consented library only)',
    type: 'select',
    optionsFrom: { path: '/api/editorial/media', list: 'media', value: 'id', label: (r) => String(r.label) },
  },
  {
    name: 'consentRecorded',
    label: 'Consent to publish this profile and photo',
    type: 'select',
    required: true,
    options: [{ value: '1', label: 'Consent recorded' }],
  },
  { name: 'sortOrder', label: 'Display order (lower first)', type: 'number', parse: (raw) => Number(raw) || 0 },
];

const STORIES_MODULE: ModuleConfig = {
  id: 'stories',
  title: 'Stories',
  path: '/api/editorial/stories',
  listKey: 'stories',
  roles: ['admin', 'editor'],
  columns: [
    { key: 'titleEn', label: 'Title' },
    { key: 'reviewStatus', label: 'Status', format: (v) => reviewLabel(v) },
    { key: 'updatedAt', label: 'Updated', format: (v) => when(v) },
  ],
  create: { path: '/api/editorial/stories', fields: STORY_FIELDS, submitLabel: 'Save draft' },
  edit: true,
  writeRoles: ['admin', 'editor'],
  actions: reviewActions('/api/editorial/stories'),
};

const PEOPLE_MODULE: ModuleConfig = {
  id: 'people',
  title: 'People',
  path: '/api/editorial/people',
  listKey: 'people',
  roles: ['admin', 'editor'],
  columns: [
    { key: 'nameEn', label: 'Name' },
    { key: 'roleEn', label: 'Role' },
    { key: 'reviewStatus', label: 'Status', format: (v) => reviewLabel(v) },
  ],
  create: { path: '/api/editorial/people', fields: PERSON_FIELDS, submitLabel: 'Save draft' },
  edit: true,
  writeRoles: ['admin', 'editor'],
  actions: reviewActions('/api/editorial/people'),
};

const REDIRECTS_MODULE: ModuleConfig = {
  id: 'redirects',
  title: 'Redirects',
  path: '/api/redirects',
  listKey: 'redirects',
  roles: ['admin'],
  columns: [
    { key: 'from_path', label: 'From' },
    { key: 'to_path', label: 'To' },
    { key: 'status_code', label: 'Type', format: (v) => (v === 302 ? 'Temporary (302)' : 'Permanent (301)') },
  ],
  create: {
    path: '/api/redirects',
    submitLabel: 'Add redirect',
    fields: [
      { name: 'from_path', label: 'From (a short address, such as /about-us)', required: true },
      { name: 'to_path', label: 'To (a page on this site, such as /s/en/our-story, or an https address)', required: true },
      {
        name: 'status_code',
        label: 'Type',
        type: 'select',
        required: true,
        options: [{ value: '301', label: 'Permanent (301)' }, { value: '302', label: 'Temporary (302)' }],
        parse: (raw) => Number(raw),
      },
    ],
  },
  actions: [
    {
      label: 'Remove',
      path: (r) => `/api/redirects/${String(r.id)}/remove`,
      confirm: 'Remove this redirect? Visitors to the old address will see a not-found page.',
    },
  ],
};

export const MODULES: ModuleConfig[] = [
  STORIES_MODULE,
  PEOPLE_MODULE,
  REDIRECTS_MODULE,
  {
    id: 'events',
    title: 'Events',
    path: '/api/programmes/events',
    listKey: 'events',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'title_en', label: 'Title' },
      { key: 'starts_at', label: 'Starts', format: (v) => when(v) },
      { key: 'venue', label: 'Venue' },
      { key: 'status', label: 'Publication' },
      { key: 'review_status', label: 'Review', format: (v) => reviewLabel(v) },
    ],
    create: {
      path: '/api/programmes/events',
      submitLabel: 'Create event',
      fields: [
        { name: 'slug', label: 'Slug (lowercase, hyphens)', required: true },
        { name: 'titleEn', label: 'Title (English)', required: true },
        { name: 'titleHi', label: 'Title (Hindi)' },
        { name: 'venue', label: 'Venue' },
        { name: 'startsAt', label: 'Starts', type: 'datetime', required: true, parse: (r) => Math.floor(new Date(r).getTime() / 1000) },
        { name: 'endsAt', label: 'Ends', type: 'datetime', parse: (r) => (r ? Math.floor(new Date(r).getTime() / 1000) : null) },
        { name: 'descriptionEn', label: 'Description (English)', type: 'textarea' },
        { name: 'descriptionHi', label: 'Description (Hindi)', type: 'textarea' },
      ],
    },
    edit: true,
    fromRow: (r) => ({
      slug: String(r.slug ?? ''), titleEn: String(r.title_en ?? ''), titleHi: String(r.title_hi ?? ''), venue: String(r.venue ?? ''),
      startsAt: (() => { const d = new Date(Number(r.starts_at ?? 0) * 1000); return Number(r.starts_at) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; })(),
      endsAt: (() => { const d = new Date(Number(r.ends_at ?? 0) * 1000); return Number(r.ends_at) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; })(),
      descriptionEn: String(r.description_en ?? ''), descriptionHi: String(r.description_hi ?? ''),
    }),
    actions: [
      { label: 'Submit for review', path: (r) => `/api/programmes/events/${r.id}/submit`, requiresRoles: ['admin', 'editor'], hideWhen: (r) => r.review_status !== 'draft' },
      { label: 'Approve and publish', path: (r) => `/api/programmes/events/${r.id}/approve`, requiresRoles: ['admin'], confirm: 'Approve and publish this event? Authenticator verification is required.', hideWhen: (r) => r.review_status !== 'submitted' },
      { label: 'Return to author', path: (r) => `/api/programmes/events/${r.id}/return`, requiresRoles: ['admin'], promptReason: 'What should the author change?', hideWhen: (r) => r.review_status !== 'submitted' },
      { label: 'Cancel', path: (r) => `/api/programmes/events/${r.id}/status`, body: () => ({ status: 'cancelled' }), confirm: 'Cancel this event?', hideWhen: (r) => r.status === 'cancelled' },
    ],
  },
  {
    id: 'projects',
    title: 'Projects',
    path: '/api/programmes/projects',
    listKey: 'projects',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'title_en', label: 'Title' },
      { key: 'location', label: 'Location' },
      { key: 'beneficiaries', label: 'Beneficiaries', format: (v) => (typeof v === 'number' ? v.toLocaleString('en-IN') : '') },
      { key: 'status', label: 'Publication' },
      { key: 'review_status', label: 'Review', format: (v) => reviewLabel(v) },
    ],
    create: {
      path: '/api/programmes/projects',
      submitLabel: 'Create project',
      fields: [
        { name: 'slug', label: 'Slug (lowercase, hyphens)', required: true },
        { name: 'titleEn', label: 'Title (English)', required: true },
        { name: 'titleHi', label: 'Title (Hindi)' },
        { name: 'location', label: 'Location' },
        { name: 'beneficiaries', label: 'People reached', type: 'number', parse: (r) => Number(r || 0) },
        { name: 'summaryEn', label: 'Summary (English)', type: 'textarea' },
        { name: 'summaryHi', label: 'Summary (Hindi)', type: 'textarea' },
      ],
    },
    edit: true,
    fromRow: (r) => ({
      slug: String(r.slug ?? ''), titleEn: String(r.title_en ?? ''), titleHi: String(r.title_hi ?? ''), location: String(r.location ?? ''),
      beneficiaries: String(r.beneficiaries ?? 0), summaryEn: String(r.summary_en ?? ''), summaryHi: String(r.summary_hi ?? ''),
    }),
    actions: [
      { label: 'Submit for review', path: (r) => `/api/programmes/projects/${r.id}/submit`, requiresRoles: ['admin', 'editor'], hideWhen: (r) => r.review_status !== 'draft' },
      { label: 'Approve and publish', path: (r) => `/api/programmes/projects/${r.id}/approve`, requiresRoles: ['admin'], confirm: 'Approve and publish this project? Authenticator verification is required.', hideWhen: (r) => r.review_status !== 'submitted' },
      { label: 'Return to author', path: (r) => `/api/programmes/projects/${r.id}/return`, requiresRoles: ['admin'], promptReason: 'What should the author change?', hideWhen: (r) => r.review_status !== 'submitted' },
      { label: 'Archive', path: (r) => `/api/programmes/projects/${r.id}/status`, body: () => ({ status: 'archived' }), confirm: 'Archive this project?', hideWhen: (r) => r.status === 'archived' },
    ],
  },
  {
    id: 'members',
    title: 'Membership applications',
    path: '/api/programmes/members',
    listKey: 'members',
    listQuery: '?status=pending',
    roles: ['admin'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'membership_type', label: 'Type' },
      { key: 'applied_at', label: 'Applied', format: (v) => when(v) },
    ],
    actions: [
      { label: 'Approve', path: (r) => `/api/programmes/members/${r.id}/decide`, body: () => ({ decision: 'approved' }), confirm: 'Approve this membership?' },
      { label: 'Reject', path: (r) => `/api/programmes/members/${r.id}/decide`, body: () => ({ decision: 'rejected' }), confirm: 'Reject this application?' },
    ],
  },
  {
    id: 'volunteers',
    title: 'Volunteers',
    path: '/api/programmes/volunteers',
    listKey: 'volunteers',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'skills', label: 'Skills' },
      { key: 'hours_total', label: 'Hours', format: (v) => (typeof v === 'number' ? v.toFixed(1) : '') },
      { key: 'status', label: 'Status' },
    ],
    actions: [
      { label: 'Activate', path: (r) => `/api/programmes/volunteers/${r.id}/status`, body: () => ({ status: 'active' }), confirm: 'Mark this volunteer as active?', hideWhen: (r) => r.status === 'active' },
      { label: 'Mark inactive', path: (r) => `/api/programmes/volunteers/${r.id}/status`, body: () => ({ status: 'inactive' }), confirm: 'Mark this volunteer as inactive?', hideWhen: (r) => r.status === 'inactive' },
      { label: 'Return to pending', path: (r) => `/api/programmes/volunteers/${r.id}/status`, body: () => ({ status: 'pending' }), confirm: 'Return this volunteer record to pending?', hideWhen: (r) => r.status === 'pending' },
    ],
  },
  {
    id: 'messages',
    title: 'Contact messages',
    path: '/api/programmes/contact-messages',
    listKey: 'messages',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'name', label: 'From' },
      { key: 'email', label: 'Email' },
      { key: 'message', label: 'Message' },
      { key: 'created_at', label: 'Received', format: (v) => when(v) },
      { key: 'triage_status', label: 'Status', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
    ],
    actions: [
      {
        label: 'Take on',
        path: (r) => `/api/programmes/contact-messages/${String(r.id)}/take`,
        hideWhen: (r) => r.triage_status !== 'new',
      },
      {
        label: 'Record reply',
        path: (r) => `/api/programmes/contact-messages/${String(r.id)}/respond`,
        prompt: { label: 'Your reply, kept on record (it is not emailed automatically)', toBody: (value) => ({ text: value }) },
        hideWhen: (r) => r.triage_status !== 'in_progress' && r.triage_status !== 'responded',
      },
      {
        label: 'Send email reply',
        path: (r) => `/api/programmes/contact-messages/${String(r.id)}/send-response`,
        prompt: { label: 'Email reply to the sender. This will send an email and keep a copy on the record.', toBody: (value) => ({ text: value }) },
        hideWhen: (r) => (r.triage_status !== 'in_progress' && r.triage_status !== 'responded') || r.response_email_status === 'sent',
      },
      {
        label: 'Close',
        path: (r) => `/api/programmes/contact-messages/${String(r.id)}/close`,
        confirm: 'Close this message?',
        hideWhen: (r) => r.triage_status === 'closed',
      },
    ],
  },
  {
    id: 'expenses',
    title: 'Expenses',
    path: '/api/accounting/expenses',
    listKey: 'expenses',
    roles: ['admin', 'finance'],
    columns: [
      { key: 'payee', label: 'Payee' },
      { key: 'description', label: 'Description' },
      { key: 'amount_paise', label: 'Amount', format: (v) => rupees(v) },
      { key: 'status', label: 'Status' },
    ],
    create: {
      path: '/api/accounting/expenses',
      submitLabel: 'Submit expense',
      fields: [
        { name: 'payee', label: 'Payee', required: true },
        { name: 'description', label: 'Description', required: true },
        { name: 'amountPaise', label: 'Amount (₹)', type: 'number', required: true, parse: (r) => Math.round(Number(r) * 100) },
        { name: 'accountCode', label: 'Account', type: 'select', required: true, options: [
          { value: '5000', label: 'Programme expenses' },
          { value: '5100', label: 'Administrative expenses' },
          { value: '4200', label: 'Payment gateway fees' },
        ] },
      ],
    },
    actions: [
      { label: 'Approve', path: (r) => `/api/accounting/expenses/${r.id}/decide`, body: () => ({ decision: 'approved' }), confirm: 'Approve this expense?', hideWhen: (r) => r.status !== 'submitted' },
      { label: 'Reject', path: (r) => `/api/accounting/expenses/${r.id}/decide`, body: () => ({ decision: 'rejected' }), confirm: 'Reject this expense?', hideWhen: (r) => r.status !== 'submitted' },
      { label: 'Mark paid', path: (r) => `/api/accounting/expenses/${r.id}/pay`, confirm: 'Record this payment?', hideWhen: (r) => r.status !== 'approved' },
    ],
  },
  {
    id: 'donations',
    title: 'Donations',
    path: '/api/donations/orders',
    listKey: 'orders',
    roles: ['admin', 'finance'],
    columns: [
      { key: 'donor_name', label: 'Donor' },
      { key: 'amount_paise', label: 'Amount', format: (v) => rupees(v) },
      { key: 'designation', label: 'Designation' },
      { key: 'status', label: 'Status' },
      { key: 'created_at', label: 'Created', format: (v) => when(v) },
    ],
  },
  {
    id: 'documents',
    title: 'Issued documents',
    path: '/api/documents',
    listKey: 'documents',
    roles: ['admin', 'finance'],
    columns: [
      { key: 'number', label: 'Number' },
      { key: 'type', label: 'Type' },
      { key: 'subject_name', label: 'Issued to' },
      { key: 'amount_paise', label: 'Amount', format: (v) => rupees(v) },
      { key: 'status', label: 'Status' },
    ],
    actions: [
      { label: 'Revoke', path: (r) => `/api/documents/${r.id}/revoke`, promptReason: 'Reason for revoking this document', hideWhen: (r) => r.status !== 'valid' },
    ],
  },
  {
    id: 'accounting',
    title: 'Accounting',
    path: '/api/accounting/entries',
    listKey: 'entries',
    roles: ['admin', 'finance'],
    columns: [
      { key: 'entry_date', label: 'Date' },
      { key: 'description', label: 'Description' },
      { key: 'source_type', label: 'Source', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
    ],
  },
  {
    id: 'users',
    title: 'Users and access',
    path: '/api/users',
    listKey: 'users',
    roles: ['admin'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'roles', label: 'Roles' },
      { key: 'status', label: 'Status' },
      { key: 'mfa_enabled', label: 'Two-factor', format: (v) => (v ? 'On' : 'Not set up') },
    ],
    create: {
      path: '/api/users',
      submitLabel: 'Add user',
      fields: [
        { name: 'email', label: 'Email', type: 'email', required: true },
        { name: 'name', label: 'Full name', required: true },
        {
          name: 'roles',
          label: 'Roles (comma separated: admin, editor, finance, viewer)',
          required: true,
          parse: (r) => r.split(',').map((x) => x.trim()).filter(Boolean),
        },
      ],
    },
    actions: [
      {
        label: 'Change roles',
        path: (r) => `/api/users/${r.id}/roles`,
        method: 'PUT',
        prompt: {
          label: 'New roles (comma separated: admin, editor, finance, viewer)',
          default: (r) => String(r.roles ?? ''),
          toBody: (v) => ({ roles: v.split(',').map((x) => x.trim()).filter(Boolean) }),
        },
      },
      { label: 'Suspend', path: (r) => `/api/users/${r.id}/status`, body: () => ({ status: 'suspended' }), confirm: 'Suspend this account? Its sessions will end.', hideWhen: (r) => r.status === 'suspended' },
      { label: 'Reactivate', path: (r) => `/api/users/${r.id}/status`, body: () => ({ status: 'active' }), hideWhen: (r) => r.status === 'active' },
      { label: 'New temporary password', path: (r) => `/api/users/${r.id}/reset-password`, confirm: 'Generate a new temporary password? The user will be signed out.' },
      { label: 'Reset two-factor', path: (r) => `/api/users/${r.id}/reset-mfa`, confirm: 'Reset two-factor sign-in for this user? They must set up a new device at next sign-in.', hideWhen: (r) => !r.mfa_enabled },
    ],
  },
  {
    id: 'activities',
    title: 'Activity centre',
    path: '/api/centres/activities',
    listKey: 'items',
    roles: ['admin', 'editor', 'viewer'],
    writeRoles: ['admin', 'editor'],
    columns: [
      { key: 'title', label: 'Title' },
      { key: 'category', label: 'Category' },
      { key: 'activity_date', label: 'Date' },
      { key: 'participants', label: 'Participants', format: withCount },
      { key: 'review_status', label: 'Review', format: reviewLabel },
    ],
    create: {
      path: '/api/centres/activities',
      submitLabel: 'Add activity',
      fields: [
        { name: 'title', label: 'Title', required: true },
        { name: 'category', label: 'Category', type: 'select', required: true, options: [
          { value: 'training', label: 'Training' }, { value: 'outreach', label: 'Outreach' },
          { value: 'camp', label: 'Camp' }, { value: 'workshop', label: 'Workshop' }, { value: 'other', label: 'Other' },
        ] },
        { name: 'activity_date', label: 'Date', type: 'date', required: true },
        { name: 'location', label: 'Location' },
        { name: 'participants', label: 'Participants', type: 'number' },
        { name: 'description', label: 'Description', type: 'textarea' },
      ],
    },
    edit: true,
    actions: reviewActions('/api/centres/activities'),
  },
  {
    id: 'impact',
    title: 'Impact centre',
    path: '/api/centres/impact',
    listKey: 'items',
    roles: ['admin', 'editor', 'viewer'],
    writeRoles: ['admin', 'editor'],
    columns: [
      { key: 'label', label: 'Measure' },
      { key: 'value_number', label: 'Value', format: withCount },
      { key: 'unit', label: 'Unit' },
      { key: 'period_start', label: 'From' },
      { key: 'period_end', label: 'To' },
      { key: 'source_note', label: 'Source' },
      { key: 'review_status', label: 'Review', format: reviewLabel },
    ],
    create: {
      path: '/api/centres/impact',
      submitLabel: 'Add impact figure',
      fields: [
        { name: 'metric_key', label: 'Measure key (lowercase, hyphens)', required: true },
        { name: 'label', label: 'Measure (as shown to the public)', required: true },
        { name: 'unit', label: 'Unit (e.g. children, litres)' },
        { name: 'period_start', label: 'Period start', type: 'date', required: true },
        { name: 'period_end', label: 'Period end', type: 'date', required: true },
        { name: 'value_number', label: 'Value', type: 'number', required: true },
        { name: 'source_note', label: 'Source (where the figure comes from)', type: 'textarea', required: true },
      ],
    },
    edit: true,
    actions: reviewActions('/api/centres/impact'),
  },
  {
    id: 'reports',
    title: 'Reports centre',
    path: '/api/centres/reports',
    listKey: 'items',
    attachments: true,
    generate: true,
    roles: ['admin', 'editor', 'viewer'],
    writeRoles: ['admin', 'editor'],
    columns: [
      { key: 'title', label: 'Title' },
      { key: 'report_type', label: 'Type' },
      { key: 'period_start', label: 'From' },
      { key: 'period_end', label: 'To' },
      { key: 'review_status', label: 'Review', format: reviewLabel },
    ],
    create: {
      path: '/api/centres/reports',
      submitLabel: 'Add report',
      fields: [
        { name: 'title', label: 'Title', required: true },
        { name: 'report_type', label: 'Type', type: 'select', required: true, options: [
          { value: 'annual', label: 'Annual' }, { value: 'quarterly', label: 'Quarterly' },
          { value: 'donor', label: 'Donor' }, { value: 'statutory', label: 'Statutory' }, { value: 'other', label: 'Other' },
        ] },
        { name: 'period_start', label: 'Period start', type: 'date', required: true },
        { name: 'period_end', label: 'Period end', type: 'date', required: true },
        { name: 'summary', label: 'Summary', type: 'textarea' },
      ],
    },
    edit: true,
    actions: reviewActions('/api/centres/reports'),
  },
  {
    id: 'governance',
    title: 'Governance centre',
    path: '/api/centres/governance',
    listKey: 'items',
    attachments: true,
    roles: ['admin', 'editor', 'viewer'],
    writeRoles: ['admin', 'editor'],
    columns: [
      { key: 'kind', label: 'Kind', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
      { key: 'title', label: 'Title' },
      { key: 'meeting_date', label: 'Date' },
      { key: 'review_status', label: 'Review', format: reviewLabel },
    ],
    create: {
      path: '/api/centres/governance',
      submitLabel: 'Add governance record',
      fields: [
        { name: 'kind', label: 'Kind', type: 'select', required: true, options: [
          { value: 'board_meeting', label: 'Board meeting' }, { value: 'resolution', label: 'Resolution' },
          { value: 'policy', label: 'Policy' }, { value: 'conflict_declaration', label: 'Conflict of interest declaration' },
          { value: 'annual_return', label: 'Annual return' },
        ] },
        { name: 'title', label: 'Title', required: true },
        { name: 'meeting_date', label: 'Date', type: 'date' },
        { name: 'body', label: 'Minutes or text', type: 'textarea' },
      ],
    },
    edit: true,
    actions: reviewActions('/api/centres/governance'),
  },
  {
    id: 'templates',
    title: 'Email templates',
    path: '/api/communication/templates',
    listKey: 'items',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'template_key', label: 'Key' },
      { key: 'lang', label: 'Language' },
      { key: 'subject', label: 'Subject' },
      { key: 'review_status', label: 'Review', format: reviewLabel },
    ],
    create: {
      path: '/api/communication/templates',
      submitLabel: 'Add template',
      fields: [
        { name: 'template_key', label: 'Key (lowercase, hyphens)', required: true },
        { name: 'lang', label: 'Language', type: 'select', required: true, options: [{ value: 'en', label: 'English' }, { value: 'hi', label: 'Hindi' }] },
        { name: 'subject', label: 'Subject (use {{name}} or {{org}})', required: true },
        { name: 'body', label: 'Message (use {{name}} or {{org}}; no other placeholders)', type: 'textarea', required: true },
      ],
    },
    edit: true,
    actions: [
      ...reviewActions('/api/communication/templates'),
      {
        label: 'Send to one person',
        path: () => '/api/communication/send',
        requiresRoles: ['admin', 'editor'],
        hideWhen: (r) => r.review_status !== 'approved',
        prompt: {
          label: 'Recipient email address',
          toBody: (value, row) => ({ templateId: String(row.id), recipient: value }),
        },
      },
    ],
  },
  {
    id: 'notifications',
    title: 'Notification log',
    path: '/api/communication/notifications',
    listKey: 'items',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'created_at', label: 'When', format: when },
      { key: 'template_key', label: 'Template' },
      { key: 'recipient', label: 'To' },
      { key: 'subject', label: 'Subject' },
      { key: 'status', label: 'Status', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
      { key: 'reason', label: 'Reason', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
    ],
  },
  {
    id: 'document-approvals',
    title: 'Document approvals',
    path: '/api/documents/requests',
    listKey: 'items',
    roles: ['admin', 'finance'],
    columns: [
      { key: 'subject_name', label: 'For' },
      { key: 'type', label: 'Type', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
      { key: 'language', label: 'Language' },
      { key: 'review_status', label: 'Review', format: reviewLabel },
      { key: 'created_at', label: 'Requested', format: when },
    ],
    create: {
      path: '/api/documents/requests',
      submitLabel: 'Request a document',
      fields: [
        { name: 'type', label: 'Type', type: 'select', required: true, options: [
          { value: 'letter', label: 'Letter' }, { value: 'appreciation', label: 'Appreciation' },
          { value: 'membership', label: 'Membership' }, { value: 'volunteer_certificate', label: 'Volunteer certificate' },
        ] },
        { name: 'subject_name', label: 'Name on the document', required: true },
        { name: 'language', label: 'Language', type: 'select', required: true, options: [{ value: 'en', label: 'English' }, { value: 'hi', label: 'Hindi' }] },
        { name: 'body', label: 'Text', type: 'textarea' },
      ],
    },
    actions: [
      {
        label: 'Send for approval',
        path: (r) => `/api/documents/requests/${String(r.id)}/submit`,
        requiresRoles: ['admin', 'finance'],
        hideWhen: (r) => r.review_status !== 'draft',
      },
      {
        label: 'Approve and issue',
        path: (r) => `/api/documents/requests/${String(r.id)}/approve`,
        confirm: 'Approve and issue this document? It takes the next number and cannot be undone. You need your authenticator code.',
        requiresRoles: ['admin', 'finance'],
        hideWhen: (r) => r.review_status !== 'submitted',
      },
      {
        label: 'Return',
        path: (r) => `/api/documents/requests/${String(r.id)}/return`,
        promptReason: 'What should the requester change?',
        requiresRoles: ['admin', 'finance'],
        hideWhen: (r) => r.review_status !== 'submitted',
      },
    ],
  },
  {
    id: 'campaigns',
    title: 'Email campaigns',
    path: '/api/communication/campaigns',
    listKey: 'items',
    roles: ['admin', 'editor'],
    writeRoles: ['admin', 'editor'],
    columns: [
      { key: 'name', label: 'Campaign' },
      { key: 'basis', label: 'Basis', format: (v) => (v === 'consent' ? 'Consent' : 'Service message') },
      { key: 'review_status', label: 'Review', format: reviewLabel },
      { key: 'run_status', label: 'Sending', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
      { key: 'total', label: 'Recipients', format: withCount },
      { key: 'sent', label: 'Sent', format: withCount },
      { key: 'not_sent', label: 'Not sent', format: withCount },
      { key: 'failed', label: 'Failed', format: withCount },
    ],
    create: {
      path: '/api/communication/campaigns',
      submitLabel: 'Create campaign',
      fields: [
        { name: 'name', label: 'Campaign name', required: true },
        {
          name: 'template_id',
          label: 'Approved template',
          type: 'select',
          required: true,
          optionsFrom: {
            path: '/api/communication/templates',
            list: 'items',
            value: 'id',
            label: (r) => `${String(r.subject)} (${String(r.lang)})`,
            where: (r) => r.review_status === 'approved',
          },
        },
        { name: 'basis', label: 'Basis', type: 'select', required: true, options: [
          { value: 'service', label: 'Service message (about an existing donation or membership)' },
          { value: 'consent', label: 'Consent (recipients agreed to receive it)' },
        ] },
        { name: 'basis_note', label: 'Basis note (where the addresses come from, and why they may be contacted)', type: 'textarea', required: true },
        { name: 'recipients', label: 'Recipients: one per line, email then name (e.g. asha@example.org, Asha)', type: 'textarea', required: true },
      ],
    },
    actions: [
      {
        label: 'Send for approval',
        path: (r) => `/api/communication/campaigns/${String(r.id)}/submit`,
        requiresRoles: ['admin', 'editor'],
        hideWhen: (r) => r.review_status !== 'draft',
      },
      {
        label: 'Approve',
        path: (r) => `/api/communication/campaigns/${String(r.id)}/approve`,
        confirm: 'Approve this campaign? Sending still needs a separate start, with your authenticator code.',
        requiresRoles: ['admin'],
        hideWhen: (r) => r.review_status !== 'submitted',
      },
      {
        label: 'Return',
        path: (r) => `/api/communication/campaigns/${String(r.id)}/return`,
        promptReason: 'What should the author change?',
        requiresRoles: ['admin'],
        hideWhen: (r) => r.review_status !== 'submitted',
      },
      {
        label: 'Start sending',
        path: (r) => `/api/communication/campaigns/${String(r.id)}/start`,
        confirm: 'Start sending this campaign? Messages go out in small batches every five minutes. You need your authenticator code.',
        requiresRoles: ['admin'],
        hideWhen: (r) => !(r.review_status === 'approved' && r.run_status === 'not_started'),
      },
      {
        label: 'Stop',
        path: (r) => `/api/communication/campaigns/${String(r.id)}/stop`,
        confirm: 'Stop this campaign? People not yet sent to will not be contacted.',
        requiresRoles: ['admin'],
        hideWhen: (r) => r.run_status !== 'sending',
      },
    ],
  },
  {
    id: 'suppressions',
    title: 'Do not email',
    path: '/api/communication/suppressions',
    listKey: 'items',
    roles: ['admin', 'editor'],
    writeRoles: ['admin', 'editor'],
    columns: [
      { key: 'email', label: 'Address' },
      { key: 'reason', label: 'Reason', format: (v) => (typeof v === 'string' ? v.replace(/_/g, ' ') : '') },
      { key: 'created_at', label: 'Added', format: when },
    ],
    create: {
      path: '/api/communication/suppressions',
      submitLabel: 'Add address',
      fields: [{ name: 'email', label: 'Email address', type: 'email', required: true }],
    },
  },
  {
    id: 'categories',
    title: 'Categories',
    path: '/api/content/categories',
    listKey: 'categories',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'slug', label: 'Slug' },
    ],
    create: {
      path: '/api/content/categories',
      submitLabel: 'Create category',
      fields: [{ name: 'name', label: 'Name', required: true }],
    },
  },
  {
    id: 'tags',
    title: 'Tags',
    path: '/api/content/tags',
    listKey: 'tags',
    roles: ['admin', 'editor'],
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'slug', label: 'Slug' },
    ],
    create: {
      path: '/api/content/tags',
      submitLabel: 'Create tag',
      fields: [{ name: 'name', label: 'Name', required: true }],
    },
  },
];
