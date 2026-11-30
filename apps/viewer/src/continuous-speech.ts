import { EXPRESSION_LIMITS } from '@self-evolving-world/world-core';
import type {
  V7Cursor,
  V7Event,
  V7Object,
  V7Point,
} from '@self-evolving-world/world-core';

/**
 * Speech of one verified round, read only from its recorded events. Texts are the
 * archived strings, unchanged; nothing here is generated or summarized.
 */
export type SpeechKind = 'tell' | 'message' | 'invitation';
export interface Meeting {
  x: number;
  y: number;
  round: number;
}
export interface SpeechRecord {
  event: string;
  tick: number;
  kind: SpeechKind;
  speaker: string;
  /** `told` and `invited`: `data.text`; `message`: the event description (its body). */
  text: string;
  /** A message's subject; null for spoken words. */
  subject: string | null;
  /** `heard` listeners of spoken words, or a message's recipient. */
  listeners: string[];
  position: V7Point | null;
  meeting: Meeting | null;
  sign: string | null;
  call: string | null;
}
export interface AttendanceRecord {
  event: string;
  tick: number;
  invitation: string;
  host: string | null;
  round: number;
  present: string[];
  came: string[];
  position: V7Point | null;
}
export interface InvitationPlace extends Meeting {
  sign: string;
  host: string | null;
  createdAt: number;
}

export const SPEECH_PREVIEW = 140;
export const MEETING_RADIUS = EXPRESSION_LIMITS.meetingRadius;

const data = (e: V7Event): Record<string, unknown> => e.data;
const text = (value: unknown): string =>
  typeof value === 'string' ? value : '';
const ids = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];
function meetingOf(value: unknown): Meeting | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const m = value as Record<string, unknown>;
  const [x, y, round] = [m.x, m.y, m.round];
  return typeof x === 'number' &&
    typeof y === 'number' &&
    typeof round === 'number'
    ? { x, y, round }
    : null;
}

/** The call that produced an actor's action this round: the accepted ordinary call of
 * the decision its round cursor started from, or null after a fallback plan. */
export function callAttribution(
  calls: readonly (readonly [string, number, string])[],
  tasks: Readonly<Record<string, V7Cursor>>,
): (actor: string) => string | null {
  const index = new Map(
    calls.map(([actor, tick, id]) => [`${actor}\u0000${String(tick)}`, id]),
  );
  return (actor) => {
    const cursor = tasks[actor];
    return cursor
      ? (index.get(`${actor}\u0000${String(cursor.startedAt)}`) ?? null)
      : null;
  };
}

export function speechRecords(
  events: readonly V7Event[],
  call: (actor: string) => string | null = () => null,
): SpeechRecord[] {
  const heard = new Map<string, string[]>();
  for (const e of events) {
    const source = text(data(e).source);
    if (e.type !== 'heard' || !e.actor || !source) continue;
    const list = heard.get(source) ?? [];
    if (!list.includes(e.actor)) list.push(e.actor);
    heard.set(source, list);
  }
  const out: SpeechRecord[] = [];
  for (const e of events) {
    if (!e.success || !e.actor) continue;
    const d = data(e);
    const base = {
      event: e.id,
      tick: e.tick,
      speaker: e.actor,
      position: e.position ? { ...e.position } : null,
      call: call(e.actor),
    };
    if (e.type === 'told')
      out.push({
        ...base,
        kind: 'tell',
        text: text(d.text),
        subject: null,
        listeners: heard.get(e.id) ?? [],
        meeting: null,
        sign: null,
      });
    else if (e.type === 'invited')
      out.push({
        ...base,
        kind: 'invitation',
        text: text(d.text),
        subject: null,
        listeners: heard.get(e.id) ?? [],
        meeting: meetingOf(d.meeting),
        sign: text(d.sign) || null,
      });
    else if (e.type === 'message') {
      const recipient = text(d.recipient) || e.target;
      out.push({
        ...base,
        kind: 'message',
        text: e.description,
        subject: text(d.subject) || null,
        listeners: recipient ? [recipient] : [],
        meeting: null,
        sign: null,
      });
    }
  }
  return out;
}

export function attendanceRecords(
  events: readonly V7Event[],
): AttendanceRecord[] {
  return events.flatMap((e) => {
    const d = data(e);
    if (e.type !== 'attendance' || !e.success) return [];
    const round = d.round;
    return typeof round === 'number'
      ? [
          {
            event: e.id,
            tick: e.tick,
            invitation: text(d.invitation),
            host: text(d.host) || null,
            round,
            present: ids(d.present),
            came: ids(d.came),
            position: e.position ? { ...e.position } : null,
          },
        ]
      : [];
  });
}

/** Meeting places of the invitation signs that exist in this world state. */
export function invitationPlaces(
  objects: readonly V7Object[],
): InvitationPlace[] {
  return objects.flatMap((o) => {
    if (o.kind !== 'invitation' || o.visual.component !== 'sign') return [];
    const m = meetingOf(o.data.meeting);
    return m
      ? [{ ...m, sign: o.id, host: o.createdBy, createdAt: o.createdAt }]
      : [];
  });
}

/** A bounded preview: the archived text cut at a word boundary, never rewritten. */
export function speechPreview(
  value: string,
  limit = SPEECH_PREVIEW,
): { text: string; truncated: boolean } {
  if (value.length <= limit) return { text: value, truncated: false };
  const cut = value.slice(0, limit);
  const space = cut.lastIndexOf(' ');
  return {
    text: (space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd(),
    truncated: true,
  };
}
