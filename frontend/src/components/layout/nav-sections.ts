/**
 * App-shell navigation model (extracted from `AppShell.tsx`): section
 * data, item types, and the active-path guard.
 */
import { Activity, BadgeCheck, Bell, BookOpen, Bot, Building2, ChartGantt, Compass, Eye, GitBranch, LayoutDashboard, MessageCircle, Network, Ruler, ScrollText, ShieldCheck, Sparkles, Users, Wallet, Workflow } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type ActingRole = "cto" | "manager";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  role?: ActingRole;
};

export type NavSection = NavItem & {
  items: NavItem[];
};

/**
 * Keep the global navigation to five clear destinations. Related pages are
 * exposed as contextual links in the page content rather than competing for
 * space in the rail or mobile tab bar.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    href: "/",
    label: "Workspace",
    icon: Building2,
    items: [
      { href: "/", label: "Office", icon: Building2 },
      { href: "/organization", label: "Organization", icon: Network },
      { href: "/floorplan", label: "Floorplan", icon: Ruler },
      { href: "/visitors", label: "Visitors", icon: BadgeCheck },
      { href: "/tour", label: "Product tour", icon: Compass },
    ],
  },
  {
    href: "/dashboard",
    label: "Delivery",
    icon: LayoutDashboard,
    items: [
      { href: "/dashboard", label: "Projects", icon: LayoutDashboard },
      { href: "/management", label: "Delivery plan", icon: ChartGantt },
      { href: "/chats", label: "Chats", icon: MessageCircle },
      { href: "/workflow", label: "Workflows", icon: Workflow },
      { href: "/guide", label: "Product guide", icon: BookOpen },
      { href: "/visual-guide", label: "Visual guide", icon: Eye },
    ],
  },
  {
    href: "/agents",
    label: "AI Team",
    icon: Bot,
    items: [
      { href: "/agents", label: "Agents", icon: Bot },
      { href: "/staffing", label: "Staffing", icon: Users },
      { href: "/skills", label: "Skills", icon: Sparkles },
      { href: "/contexts", label: "Contexts", icon: ScrollText },
      { href: "/context-construction", label: "Context builder", icon: Activity },
      { href: "/chat-tool-gates", label: "Chat tool gates", icon: ShieldCheck },
    ],
  },
  {
    href: "/tool-approvals",
    label: "Control",
    icon: ShieldCheck,
    items: [
      { href: "/tool-approvals", label: "Tool approvals", icon: ShieldCheck },
      { href: "/meetings", label: "Meetings", icon: Users },
      { href: "/delegations", label: "Delegations", icon: GitBranch },
      { href: "/notifications", label: "Notifications", icon: Bell },
      { href: "/audit", label: "Audit log", icon: ScrollText },
    ],
  },
  {
    href: "/finance",
    label: "Insights",
    icon: Wallet,
    items: [
      { href: "/finance", label: "Finance", icon: Wallet },
      { href: "/ai-calls", label: "AI call telemetry", icon: Activity },
    ],
  },
];

export function isPathActive(pathname: string, href: string) {
  // The project detail pages (`/project/{id}`) belong to the Projects area.
  if (href === "/dashboard" && pathname.startsWith("/project/")) return true;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

