import type { AttendanceRecord, SpeechRecord } from './continuous-speech.js';

/** Text pieces and list entries of recorded speech, shared by the observatory and the
 * compare page. Every string is the archived text or an identifier; nothing is reworded. */
export type Names = (id: string) => string;
const KIND_LABEL: Record<SpeechRecord['kind'], string> = {
  tell: 'said',
  message: 'message',
  invitation: 'invitation',
};
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
export function speechHeader(record: SpeechRecord, name: Names): string {
  return record.kind === 'message'
    ? `${name(record.speaker)} → ${record.listeners.map(name).join(', ')} · message`
    : `${name(record.speaker)} · ${KIND_LABEL[record.kind]}`;
}
export function speechAudience(record: SpeechRecord, name: Names): string {
  const people = record.listeners.map(name).join(', ');
  return record.kind === 'message'
    ? `Delivered to ${people || 'nobody'}`
    : `Heard by ${people || 'nobody'}`;
}
export function speechMeeting(record: SpeechRecord): string | null {
  return record.meeting
    ? `Meet at (${String(record.meeting.x)}, ${String(record.meeting.y)}) · round ${String(record.meeting.round)}`
    : null;
}
/** Round, call and event. `indexed` is false when the run's call index is unavailable. */
export function speechSource(record: SpeechRecord, indexed: boolean): string {
  const call = record.call ?? (indexed ? 'no call' : 'call not indexed');
  return `Round ${String(record.tick)} · ${call} · ${record.event}`;
}
export function speechEntry(
  record: SpeechRecord,
  name: Names,
  indexed: boolean,
): HTMLElement {
  const e = node('article', `speech-entry kind-${record.kind}`);
  e.dataset.speechEntry = record.event;
  e.dataset.call = record.call ?? '';
  e.append(node('small', 'speech-head', speechHeader(record, name)));
  if (record.subject)
    e.append(node('strong', 'speech-subject', record.subject));
  e.append(node('p', 'speech-text', record.text || '(no spoken note)'));
  const place = speechMeeting(record);
  if (place) e.append(node('p', 'speech-meta', place));
  e.append(node('p', 'speech-meta', speechAudience(record, name)));
  e.append(node('small', 'speech-source', speechSource(record, indexed)));
  return e;
}
export function attendanceEntry(a: AttendanceRecord, name: Names): HTMLElement {
  const e = node('article', 'speech-entry kind-attendance');
  e.dataset.attendanceEntry = a.event;
  e.append(
    node(
      'small',
      'speech-head',
      `Meeting · host ${a.host ? name(a.host) : 'unknown'} · round ${String(a.round)}`,
    ),
  );
  e.append(
    node(
      'p',
      'speech-meta',
      `Present: ${a.present.map(name).join(', ') || 'nobody'} · came from elsewhere: ${a.came.map(name).join(', ') || 'nobody'}`,
    ),
  );
  e.append(
    node(
      'small',
      'speech-source',
      `Round ${String(a.tick)} · ${a.event} · ${a.invitation}`,
    ),
  );
  return e;
}
