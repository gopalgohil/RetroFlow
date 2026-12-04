'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';

export const DASHBOARD_TABS = ['projects', 'sessions', 'action_items', 'members', 'analytics', 'roles'] as const;
export type DashboardTab = (typeof DASHBOARD_TABS)[number];

interface UseDashboardTabsOptions {
  defaultTab?: DashboardTab;
  transitionDuration?: number;
}

export function useDashboardTabs({
  defaultTab = 'projects',
  transitionDuration = 380,
}: UseDashboardTabsOptions = {}) {
  const searchParams = useSearchParams();

  const initialTabFromUrl = searchParams.get('tab') as DashboardTab | null;
  const initialTab =
    initialTabFromUrl && DASHBOARD_TABS.includes(initialTabFromUrl)
      ? initialTabFromUrl
      : defaultTab;

  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [isTransitioning, setIsTransitioning] = useState(false);
  // Bumped when the already-open tab is clicked again, so a tab can go back to its main view.
  const [reselectCount, setReselectCount] = useState(0);

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab') as DashboardTab | null;
      const targetTab = urlTab && DASHBOARD_TABS.includes(urlTab) ? urlTab : defaultTab;

      if (targetTab !== activeTab) {
        setIsTransitioning(true);
        setActiveTab(targetTab);
        setTimeout(() => setIsTransitioning(false), transitionDuration);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab, defaultTab, transitionDuration]);

  const switchTab = useCallback(
    (targetTab: string) => {
      if (targetTab === activeTab) {
        setReselectCount((n) => n + 1);
        return;
      }
      if (!DASHBOARD_TABS.includes(targetTab as DashboardTab)) return;

      const validTab = targetTab as DashboardTab;
      setIsTransitioning(true);
      setActiveTab(validTab);

      const targetUrl = `/dashboard?tab=${validTab}`;
      window.history.pushState(null, '', targetUrl);

      setTimeout(() => {
        setIsTransitioning(false);
      }, transitionDuration);
    },
    [activeTab, transitionDuration]
  );

  return {
    activeTab,
    switchTab,
    isTransitioning,
    reselectCount,
  };
}

export default useDashboardTabs;
