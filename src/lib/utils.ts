import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format as fmt } from 'date-fns';
import { parseISODate } from '@shared/stats-core';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Parse an ISO calendar date as a *local* Date (for display / date-fns only). */
export function isoToLocalDate(iso: string): Date {
  const d = new Date(parseISODate(iso));
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function localDateToIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatIso(iso: string, pattern = 'MMM d, yyyy'): string {
  try {
    return fmt(isoToLocalDate(iso), pattern);
  } catch {
    return iso;
  }
}

let displayFormat = 'MMM d, yyyy';
export function setDisplayDateFormat(f: string) {
  displayFormat = f || 'MMM d, yyyy';
}
/** Format a full date with the user's preferred date format. */
export function fmtDate(iso: string): string {
  return formatIso(iso, displayFormat);
}

export function formatTime(t: string | null | undefined): string {
  if (!t) return '';
  return t.slice(0, 5);
}

export function pct(n: number, digits = 0): string {
  return `${(n * 100).toFixed(digits)}%`;
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  return 'Something went wrong';
}

export function greeting(hour: number) {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
