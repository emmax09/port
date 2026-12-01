// Leads: everyone who has contacted the site, gathered from project enquiries,
// live chats and blog comments and merged into one record per email address.
// The owner can give each lead a stage and a private note, and export the list.
import { all, one, run } from './db.ts';

export const LEAD_STAGES: [string, string][] = [['new', 'New'], ['contacted', 'Contacted'], ['qualified', 'Qualified'], ['won', 'Won'], ['lost', 'Lost']];
export const LEAD_SOURCES: [string, string][] = [['enquiry', 'Enquiry'], ['chat', 'Chat'], ['comment', 'Comment']];
const stageKeys = new Set(LEAD_STAGES.map(([key]) => key));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const snippet = (value: unknown, max = 240) => { const text = String(value ?? '').replace(/\s+/g, ' ').trim(); return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text; };
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

export function buildLeads() {
  const leads = new Map<string, any>();
  const lead = (email: string, name: string, at: string) => {
    const key = String(email || '').trim().toLowerCase();
    if (!emailPattern.test(key)) return null;
    let item = leads.get(key);
    if (!item) {
      item = { email: key, name: '', nameAt: '', sources: new Set<string>(), enquiries: 0, chats: 0, comments: 0, firstContactAt: at, lastContactAt: at, projectType: '', budget: '', timeline: '', latestMessage: '', latestMessageAt: '', needsReply: false, activity: [] };
      leads.set(key, item);
    }
    if (at < item.firstContactAt) item.firstContactAt = at;
    if (at > item.lastContactAt) item.lastContactAt = at;
    const cleanName = snippet(name, 80);
    // People type a first name in chat and a full name on the form; the fuller one is kept.
    if (cleanName && (cleanName.length > item.name.length || (cleanName.length === item.name.length && at >= item.nameAt))) { item.name = cleanName; item.nameAt = at; }
    return item;
  };
  const message = (item: any, text: string, at: string) => { if (text && at >= item.latestMessageAt) { item.latestMessage = snippet(text); item.latestMessageAt = at; } };

  for (const row of all('SELECT * FROM inquiries ORDER BY created_at') as any[]) {
    const item = lead(row.email, row.name, row.created_at);
    if (!item) continue;
    item.sources.add('enquiry'); item.enquiries += 1;
    // The most recent enquiry describes what they want now.
    item.projectType = row.project_type || item.projectType; item.budget = row.budget_range || item.budget; item.timeline = row.timeline || item.timeline;
    if (row.status === 'new') item.needsReply = true;
    message(item, row.message, row.created_at);
    item.activity.push({ type: 'enquiry', id: row.id, at: row.created_at, title: row.project_type ? `Enquiry about ${row.project_type}` : 'Project enquiry', text: snippet(row.message, 320), status: row.status });
  }
  const lastVisitorMessage = new Map<string, any>();
  for (const row of all("SELECT conversation_id, body, created_at FROM chat_messages WHERE sender_type = 'visitor' ORDER BY sequence") as any[]) lastVisitorMessage.set(row.conversation_id, row);
  const messageCounts = new Map<string, number>((all("SELECT conversation_id, COUNT(*) AS n FROM chat_messages WHERE sender_type = 'visitor' GROUP BY conversation_id") as any[]).map((row) => [row.conversation_id, row.n]));
  for (const row of all('SELECT * FROM chat_conversations ORDER BY created_at') as any[]) {
    const item = lead(row.visitor_email, row.visitor_name, row.created_at);
    if (!item) continue;
    item.sources.add('chat'); item.chats += 1;
    if (row.last_message_at > item.lastContactAt) item.lastContactAt = row.last_message_at;
    if (row.status === 'open' && row.mode === 'waiting') item.needsReply = true;
    const last = lastVisitorMessage.get(row.id);
    if (last) message(item, last.body, last.created_at);
    item.activity.push({ type: 'chat', id: row.id, at: row.last_message_at || row.created_at, title: `Live chat · ${messageCounts.get(row.id) || 0} message${messageCounts.get(row.id) === 1 ? '' : 's'} from them`, text: snippet(last?.body || row.title, 320), status: row.status === 'resolved' ? 'resolved' : row.mode });
  }
  for (const row of all('SELECT c.*, p.title AS post_title FROM blog_comments c LEFT JOIN blog_posts p ON p.id = c.post_id ORDER BY c.created_at') as any[]) {
    const item = lead(row.email, row.name, row.created_at);
    if (!item) continue;
    item.sources.add('comment'); item.comments += 1;
    message(item, row.body, row.created_at);
    item.activity.push({ type: 'comment', id: row.id, at: row.created_at, title: `Comment on “${snippet(row.post_title || 'an article', 70)}”`, text: snippet(row.body, 320), status: row.status });
  }

  const meta = new Map<string, any>((all('SELECT * FROM lead_meta') as any[]).map((row) => [row.email, row]));
  return [...leads.values()].map(({ nameAt: _nameAt, latestMessageAt: _latestMessageAt, sources, activity, ...item }) => ({
    ...item,
    name: item.name || item.email.split('@')[0],
    sources: LEAD_SOURCES.map(([key]) => key).filter((key) => sources.has(key)),
    stage: meta.get(item.email)?.stage || 'new',
    // A lead that has been closed, either way, is no longer waiting on anything.
    needsReply: item.needsReply && !['won', 'lost'].includes(meta.get(item.email)?.stage),
    note: meta.get(item.email)?.note || '',
    activity: activity.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 12),
  })).sort((a, b) => (a.lastContactAt < b.lastContactAt ? 1 : -1));
}

export function filterLeads(leads: any[], { source = '', stage = '', q = '' }: { source?: string; stage?: string; q?: string }) {
  const query = String(q || '').trim().toLowerCase();
  return leads.filter((lead) => (!source || lead.sources.includes(source)) && (!stage || lead.stage === stage)
    && (!query || `${lead.name} ${lead.email} ${lead.projectType} ${lead.latestMessage} ${lead.note}`.toLowerCase().includes(query)));
}

export function leadSummary(leads: any[]) {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  return {
    total: leads.length,
    thisWeek: leads.filter((lead) => lead.firstContactAt >= weekAgo).length,
    needsReply: leads.filter((lead) => lead.needsReply).length,
    bySource: Object.fromEntries(LEAD_SOURCES.map(([key]) => [key, leads.filter((lead) => lead.sources.includes(key)).length])),
    byStage: Object.fromEntries(LEAD_STAGES.map(([key]) => [key, leads.filter((lead) => lead.stage === key).length])),
  };
}

export function saveLeadMeta(email: string, input: any) {
  const key = String(email || '').trim().toLowerCase();
  if (!buildLeads().some((lead) => lead.email === key)) throw fail('That lead no longer exists.', 404);
  const current: any = one('SELECT * FROM lead_meta WHERE email = ?', [key]) || { stage: 'new', note: '' };
  const stage = input?.stage === undefined ? current.stage : String(input.stage);
  if (!stageKeys.has(stage)) throw fail('Choose a valid stage.');
  const note = input?.note === undefined ? current.note : String(input.note).trim();
  if (note.length > 2000) throw fail('The note is too long (2,000 characters at most).');
  run(`INSERT INTO lead_meta (email, stage, note, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET stage = excluded.stage, note = excluded.note, updated_at = excluded.updated_at`, [key, stage, note, new Date().toISOString()]);
  return { email: key, stage, note };
}

// A cell that starts with = + - or @ would be run as a formula when the file is opened
// in a spreadsheet, so those cells are prefixed to keep them plain text.
const csvCell = (value: unknown) => {
  let text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t]/.test(text)) text = `'${text}`;
  return /[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function leadsCsv(leads: any[]) {
  const stageLabel = Object.fromEntries(LEAD_STAGES);
  const sourceLabel = Object.fromEntries(LEAD_SOURCES);
  const date = (value: string) => (value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '');
  const header = ['Name', 'Email', 'Stage', 'Sources', 'Enquiries', 'Chats', 'Comments', 'Project type', 'Budget', 'Timeline', 'First contact (UTC)', 'Last contact (UTC)', 'Needs reply', 'Latest message', 'Note'];
  const rows = leads.map((lead) => [lead.name, lead.email, stageLabel[lead.stage] || lead.stage, lead.sources.map((key) => sourceLabel[key]).join(' + '), lead.enquiries, lead.chats, lead.comments, lead.projectType, lead.budget, lead.timeline, date(lead.firstContactAt), date(lead.lastContactAt), lead.needsReply ? 'Yes' : 'No', lead.latestMessage, lead.note]);
  // The leading mark makes spreadsheet apps read accents and currency signs correctly.
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
