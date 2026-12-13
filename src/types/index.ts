import type { FrequencyType, LogStatus } from '@shared/stats-core';

export type { FrequencyType, LogStatus };
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type GoalPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type GoalStatus = 'active' | 'completed' | 'paused' | 'abandoned';
export type ThemePref = 'light' | 'dark' | 'system';

export interface Profile {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  user_id: string;
  timezone: string;
  week_start: number;
  date_format: string;
  language: string;
  theme: ThemePref;
  reduce_motion: boolean;
  show_particles: boolean;
  habit_reminders: boolean;
  task_reminders: boolean;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  color: string;
  icon: string;
  is_default: boolean;
  created_at: string;
}

export interface Habit {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  category_id: string | null;
  goal_id: string | null;
  frequency_type: FrequencyType;
  frequency_days: number[];
  interval_days: number | null;
  target_value: number;
  target_unit: string;
  start_date: string;
  reminder_time: string | null;
  is_active: boolean;
  archived_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface HabitLog {
  id: string;
  user_id: string;
  habit_id: string;
  log_date: string;
  status: LogStatus;
  value: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  priority: Priority;
  category_id: string | null;
  goal_id: string | null;
  due_date: string | null;
  due_time: string | null;
  is_event: boolean;
  status: 'todo' | 'done';
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category_id: string | null;
  period: GoalPeriod;
  target_value: number;
  current_value: number;
  unit: string;
  start_date: string;
  deadline: string | null;
  status: GoalStatus;
  created_at: string;
  updated_at: string;
}

export interface JournalEntry {
  id: string;
  user_id: string;
  entry_date: string;
  title: string;
  content: string;
  tags: string[];
  mood: number | null;
  created_at: string;
  updated_at: string;
}

export interface FocusSession {
  id: string;
  user_id: string;
  kind: 'focus' | 'break';
  label: string | null;
  planned_seconds: number;
  actual_seconds: number;
  started_at: string;
  ended_at: string;
  session_date: string;
  completed: boolean;
  task_id: string | null;
  habit_id: string | null;
  created_at: string;
}

export interface AIProviderSettings {
  user_id: string;
  provider: string;
  base_url: string | null;
  model: string | null;
  api_key_hint: string | null;
  enabled: boolean;
  last_tested_at: string | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
  updated_at: string;
}

export interface AIConversation {
  id: string;
  user_id: string;
  title: string;
  context_page: string | null;
  created_at: string;
  updated_at: string;
}

export interface AIProposalItem {
  id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  preview: { title: string; lines: string[]; destructive?: boolean };
  status: 'proposed' | 'executed' | 'rejected' | 'failed' | 'auto';
  result?: unknown;
  error?: string | null;
}

export interface AIMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  metadata: {
    batch_id?: string;
    proposals?: AIProposalItem[];
    tools_used?: string[];
    kind?: 'action_result';
    error?: boolean;
  };
  created_at: string;
}
