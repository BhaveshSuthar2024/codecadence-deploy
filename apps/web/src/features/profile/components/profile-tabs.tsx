import Link from "next/link";
import { Activity, Award, ChartNoAxesColumn, House } from "lucide-react";

import type { ProfileTab } from "../types/profile.types";

const TABS: {
  id: ProfileTab;
  label: string;
  icon: typeof House;
}[] = [
  { id: "overview", label: "Overview", icon: House },
  { id: "progress", label: "Progress", icon: ChartNoAxesColumn },
  { id: "achievements", label: "Achievements", icon: Award },
  { id: "activity", label: "Activity", icon: Activity },
];

export function ProfileTabs({
  basePath,
  activeTab,
}: {
  basePath: string;
  activeTab: ProfileTab;
}) {
  return (
    <nav
      aria-label="Profile sections"
      className="overflow-x-auto border-b border-line"
    >
      <div className="flex min-w-max gap-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <Link
            key={id}
            href={id === "overview" ? basePath : `${basePath}/${id}`}
            aria-current={activeTab === id ? "page" : undefined}
            className={`focus-ring inline-flex items-center gap-2 border-b-2 px-3 py-3 text-[13px] font-medium transition-colors ${
              activeTab === id
                ? "border-accent text-ink"
                : "border-transparent text-ink-2 hover:border-line hover:text-ink"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
