import {
  Home,
  ListChecks,
  Shapes,
  Trophy,
  History,
  User,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

// Only features that exist in this release. Classroom navigation is added when that release ships.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: Home },
      { label: "Problems", href: "/problems", icon: ListChecks },
      { label: "Topics", href: "/topics", icon: Shapes },
      { label: "Submissions", href: "/submissions", icon: History },
      { label: "Leaderboard", href: "/leaderboard", icon: Trophy },
    ],
  },
  {
    label: "Personal",
    items: [
      { label: "Profile", href: "/profile", icon: User },
      { label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];
