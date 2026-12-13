import {
  BarChart3,
  Bot,
  CalendarDays,
  CheckSquare,
  LayoutDashboard,
  NotebookPen,
  Repeat2,
  Settings,
  Target,
  Timer,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  context: string;
  mobilePrimary?: boolean;
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, context: 'dashboard', mobilePrimary: true },
  { to: '/habits', label: 'Habits', icon: Repeat2, context: 'habits', mobilePrimary: true },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare, context: 'tasks', mobilePrimary: true },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays, context: 'calendar' },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, context: 'analytics' },
  { to: '/goals', label: 'Goals', icon: Target, context: 'goals' },
  { to: '/focus', label: 'Focus', icon: Timer, context: 'focus', mobilePrimary: true },
  { to: '/journal', label: 'Journal', icon: NotebookPen, context: 'journal' },
  { to: '/assistant', label: 'AI Assistant', icon: Bot, context: 'assistant' },
  { to: '/settings', label: 'Settings', icon: Settings, context: 'settings' },
];

export function contextForPath(pathname: string): string {
  const match = NAV.filter((n) => n.to !== '/').find((n) => pathname.startsWith(n.to));
  return match?.context ?? 'dashboard';
}
